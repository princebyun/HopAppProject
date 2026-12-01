import type { DocumentInfo } from '@/upstream/core';
import { stat } from '@tauri-apps/plugin-fs';
import { finiteFileSize, readFileInChunks } from './chunked-fs';
import { t } from '../hop-i18n';

export type DocumentFormat = 'hwp' | 'hwpx';

export interface NativeOpenResult {
  docId: string;
  fileName: string;
  sourcePath?: string | null;
  format: DocumentFormat;
  pageCount: number;
  revision: number;
  dirty: boolean;
  warnings: unknown[];
}

export interface SourceFingerprint {
  len: number;
  modifiedMillis: number;
  contentHash: number;
}

export interface ExternalModificationStatus {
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

export interface AndroidCreatedDocument {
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

export class DocumentOperationBusyError extends Error {
  constructor(message = t('hop.save.busy')) {
    super(message);
    this.name = 'DocumentOperationBusyError';
  }
}

export function isDocumentOperationBusyError(error: unknown): error is DocumentOperationBusyError {
  return error instanceof DocumentOperationBusyError
    || (error instanceof Error && error.name === 'DocumentOperationBusyError');
}

export function normalizedSourceFormat(value: string): DocumentFormat {
  return value === 'hwpx' ? 'hwpx' : 'hwp';
}

export function withExtension(path: string, extension: string): string {
  const escaped = extension.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\.${escaped}$`, 'i').test(path) ? path : `${path}.${extension}`;
}

export function suggestedDocumentName(fileName: string, extension: 'hwp' | 'pdf'): string {
  const base = fileName.replace(/\.(hwp|hwpx)$/i, '') || 'document';
  return `${base}.${extension}`;
}

export function statFingerprint(
  info: Partial<{ size: number; mtime: Date | null }>,
): Pick<SourceFingerprint, 'len' | 'modifiedMillis'> | undefined {
  const size = finiteFileSize(info.size);
  const modifiedMillis = info.mtime instanceof Date ? info.mtime.getTime() : undefined;
  if (size === undefined || modifiedMillis === undefined || !Number.isFinite(modifiedMillis)) {
    return undefined;
  }
  return { len: size, modifiedMillis };
}

export async function readFileWithFingerprint(path: string): Promise<{
  bytes: Uint8Array;
  sourceFingerprint?: SourceFingerprint;
}> {
  const before = await stat(path);
  const { bytes, contentHash } = await readFileInChunks(path, finiteFileSize(before.size));
  const after = await stat(path);
  const beforeFingerprint = statFingerprint(before);
  const afterFingerprint = statFingerprint(after);
  if (
    beforeFingerprint
    && afterFingerprint
    && (beforeFingerprint.len !== afterFingerprint.len
      || beforeFingerprint.modifiedMillis !== afterFingerprint.modifiedMillis)
  ) {
    throw new Error(t('hop.save.changedWhileReading'));
  }
  return {
    bytes,
    sourceFingerprint: afterFingerprint
      ? { ...afterFingerprint, contentHash }
      : undefined,
  };
}
