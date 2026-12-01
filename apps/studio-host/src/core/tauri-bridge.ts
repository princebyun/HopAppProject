import { WasmBridge } from '@/upstream/core';
import type { DocumentInfo } from '@/upstream/core';
import { remove, stat } from '@tauri-apps/plugin-fs';
import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { finiteFileSize, readFileInChunks, writeFileInChunks } from './chunked-fs';
import { loadDocumentForOpen } from './document-open';
import { detectDesktopPlatform } from './platform';
import { t } from '../hop-i18n';

type DocumentFormat = 'hwp' | 'hwpx';

interface NativeOpenResult {
  docId: string;
  fileName: string;
  sourcePath?: string | null;
  format: DocumentFormat;
  pageCount: number;
  revision: number;
  dirty: boolean;
  warnings: unknown[];
}

interface SourceFingerprint {
  len: number;
  modifiedMillis: number;
  contentHash: number;
}

interface ExternalModificationStatus {
  changed: boolean;
  sourcePath?: string | null;
  reason?: string | null;
}

export type DesktopUpdateState =
  | { status: 'idle' }
  | {
      status: 'available';
      version: string;
    }
  | {
      status: 'downloading';
      version: string;
      downloadedBytes: number;
      totalBytes?: number | null;
    }
  | {
      status: 'ready';
      version: string;
    }
  | {
      status: 'error';
      version: string;
      message: string;
    };

export interface DesktopSaveResult {
  docId: string;
  sourcePath?: string | null;
  format: DocumentFormat;
  revision: number;
  dirty: boolean;
  warnings: unknown[];
}

export interface RecentDocument {
  path: string;
  fileName: string;
}

export interface AndroidPickedDocument {
  cachePath: string;
  contentUri?: string | null;
  fileName: string;
  writable?: boolean;
}

interface AndroidCreatedDocument {
  contentUri: string;
  fileName: string;
}

export interface DesktopLoadPayload {
  docInfo: DocumentInfo;
  message: string;
}

export interface DesktopBridgeApi {
  openDocumentFromDialog(): Promise<DesktopLoadPayload | null>;
  openDocumentByPath(path: string): Promise<DesktopLoadPayload | null>;
  openPickedAndroidDocument?(doc: AndroidPickedDocument): Promise<DesktopLoadPayload | null>;
  takePendingOpenPaths(): Promise<string[]>;
  takePendingAndroidOpenDocs?(): Promise<AndroidPickedDocument[]>;
  createNewDocumentAsync(): Promise<DesktopLoadPayload | null>;
  createNewWindow(): Promise<string>;
  saveDocumentFromCommand(): Promise<DesktopSaveResult | null>;
  saveDocumentAsFromCommand(): Promise<DesktopSaveResult | null>;
  exportPdfFromCommand(): Promise<string | null>;
  printCurrentWebview(): Promise<void>;
  destroyCurrentWindow(): Promise<void>;
  cancelAppQuit(): Promise<void>;
  revealInFolder(): Promise<void>;
  listRecentDocuments(): Promise<RecentDocument[]>;
  clearRecentDocuments(): Promise<void>;
  renderDocumentPreview(path: string): Promise<string>;
  getUpdateState(): Promise<DesktopUpdateState>;
  startUpdateInstall(): Promise<void>;
  restartToApplyUpdate(): Promise<void>;
  hasUnsavedChanges(): boolean;
  markDocumentDirty(): void;
  confirmWindowClose(): Promise<boolean>;
}

export class TauriBridge extends WasmBridge implements DesktopBridgeApi {
  private docId: string | null = null;
  private sourcePath: string | null = null;
  private androidContentUri: string | null = null;
  private androidDisplayName: string | null = null;
  private androidContentWritable = false;
  private sourceFormat: DocumentFormat = 'hwp';
  private revision = 0;
  private dirty = false;
  private editSequence = 0;
  private saveInProgress = false;
  private documentOperationPending = false;

