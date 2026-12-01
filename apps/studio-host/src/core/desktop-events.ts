import type { CommandDispatcher } from '@/upstream/commands';
import type { EventBus } from '@/upstream/core';
import { isTauriRuntime } from '@/core/bridge-factory';
import { findLatestSupportedDocumentPath, hasSupportedDocumentPath } from '@/core/document-files';
import { detectDesktopPlatform } from './platform';
import type {
  AndroidPickedDocument,
  DesktopBridgeApi,
  DesktopLoadPayload,
  DesktopUpdateState,
} from './tauri-bridge';
import { closeToolbarPopup } from '../ui/toolbar-popup';
import { requestEditorFocusRestore } from '../host/editor-focus-guard';
import { t } from '../hop-i18n';

type DesktopRuntimeBridge = Partial<
  Pick<
    DesktopBridgeApi,
    | 'openDocumentByPath'
    | 'openPickedAndroidDocument'
    | 'takePendingOpenPaths'
    | 'takePendingAndroidOpenDocs'
    | 'createNewDocumentAsync'
    | 'confirmWindowClose'
    | 'destroyCurrentWindow'
    | 'cancelAppQuit'
    | 'hasUnsavedChanges'
    | 'getUpdateState'
  >
>;

interface DesktopEventsOptions {
  bridge: unknown;
  dispatcher: CommandDispatcher;
  eventBus: EventBus;
  setMessage(message: string): void;
  onUpdateState(state: DesktopUpdateState): void;
}

interface CloseRequestEvent {
  preventDefault(): void;
}

export async function setupDesktopEvents({
  bridge,
  dispatcher,
  eventBus,
  setMessage,
  onUpdateState,
}: DesktopEventsOptions): Promise<void> {
  if (!isTauriRuntime()) return;

  const desktop = bridge as DesktopRuntimeBridge;
  const { listen } = await import('@tauri-apps/api/event');

  await listen('hop-job-progress', (event) => {
    const payload = event.payload as { message?: string };
    if (payload?.message) setMessage(payload.message);
  });

  if (detectDesktopPlatform() === 'android') {
    await setupAndroidEvents({ bridge: desktop, eventBus, setMessage });
    return;
  }

  const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
  const currentWindow = getCurrentWebviewWindow();

  await listen('hop-update-state', (event) => {
    onUpdateState(event.payload as DesktopUpdateState);
  });

  await currentWindow.listen('hop-menu-command', (event) => {
    const command = String(event.payload || '');
    if (command) dispatcher.dispatch(command);
  });

  await currentWindow.listen('hop-app-quit-requested', async () => {
    await handleDesktopAppQuitRequest(desktop, setMessage);
  });

  await currentWindow.listen('hop-open-paths', async (event) => {
    const payload = event.payload as { paths?: string[] };
    const pending = await desktop.takePendingOpenPaths?.();
    await openLatestDesktopDocument({
      bridge: desktop,
      eventBus,
      paths: [...(payload.paths ?? []), ...(pending ?? [])],
      setMessage,
    });
  });

  await currentWindow.listen('tauri://drag-enter', (event) => {
    const payload = event.payload as { paths?: string[] };
    if (hasSupportedDocumentPath(payload.paths ?? [])) {
      setDesktopDragActive(true);
      setMessage(t('hop.status.dropToOpen'));
    }
  });

  await currentWindow.listen('tauri://drag-leave', () => {
    setDesktopDragActive(false);
  });

  await currentWindow.listen('tauri://drag-drop', () => {
    setDesktopDragActive(false);
  });

  await currentWindow.onCloseRequested(async (event) => {
    await handleDesktopCloseRequest(event, desktop, setMessage);
  });

  const pending = await desktop.takePendingOpenPaths?.();
  await openLatestDesktopDocument({
    bridge: desktop,
    eventBus,
    paths: pending ?? [],
    setMessage,
  });

  if (desktop.getUpdateState) {
    try {
      onUpdateState(await desktop.getUpdateState());
    } catch (error) {
      console.warn('[desktop-events] updater state hydrate failed:', error);
    }
  }
}

export async function createDesktopDocument(bridge: unknown): Promise<DesktopLoadPayload | null> {
  const desktop = bridge as DesktopRuntimeBridge;
  if (!desktop.createNewDocumentAsync) return null;
  return desktop.createNewDocumentAsync();
}

async function handleDesktopCloseRequest(
  event: CloseRequestEvent,
  desktop: DesktopRuntimeBridge,
  setMessage: (message: string) => void,
): Promise<void> {
  if (!desktop.destroyCurrentWindow) return;
  event.preventDefault();
  await confirmAndDestroyWindow(desktop, {
    context: 'close request',
    errorPrefix: t('hop.status.windowCloseFailed'),
    setMessage,
  });
}

async function handleDesktopAppQuitRequest(
  desktop: DesktopRuntimeBridge,
  setMessage: (message: string) => void,
): Promise<void> {
  if (!desktop.destroyCurrentWindow) return;
  await confirmAndDestroyWindow(desktop, {
    context: 'app quit request',
    errorPrefix: t('hop.status.appQuitFailed'),
    onCancel: () => desktop.cancelAppQuit?.(),
    setMessage,
  });
}

function setDesktopDragActive(active: boolean): void {
  document.getElementById('scroll-container')?.classList.toggle('drag-over', active);
}

