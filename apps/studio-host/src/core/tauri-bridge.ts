import { WasmBridge } from '@/upstream/core';
import { remove } from '@tauri-apps/plugin-fs';
import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { writeFileInChunks } from './chunked-fs';
import { loadDocumentForOpen } from './document-open';
import { detectDesktopPlatform } from './platform';
import { t } from '../hop-i18n';
import {
  confirmExternalOverwrite,
  confirmPlaintextSave,
  promptUnsavedChangesDialog,
  selectDesktopOpenPath,
  selectDesktopSavePath,
  showNativeErrorDialog,
} from './tauri-bridge-dialogs';
import {
  DocumentOperationBusyError,
  isDocumentOperationBusyError,
  normalizedSourceFormat,
  readFileWithFingerprint,
  suggestedDocumentName,
  withExtension,
  type AndroidCreatedDocument,
  type AndroidPickedDocument,
  type DesktopBridgeApi,
  type DesktopLoadPayload,
  type DesktopSaveResult,
  type DesktopUpdateState,
  type DocumentFormat,
  type ExternalModificationStatus,
  type NativeOpenResult,
  type RecentDocument,
} from './tauri-bridge-types';

export {
  DocumentOperationBusyError,
  isDocumentOperationBusyError,
  type AndroidPickedDocument,
  type DesktopBridgeApi,
  type DesktopLoadPayload,
  type DesktopSaveResult,
  type DesktopUpdateState,
  type RecentDocument,
};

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
        return picked ? this.openPickedAndroidDocumentInternal(picked) : null;
      }
      const selected = await selectDesktopOpenPath();
      return selected ? this.openDocumentPath(selected) : null;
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
    return this.isAndroid() ? this.invoke<AndroidPickedDocument[]>('android_take_pending_open_docs') : [];
  }

  async takePendingOpenPaths(): Promise<string[]> {
    return this.invoke<string[]>('take_pending_open_paths');
  }

  async createNewDocumentAsync(): Promise<DesktopLoadPayload | null> {
    return this.withDocumentOperation(() => this.createDocument());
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

  async saveDocumentAsFromCommand(): Promise<DesktopSaveResult | null> {
    return this.withDocumentOperation(() => this.saveDocumentAs());
  }

  async exportPdfFromCommand(): Promise<string | null> {
    return this.withDocumentOperation(() => this.exportPdf());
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
    if (this.sourcePath) await this.invoke<void>('reveal_in_folder', { path: this.sourcePath });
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
    if (!wasDirty) this.updateDocumentTitle();
  }

  async confirmWindowClose(): Promise<boolean> {
    if (this.documentOperationPending) return false;
    return this.withDocumentOperation(async () => {
      const canClose = await this.confirmReadyForDocumentReplacement();
      if (canClose) await this.releaseCurrentNativeDocument();
      return canClose;
    });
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
    const { bytes, sourceFingerprint } = await readFileWithFingerprint(path);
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
        normalizedSourceFormat(super.getSourceFormat()),
        androidMeta.contentUri ?? null,
        androidMeta.writable ?? Boolean(androidMeta.contentUri),
      );
      await this.recordOpenedDocument(path, displayName, androidMeta.contentUri ?? null);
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

  private async saveDocument(): Promise<DesktopSaveResult | null> {
    const docId = this.ensureDocumentLoaded();
    if (this.requiresPasswordForSave) throw new Error(t('hop.save.encryptedInPlace'));
    if (this.isAndroid()) {
      if (!this.androidContentUri || !this.androidContentWritable) return this.saveDocumentAs();
      if (this.sourceFormat === 'hwpx') throw new Error(t('hop.save.hwpxInPlace'));
      const displayName = this.androidDisplayName || suggestedDocumentName(this.fileName, 'hwp');
      return this.saveAndroidHwpThroughStaging(docId, this.androidContentUri, displayName);
    }
    if (!this.sourcePath) return this.saveDocumentAs();
    if (this.sourceFormat === 'hwpx') throw new Error(t('hop.save.hwpxInPlace'));
    return this.saveHwpThroughStaging(docId, null);
  }

  private async saveDocumentAs(): Promise<DesktopSaveResult | null> {
    const docId = this.ensureDocumentLoaded();
    const suggestedName = suggestedDocumentName(this.fileName, 'hwp');
    if (this.isAndroid()) {
      const created = await this.invoke<AndroidCreatedDocument | null>('android_create_save_document', {
        suggestedName,
        mimeType: 'application/x-hwp',
      });
      if (!created || !(await this.confirmPlaintextSaveIfEncrypted())) return null;
      return this.saveAndroidHwpThroughStaging(
        docId,
        created.contentUri,
        withExtension(created.fileName || suggestedName, 'hwp'),
      );
    }
    const targetPath = await selectDesktopSavePath(suggestedName, t('hop.save.filterHwp'), ['hwp']);
    if (!targetPath || !(await this.confirmPlaintextSaveIfEncrypted())) return null;
    return this.saveHwpThroughStaging(docId, withExtension(targetPath, 'hwp'));
  }

  private async exportPdf(): Promise<string | null> {
    this.ensureDocumentLoaded();
    const suggestedPdf = suggestedDocumentName(this.fileName, 'pdf');
    if (this.isAndroid()) {
      const created = await this.invoke<AndroidCreatedDocument | null>('android_create_save_document', {
        suggestedName: suggestedPdf,
        mimeType: 'application/pdf',
      });
      if (!created) return null;
      return this.withStagedHwpFile(
        () => this.invoke<string>('android_prepare_staged_hwp_pdf_export'),
        (stagedPath) => this.invoke<string>('android_export_pdf_from_hwp_path', {
          stagedPath,
          targetContentUri: created.contentUri,
          pageRange: null,
          openAfter: true,
        }),
      );
    }
    const targetPath = await selectDesktopSavePath(suggestedPdf, t('hop.save.filterPdf'), ['pdf']);
    if (!targetPath) return null;
    const finalPath = withExtension(targetPath, 'pdf');
    return this.withStagedHwpFile(
      () => this.invoke<string>('prepare_staged_hwp_pdf_export', { targetPath: finalPath }),
      (stagedPath) => this.invoke<string>('export_pdf_from_hwp_path', {
        stagedPath,
        targetPath: finalPath,
        pageRange: null,
        openAfter: true,
      }),
    );
  }

  private async withDocumentOperation<T>(operation: () => Promise<T>): Promise<T> {
    if (this.documentOperationPending) throw new DocumentOperationBusyError();
    this.documentOperationPending = true;
    try {
      return await operation();
    } finally {
      this.documentOperationPending = false;
    }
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
      await writeFileInChunks(stagedPath, super.exportHwp());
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

  private async saveHwpThroughStaging(
    docId: string,
    targetPath: string | null,
  ): Promise<DesktopSaveResult | null> {
    const finalPath = targetPath ?? this.sourcePath;
    if (!finalPath) throw new Error(t('hop.save.needsPath'));

    const status = await this.invoke<ExternalModificationStatus>('check_external_modification', {
      docId,
      targetPath: finalPath,
    });
    const allowExternalOverwrite = await confirmExternalOverwrite(status);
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

  private async confirmPlaintextSaveIfEncrypted(): Promise<boolean> {
    return !this.requiresPasswordForSave || confirmPlaintextSave();
  }

  private async confirmReadyForDocumentReplacement(): Promise<boolean> {
    if (!this.hasUnsavedChanges()) return true;
    const decision = await promptUnsavedChangesDialog(this.fileName);
    if (decision === 'cancel') return false;
    if (decision === 'discard') return true;
    try {
      const result = this.sourceFormat === 'hwpx' || this.requiresPasswordForSave
        ? await this.saveDocumentAs()
        : await this.saveDocument();
      return result !== null && !this.hasUnsavedChanges();
    } catch (error) {
      await showNativeErrorDialog(t('hop.save.failedTitle'), t('hop.save.failedBody', { error: String(error) }));
      return false;
    }
  }

  private syncNativeDirtyState(docId: string, editSequence: number): void {
    void this.invoke<void>('mark_document_dirty', { docId, editSequence }).catch((error: unknown) => {
      console.warn('[TauriBridge] native dirty state update failed:', error);
    });
  }

  private async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
    return tauriInvoke<T>(command, args);
  }

  private async recordOpenedDocument(path: string, fileName: string, contentUri: string | null): Promise<void> {
    if (this.isAndroid() && contentUri) {
      await this.invoke<void>('android_record_recent_document', {
        path: contentUri,
        fileName,
        previewSvg: null,
      }).catch((error: unknown) => console.warn('[TauriBridge] android recent document update failed:', error));
      return;
    }
    await this.noteFinderRecentDocument(path);
    await this.invoke<void>('record_recent_document', { path })
      .catch((error: unknown) => console.warn('[TauriBridge] recent document update failed:', error));
  }

  private async noteFinderRecentDocument(path: string): Promise<void> {
    await this.invoke<void>('note_finder_recent_document', { path })
      .catch((error: unknown) => console.warn('[TauriBridge] Finder recent document update failed:', error));
  }

  private async closeNativeDocument(docId: string): Promise<void> {
    await this.invoke<void>('close_document', { docId })
      .catch((error: unknown) => console.warn('[TauriBridge] native document cleanup failed:', error));
  }

  private async closeReplacedDocument(previousDocId: string | null, nextDocId: string): Promise<void> {
    if (previousDocId && previousDocId !== nextDocId) await this.closeNativeDocument(previousDocId);
  }

  private async releaseCurrentNativeDocument(): Promise<void> {
    if (this.docId) await this.closeNativeDocument(this.docId);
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

  private isAndroid(): boolean {
    return detectDesktopPlatform() === 'android';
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
    const editedDuringSave = snapshotEditSequence !== undefined && this.editSequence > snapshotEditSequence;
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