  async openDocumentFromDialog(): Promise<DesktopLoadPayload | null> {
    return this.withDocumentOperation(async () => {
      if (this.isAndroid()) {
        const picked = await this.invoke<AndroidPickedDocument | null>('android_pick_document');
        if (!picked) return null;
        return this.openPickedAndroidDocumentInternal(picked);
      }
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({
        multiple: false,
        filters: [{ name: t('hop.save.filterHwpHwpx'), extensions: ['hwp', 'hwpx'] }],
      });
      if (!selected || Array.isArray(selected)) return null;
      return this.openDocumentPath(selected);
    });
  }

  async openDocumentByPath(path: string): Promise<DesktopLoadPayload | null> {
    return this.withDocumentOperation(async () => {
      if (this.isAndroid() && path.startsWith('content://')) {
        const picked = await this.invoke<AndroidPickedDocument>('android_open_content_uri', {
          contentUri: path,
        });
        return this.openPickedAndroidDocumentInternal(picked);
      }
      return this.openDocumentPath(path);
    });
  }

  async openPickedAndroidDocument(doc: AndroidPickedDocument): Promise<DesktopLoadPayload | null> {
    return this.withDocumentOperation(() => this.openPickedAndroidDocumentInternal(doc));
  }

  async takePendingAndroidOpenDocs(): Promise<AndroidPickedDocument[]> {
    if (!this.isAndroid()) return [];
    return this.invoke<AndroidPickedDocument[]>('android_take_pending_open_docs');
  }

  private async openPickedAndroidDocumentInternal(
    doc: AndroidPickedDocument,
  ): Promise<DesktopLoadPayload | null> {
    return this.openDocumentPath(doc.cachePath, {
      displayName: doc.fileName,
      contentUri: doc.contentUri ?? null,
      writable: doc.writable ?? true,
    });
  }

  private async openDocumentPath(
    path: string,
    androidMeta: { displayName?: string; contentUri?: string | null; writable?: boolean } = {},
  ): Promise<DesktopLoadPayload | null> {
    if (!(await this.confirmReadyForDocumentReplacement())) return null;

    await this.invoke<void>('prepare_document_open', { path });
    const { bytes, sourceFingerprint } = await this.readFileForOpen(path);
    const result = await this.invoke<NativeOpenResult>('open_document_tracking', {
      path,
      sourceFingerprint,
    });
    const displayName = androidMeta.displayName || result.fileName;
    const previousDocId = this.docId;
    try {
      const info = await loadDocumentForOpen(this, bytes, displayName);
      if (!info) {
        await this.closeNativeDocument(result.docId);
        return null;
      }
      this.applyNativeOpenResult(
        { ...result, fileName: displayName },
        this.normalizedSourceFormat(super.getSourceFormat()),
        androidMeta.contentUri ?? null,
        androidMeta.writable ?? Boolean(androidMeta.contentUri),
      );
      if (this.isAndroid() && androidMeta.contentUri) {
        await this.recordAndroidRecentDocument(androidMeta.contentUri, displayName);
      } else {
        await this.noteFinderRecentDocument(path);
        await this.recordRecentDocument(path);
      }
      await this.closeReplacedDocument(previousDocId, result.docId);
      return {
        docInfo: info,
        message: t('ui.sbMessage.filePages', { p1: displayName, p2: info.pageCount }),
      };
    } catch (error) {
      await this.closeNativeDocument(result.docId);
      throw error;
    }
  }

  async takePendingOpenPaths(): Promise<string[]> {
    return this.invoke<string[]>('take_pending_open_paths');
  }

  async createNewDocumentAsync(): Promise<DesktopLoadPayload | null> {
    return this.withDocumentOperation(() => this.createDocument());
  }