async function confirmAndDestroyWindow(
  desktop: DesktopRuntimeBridge,
  {
    context,
    errorPrefix,
    onCancel,
    setMessage,
  }: {
    context: string;
    errorPrefix: string;
    onCancel?: () => Promise<void> | void;
    setMessage: (message: string) => void;
  },
): Promise<void> {
  if (!desktop.destroyCurrentWindow) return;

  try {
    const canClose = desktop.confirmWindowClose ? await desktop.confirmWindowClose() : true;
    if (canClose) {
      await desktop.destroyCurrentWindow();
    } else {
      await onCancel?.();
    }
  } catch (error) {
    console.error(`[desktop-events] ${context} failed:`, error);
    if (!desktop.hasUnsavedChanges?.()) {
      await desktop.destroyCurrentWindow();
    } else {
      setMessage(`${errorPrefix}: ${error}`);
      await onCancel?.();
    }
  }
}

function readStatusMessage(): string {
  return typeof document !== 'undefined'
    ? (document.getElementById('sb-message')?.textContent ?? '')
    : '';
}

async function openLatestDesktopDocument({
  bridge,
  eventBus,
  paths,
  setMessage,
}: {
  bridge: DesktopRuntimeBridge;
  eventBus: EventBus;
  paths: string[];
  setMessage(message: string): void;
}): Promise<void> {
  const path = findLatestSupportedDocumentPath(paths);
  if (!path) {
    if (paths.length > 0) setMessage(t('hop.status.onlyHwpOpen'));
    return;
  }
  if (!bridge.openDocumentByPath) return;

  const previousStatus = readStatusMessage();
  try {
    setMessage(t('hop.status.loadingFile'));
    const loaded = await bridge.openDocumentByPath(path);
    if (loaded) eventBus.emit('desktop-document-loaded', loaded);
    else setMessage(previousStatus);
  } catch (error) {
    const errMsg = t('hop.status.fileLoadFailed', { error: String(error) });
    setMessage(errMsg);
    console.error('[desktop-events] 데스크톱 파일 로드 실패:', error);
  }
}

type AndroidGlobalWindow = Window & {
  __hopHandleAndroidBack?: () => boolean;
};

async function setupAndroidEvents({
  bridge,
  eventBus,
  setMessage,
}: {
  bridge: DesktopRuntimeBridge;
  eventBus: EventBus;
  setMessage(message: string): void;
}): Promise<void> {
  if (typeof window !== 'undefined') {
    window.addEventListener('hop-android-open-docs', () => {
      void openPendingAndroidDocuments({ bridge, eventBus, setMessage });
    });
    (window as AndroidGlobalWindow).__hopHandleAndroidBack = () =>
      handleAndroidBackNavigation(bridge, setMessage);
  }

  await openPendingAndroidDocuments({ bridge, eventBus, setMessage });
}

async function openPendingAndroidDocuments({
  bridge,
  eventBus,
  setMessage,
}: {
  bridge: DesktopRuntimeBridge;
  eventBus: EventBus;
  setMessage(message: string): void;
}): Promise<void> {
  if (!bridge.takePendingAndroidOpenDocs || !bridge.openPickedAndroidDocument) return;
  try {
    const docs = await bridge.takePendingAndroidOpenDocs();
    const latest = docs[docs.length - 1];
    if (!latest) return;
    const previousStatus = readStatusMessage();
    setMessage(t('hop.status.loadingFile'));
    const loaded = await bridge.openPickedAndroidDocument(latest);
    if (loaded) eventBus.emit('desktop-document-loaded', loaded);
    else setMessage(previousStatus);
  } catch (error) {
    const errMsg = t('hop.status.fileLoadFailed', { error: String(error) });
    setMessage(errMsg);
    console.error('[desktop-events] Android 문서 열기 실패:', error);
  }
}

function handleAndroidBackNavigation(
  bridge: DesktopRuntimeBridge,
  setMessage: (message: string) => void,
): boolean {
  if (typeof document === 'undefined') return false;

  const modalCloseBtn = document.querySelector<HTMLElement>(
    '.modal-overlay .dialog-close, .modal-overlay button[data-action="cancel"]',
  );
  if (modalCloseBtn) {
    modalCloseBtn.click();
    return true;
  }

  if (document.querySelector('.modal-overlay')) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return true;
  }

  const floatingPopups = document.querySelectorAll(
    '.context-menu, .shape-picker, .bullet-popup',
  );
  if (floatingPopups.length > 0) {
    floatingPopups.forEach((el) => el.remove());
    requestEditorFocusRestore();
    return true;
  }

  const openOverlays = document.querySelectorAll(
    '.menu-item.open, .md-sub.open, .tb-split.open, .sb-dropdown.open, .sb-overflow-host.open, .custom-select.open, .color-picker.open, .ctx-menu.visible, .cp-overlay.open',
  );
  if (openOverlays.length > 0) {
    closeToolbarPopup();
    openOverlays.forEach((el) => el.classList.remove('open', 'visible'));
    requestEditorFocusRestore();
    return true;
  }

  if (typeof bridge.destroyCurrentWindow === 'function') {
    void handleDesktopAppQuitRequest(bridge, setMessage);
    return true;
  }

  return false;
}