  private async createDocument(): Promise<DesktopLoadPayload | null> {
    if (!(await this.confirmReadyForDocumentReplacement())) return null;

    const result = await this.invoke<NativeOpenResult>('create_document');
    const previousDocId = this.docId;
    try {
      const info = super.createNewDocument();
      this.applyNativeOpenResult(result);
      await this.closeReplacedDocument(previousDocId, result.docId);
      return {
        docInfo: info,
        message: t('ui.sbMessage.filePages', { p1: result.fileName, p2: info.pageCount }),
      };
    } catch (error) {
      await this.closeNativeDocument(result.docId);
      throw error;
    }
  }

  async createNewWindow(): Promise<string> {
    return this.invoke<string>('create_editor_window');
  }

  getSourceFormat(): string {
    return this.sourceFormat;
  }

  async saveDocumentFromCommand(): Promise<DesktopSaveResult | null> {
    return this.withDocumentOperation(() => this.saveDocument());
  }

  private async saveDocument(): Promise<DesktopSaveResult | null> {
    const docId = this.ensureDocumentLoaded();
    if (this.requiresPasswordForSave) {
      throw new Error(t('hop.save.encryptedInPlace'));
    }
    if (this.isAndroid()) {
      if (!this.androidContentUri || !this.androidContentWritable) {
        return this.saveDocumentAs();
      }
      if (this.sourceFormat === 'hwpx') {
        throw new Error(t('hop.save.hwpxInPlace'));
      }
      return this.saveAndroidHwpThroughStaging(
        docId,
        this.androidContentUri,
        this.androidDisplayName || this.suggestedHwpName(),
      );
    }
    if (!this.sourcePath) {
      return this.saveDocumentAs();
    }
    if (this.sourceFormat === 'hwpx') {
      throw new Error(t('hop.save.hwpxInPlace'));
    }
    return this.saveHwpThroughStaging(docId, null);
  }

  async saveDocumentAsFromCommand(): Promise<DesktopSaveResult | null> {
    return this.withDocumentOperation(() => this.saveDocumentAs());
  }

  private async saveDocumentAs(): Promise<DesktopSaveResult | null> {
    const docId = this.ensureDocumentLoaded();
    if (this.isAndroid()) {
      const created = await this.invoke<AndroidCreatedDocument | null>('android_create_save_document', {
        suggestedName: this.suggestedHwpName(),
        mimeType: 'application/x-hwp',
      });
      if (!created) return null;
      if (!(await this.confirmPlaintextSaveIfEncrypted())) return null;
      const displayName = this.withExtension(created.fileName || this.suggestedHwpName(), 'hwp');
      return this.saveAndroidHwpThroughStaging(docId, created.contentUri, displayName);
    }
    const targetPath = await this.selectSavePath(this.suggestedHwpName(), t('hop.save.filterHwp'), ['hwp']);
    if (!targetPath) return null;
    if (!(await this.confirmPlaintextSaveIfEncrypted())) return null;
    return this.saveHwpThroughStaging(docId, this.withExtension(targetPath, 'hwp'));
  }

  async exportPdfFromCommand(): Promise<string | null> {
    return this.withDocumentOperation(() => this.exportPdf());
  }

  private async exportPdf(): Promise<string | null> {
    this.ensureDocumentLoaded();
    if (this.isAndroid()) {
      const created = await this.invoke<AndroidCreatedDocument | null>('android_create_save_document', {
        suggestedName: this.suggestedPdfName(),
        mimeType: 'application/pdf',
      });
      if (!created) return null;
      return this.withStagedHwpFile(
        () => this.invoke<string>('android_prepare_staged_hwp_pdf_export'),
        (stagedPath) =>
          this.invoke<string>('android_export_pdf_from_hwp_path', {
            stagedPath,
            targetContentUri: created.contentUri,
            pageRange: null,
            openAfter: true,
          }),
      );
    }
    const targetPath = await this.selectSavePath(this.suggestedPdfName(), t('hop.save.filterPdf'), ['pdf']);
    if (!targetPath) return null;
    const finalPath = this.withExtension(targetPath, 'pdf');
    return this.withStagedHwpFile(
      () => this.invoke<string>('prepare_staged_hwp_pdf_export', { targetPath: finalPath }),
      (stagedPath) =>
        this.invoke<string>('export_pdf_from_hwp_path', {
          stagedPath,
          targetPath: finalPath,
          pageRange: null,
          openAfter: true,
        }),
    );
  }

  async printCurrentWebview(): Promise<void> {
    await this.withDocumentOperation(() => this.invoke<void>('print_webview'));
  }

  async destroyCurrentWindow(): Promise<void> {
    await this.invoke<void>('destroy_current_window');
  }

  async cancelAppQuit(): Promise<void> {
    await this.invoke<void>('cancel_app_quit');
  }

  async revealInFolder(): Promise<void> {
    if (!this.sourcePath) return;
    await this.invoke<void>('reveal_in_folder', { path: this.sourcePath });
  }

  async listRecentDocuments(): Promise<RecentDocument[]> {
    return this.invoke<RecentDocument[]>('list_recent_documents');
  }

  async clearRecentDocuments(): Promise<void> {
    await this.invoke<void>('clear_recent_documents');
  }

  async renderDocumentPreview(path: string): Promise<string> {
    return this.invoke<string>('render_document_preview', { path });
  }

  async getUpdateState(): Promise<DesktopUpdateState> {
    return this.invoke<DesktopUpdateState>('get_update_state');
  }

  async startUpdateInstall(): Promise<void> {
    await this.invoke<void>('start_update_install');
  }

  async restartToApplyUpdate(): Promise<void> {
    await this.invoke<void>('restart_to_apply_update');
  }

  hasUnsavedChanges(): boolean {
    return Boolean(this.docId && this.dirty);
  }

  markDocumentDirty(): void {
    if (!this.docId) return;
    const wasDirty = this.dirty;
    this.editSequence += 1;
    this.dirty = true;
    if (!wasDirty || this.saveInProgress) {
      this.syncNativeDirtyState(this.docId, this.editSequence);
    }
    if (!wasDirty) {
      this.updateDocumentTitle();
    }
  }

  private syncNativeDirtyState(docId: string, editSequence: number): void {
    void this.invoke<void>('mark_document_dirty', { docId, editSequence }).catch((error: unknown) => {
      console.warn('[TauriBridge] native dirty state update failed:', error);
    });
  }

  async confirmWindowClose(): Promise<boolean> {
    if (this.documentOperationPending) return false;
    return this.withDocumentOperation(async () => {
      const canClose = await this.confirmReadyForDocumentReplacement();
      if (canClose) await this.releaseCurrentNativeDocument();
      return canClose;
    });
  }

  // A password or native dialog can stay open while Finder/menu events arrive.
  // Keep each document transaction exclusive; internal safety saves share its lock.
  private async withDocumentOperation<T>(operation: () => Promise<T>): Promise<T> {
    if (this.documentOperationPending) {
      throw new Error(t('hop.save.busy'));
    }
    this.documentOperationPending = true;
    try {
      return await operation();
    } finally {
      this.documentOperationPending = false;
    }
  }

  private async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
    return tauriInvoke<T>(command, args);
  }

  private async closeNativeDocument(docId: string): Promise<void> {
    try {
      await this.invoke<void>('close_document', { docId });
    } catch (error) {
      console.warn('[TauriBridge] native document cleanup failed:', error);
    }
  }

  private async recordRecentDocument(path: string): Promise<void> {
    await this.invoke<void>('record_recent_document', { path }).catch((error: unknown) => {
      console.warn('[TauriBridge] recent document update failed:', error);
    });
  }

  private async recordAndroidRecentDocument(contentUri: string, fileName: string): Promise<void> {
    await this.invoke<void>('android_record_recent_document', {
      path: contentUri,
      fileName,
      previewSvg: null,
    }).catch((error: unknown) => {
      console.warn('[TauriBridge] android recent document update failed:', error);
    });
  }

  private isAndroid(): boolean {
    return detectDesktopPlatform() === 'android';
  }

  private async confirmPlaintextSaveIfEncrypted(): Promise<boolean> {
    if (!this.requiresPasswordForSave) return true;
    const { message } = await import('@tauri-apps/plugin-dialog');
    const saveWithoutPassword = t('dialog.saveAs.plaintextButton.text');
    const choice = await message(t('hop.save.withoutPasswordPrompt'), {
      title: saveWithoutPassword,
      kind: 'warning',
      buttons: { ok: saveWithoutPassword, cancel: t('hop.common.cancel') },
    });
    return choice === saveWithoutPassword || choice === 'Ok';
  }

  private async withStagedHwpFile<T>(
    prepare: () => Promise<string>,
    commit: (stagedPath: string, snapshotEditSequence: number) => Promise<T>,
    trackSaveEdits = false,
  ): Promise<T> {
    const stagedPath = await prepare();
    if (trackSaveEdits) this.saveInProgress = true;
    try {
      const snapshotEditSequence = this.editSequence;
      await this.writeCurrentHwpToPath(stagedPath);
      return await commit(stagedPath, snapshotEditSequence);
    } finally {
      if (trackSaveEdits) this.saveInProgress = false;
      await remove(stagedPath).catch(() => undefined);
    }
  }

  private async saveAndroidHwpThroughStaging(
    docId: string,
    contentUri: string,
    displayName: string,
  ): Promise<DesktopSaveResult> {
    return this.withStagedHwpFile(
      () => this.invoke<string>('android_prepare_staged_hwp_save'),
      async (stagedPath, snapshotEditSequence) => {
        const result = await this.invoke<DesktopSaveResult>('android_save_to_uri', {
          docId,
          stagedPath,
          contentUri,
          displayName,
          expectedRevision: this.revision,
          savedEditSequence: snapshotEditSequence,
        });
        this.applyNativeSaveResult(result, snapshotEditSequence, contentUri, displayName);
        this.requiresPasswordForSave = false;
        return result;
      },
      true,
    );
  }

  private async noteFinderRecentDocument(path: string): Promise<void> {
    await this.invoke<void>('note_finder_recent_document', { path }).catch((error: unknown) => {
      console.warn('[TauriBridge] Finder recent document update failed:', error);
    });
  }

  private async closeReplacedDocument(previousDocId: string | null, nextDocId: string): Promise<void> {
    if (previousDocId && previousDocId !== nextDocId) {
      await this.closeNativeDocument(previousDocId);
    }
  }

  private async releaseCurrentNativeDocument(): Promise<void> {
    if (this.docId) {
      await this.closeNativeDocument(this.docId);
    }
    this.docId = null;
    this.sourcePath = null;
    this.androidContentUri = null;
    this.androidDisplayName = null;
    this.androidContentWritable = false;
    this.dirty = false;
    this.editSequence = 0;
    this.updateDocumentTitle();
  }

  private ensureDocumentLoaded(): string {
    if (!this.docId) throw new Error(t('hop.save.noDocument'));
    return this.docId;
  }

  private async selectSavePath(
    defaultPath: string,
    filterName: string,
    extensions: string[],
  ): Promise<string | null> {
    const { save } = await import('@tauri-apps/plugin-dialog');
    return save({
      defaultPath,
      filters: [{ name: filterName, extensions }],
    });
  }

  private async saveHwpThroughStaging(
    docId: string,
    targetPath: string | null,
  ): Promise<DesktopSaveResult | null> {
    const finalPath = targetPath ?? this.sourcePath;
    if (!finalPath) throw new Error(t('hop.save.needsPath'));

    const allowExternalOverwrite = await this.confirmExternalOverwriteIfNeeded(docId, finalPath);
    if (allowExternalOverwrite === null) return null;

    return this.withStagedHwpFile(
      () => this.invoke<string>('prepare_staged_hwp_save', { targetPath: finalPath }),
      async (stagedPath, snapshotEditSequence) => {
        const result = await this.invoke<DesktopSaveResult>('commit_staged_hwp_save', {
          docId,
          stagedPath,
          targetPath: finalPath,
          expectedRevision: this.revision,
          allowExternalOverwrite,
          savedEditSequence: snapshotEditSequence,
        });
        this.applyNativeSaveResult(result, snapshotEditSequence);
        this.requiresPasswordForSave = false;
        await this.noteFinderRecentDocument(finalPath);
        return result;
      },
      true,
    );
  }

  private async confirmExternalOverwriteIfNeeded(
    docId: string,
    targetPath: string | null,
  ): Promise<boolean | null> {
    const effectivePath = targetPath ?? this.sourcePath;
    const status = await this.invoke<ExternalModificationStatus>('check_external_modification', {
      docId,
      targetPath: effectivePath,
    });
    if (!status.changed) return false;

    const { message } = await import('@tauri-apps/plugin-dialog');
    const overwriteLabel = t('hop.save.overwrite');
    const cancelLabel = t('hop.save.cancelSave');
    const result = await message(
      [
        t('hop.save.externalChanged'),
        status.sourcePath ? t('hop.save.externalFile', { path: status.sourcePath }) : '',
        status.reason ?? '',
        '',
        t('hop.save.externalWarning'),
      ].filter(Boolean).join('\n'),
      {
        title: t('hop.save.externalTitle'),
        kind: 'warning',
        buttons: {
          yes: overwriteLabel,
          no: cancelLabel,
          cancel: t('hop.common.cancel'),
        },
      },
    );

    return result === overwriteLabel || result === 'Yes' ? true : null;
  }

  private async confirmReadyForDocumentReplacement(): Promise<boolean> {
    if (!this.hasUnsavedChanges()) return true;

    const decision = await this.promptUnsavedChanges();
    if (decision === 'cancel') return false;
    if (decision === 'discard') return true;

    try {
      const result = await this.saveCurrentDocumentForSafety();
      return result !== null && !this.hasUnsavedChanges();
    } catch (error) {
      await this.showError(t('hop.save.failedTitle'), t('hop.save.failedBody', { error: String(error) }));
      return false;
    }
  }

  private async saveCurrentDocumentForSafety(): Promise<DesktopSaveResult | null> {
    if (this.sourceFormat === 'hwpx' || this.requiresPasswordForSave) {
      return this.saveDocumentAs();
    }
    return this.saveDocument();
  }

  private async promptUnsavedChanges(): Promise<'save' | 'discard' | 'cancel'> {
    const { message } = await import('@tauri-apps/plugin-dialog');
    const saveLabel = t('command.file.save.label');
    const discardLabel = t('dialog.unsavedChanges.discardBtn.text');
    const result = await message(
      t('hop.save.confirmPrompt', { name: this.fileName || t('hop.save.currentDocument') }),
      {
        title: t('dialog.unsavedChanges.title'),
        kind: 'warning',
        buttons: {
          yes: saveLabel,
          no: discardLabel,
          cancel: t('hop.common.cancel'),
        },
      },
    );

    if (result === saveLabel || result === 'Yes') return 'save';
    if (result === discardLabel || result === 'No') return 'discard';
    return 'cancel';
  }

  private async showError(title: string, text: string): Promise<void> {
    const { message } = await import('@tauri-apps/plugin-dialog');
    await message(text, {
      title,
      kind: 'error',
      buttons: { ok: t('hop.common.ok') },
    });
  }

  private async writeCurrentHwpToPath(path: string): Promise<void> {
    await writeFileInChunks(path, super.exportHwp());
  }

  private withExtension(path: string, extension: string): string {
    const escaped = extension.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\.${escaped}$`, 'i').test(path) ? path : `${path}.${extension}`;
  }

  private async readFileForOpen(path: string): Promise<{
    bytes: Uint8Array;
    sourceFingerprint?: SourceFingerprint;
  }> {
    const before = await stat(path);
    const { bytes, contentHash } = await readFileInChunks(path, finiteFileSize(before.size));
    const after = await stat(path);
    const beforeFingerprint = this.statFingerprint(before);
    const afterFingerprint = this.statFingerprint(after);
    if (
      beforeFingerprint &&
      afterFingerprint &&
      (beforeFingerprint.len !== afterFingerprint.len ||
        beforeFingerprint.modifiedMillis !== afterFingerprint.modifiedMillis)
    ) {
      throw new Error(t('hop.save.changedWhileReading'));
    }
    return {
      bytes,
      sourceFingerprint: afterFingerprint
        ? {
            ...afterFingerprint,
            contentHash,
          }
        : undefined,
    };
  }

  private statFingerprint(
    info: Partial<{
      size: number;
      mtime: Date | null;
    }>,
  ): Pick<SourceFingerprint, 'len' | 'modifiedMillis'> | undefined {
    const size = finiteFileSize(info.size);
    const modifiedMillis = info.mtime instanceof Date ? info.mtime.getTime() : undefined;
    if (size === undefined || modifiedMillis === undefined || !Number.isFinite(modifiedMillis)) {
      return undefined;
    }
    return { len: size, modifiedMillis };
  }

  private normalizedSourceFormat(value: string): DocumentFormat {
    return value === 'hwpx' ? 'hwpx' : 'hwp';
  }

  private applyNativeOpenResult(
    result: NativeOpenResult,
    sourceFormat = result.format,
    androidContentUri: string | null = null,
    androidContentWritable = Boolean(androidContentUri),
  ): void {
    this.docId = result.docId;
    this.sourcePath = result.sourcePath ?? null;
    this.androidContentUri = androidContentUri;
    this.androidDisplayName = androidContentUri ? result.fileName : null;
    this.androidContentWritable = Boolean(androidContentUri) && androidContentWritable;
    this.sourceFormat = sourceFormat;
    this.revision = result.revision;
    this.dirty = result.dirty;
    this.editSequence = 0;
    this.fileName = result.fileName;
    this.updateDocumentTitle();
  }

  private applyNativeSaveResult(
    result: DesktopSaveResult,
    snapshotEditSequence?: number,
    androidContentUri: string | null = null,
    androidDisplayName: string | null = null,
  ): void {
    const editedDuringSave =
      snapshotEditSequence !== undefined && this.editSequence > snapshotEditSequence;
    const nativeDirty = Boolean(result.dirty);
    const stillDirty = nativeDirty || editedDuringSave;
    result.dirty = stillDirty;
    this.docId = result.docId;
    this.sourcePath = result.sourcePath ?? null;
    this.sourceFormat = result.format;
    this.revision = result.revision;
    this.dirty = stillDirty;
    if (editedDuringSave && !nativeDirty && this.docId) {
      this.syncNativeDirtyState(this.docId, this.editSequence);
    }
    if (androidContentUri) {
      this.androidContentUri = androidContentUri;
      this.androidContentWritable = true;
    }
    if (androidDisplayName) {
      this.androidDisplayName = androidDisplayName;
      this.fileName = androidDisplayName;
    } else if (this.sourcePath) {
      this.fileName = this.sourcePath.split(/[\\/]/).pop() || this.fileName;
    }
    this.updateDocumentTitle();
  }

  private suggestedHwpName(): string {
    const name = this.fileName.replace(/\.(hwp|hwpx)$/i, '') || 'document';
    return `${name}.hwp`;
  }

  private suggestedPdfName(): string {
    const name = this.fileName.replace(/\.(hwp|hwpx)$/i, '') || 'document';
    return `${name}.pdf`;
  }

  private updateDocumentTitle(): void {
    const title = this.docId
      ? `${this.dirty ? '• ' : ''}${this.fileName || t('hop.window.untitled')} - HOP`
      : 'HOP';
    document.title = title;
    if (this.isAndroid()) return;
    void getCurrentWindow().setTitle(title).catch(() => {
      console.warn('[TauriBridge] native window title update failed');
    });
  }
}
