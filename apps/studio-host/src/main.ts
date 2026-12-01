import { t } from './hop-i18n';
import { createBridge, isTauriRuntime } from '@/core/bridge-factory';
import {
  applyDesktopChromePlatformState,
  installNonEditorContextMenuGuards,
} from '@/core/desktop-chrome';
import { DocumentDirtyState, EventBus, initThemeSync } from '@/upstream/core';
import type { DocumentInfo } from '@/upstream/core';
import { createDesktopDocument, setupDesktopEvents } from '@/core/desktop-events';
import { detectDesktopPlatform, hydrateDesktopPlatform } from '@/core/platform';
import { CanvasView, Ruler } from '@/upstream/view';
import {
  CellSelectionRenderer,
  InputHandler,
  TableObjectRenderer,
  TableResizeRenderer,
} from '@/upstream/editor';
import { Toolbar } from '@/ui/toolbar';
import {
  CommandPalette,
  ContextMenu,
  MenuBar,
  MODAL_DIALOG_CLOSED_EVENT,
  initStyleToolbarOverflow,
} from '@/upstream/ui';
import { loadWebFonts } from '@/core/font-loader';
import { loadStoredLocalFonts } from '@/core/local-fonts';
import { isSupportedDocumentPath } from '@/core/document-files';
import { loadDocumentForOpen } from './core/document-open';
import { installMobileViewportSupport } from './core/mobile-viewport';
import {
  enhanceRendererTouchTargets,
  installMobileTouchAdapter,
  type TouchAdapterInputHandlerLike,
} from './core/mobile-touch-adapter';
import { MobileTouchToolbar } from './ui/mobile-touch-toolbar';
import { initToolbarLabels } from './host/toolbar-labels';
import { initLanguageMenu } from './host/language';
import { confirmSaveBeforeReplacingDocument } from '@/upstream/commands';
import { enhanceCustomSelects } from '@/ui/custom-select';
import { UpdateNotice, type UpdateNoticeActions } from '@/ui/update-notice';
import { HomeScreen } from '@/ui/home-screen';
import type { DesktopBridgeApi } from '@/core/tauri-bridge';
import { createCommandRuntime } from './host/command-runtime';
import {
  installEditorFocusGuard,
  type EditorFocusInputHandler,
} from './host/editor-focus-guard';
import { setupGlobalShortcuts } from './host/global-shortcuts';
import { createRendererSession } from './host/renderer-session';
import { setupStatusBarAndEditorEvents, type DirtyAwareBridge } from './host/status-bar-events';
import { setupToolbarButtons, setupZoomControls } from './host/toolbar-controls';

const wasm = createBridge();
const eventBus = new EventBus();
const documentState = new DocumentDirtyState(eventBus);
const rendererSession = createRendererSession();
initToolbarLabels();
initLanguageMenu();
documentState.installBeforeUnload(window);
initThemeSync((effective, mode) => {
  eventBus.emit('theme-changed', { mode, effective });
  eventBus.emit('command-state-changed');
});
let desktopPlatform = detectDesktopPlatform();

if (import.meta.env.DEV) {
  (window as any).__wasm = wasm;
  (window as any).__eventBus = eventBus;
  (window as any).__documentState = documentState;
}
let canvasView: CanvasView | null = null;
let inputHandler: InputHandler | null = null;
let toolbar: Toolbar | null = null;
let ruler: Ruler | null = null;
let homeScreen: HomeScreen | null = null;
let mobileTouchToolbar: MobileTouchToolbar | null = null;
let totalSections = 1;
let documentReplacementPending = false;

const sbMessage = () => document.getElementById('sb-message')!;
const sbPage = () => document.getElementById('sb-page')!;
const sbSection = () => document.getElementById('sb-section')!;
const sbZoomVal = () => document.getElementById('sb-zoom-val')!;

const commandRuntime = createCommandRuntime({
  wasm,
  eventBus,
  documentState,
  getInputHandler: () => inputHandler,
  getCanvasView: () => canvasView,
  setStatusMessage: (message) => { sbMessage().textContent = message; },
});
const { dispatcher, registry, services: commandServices } = commandRuntime;

document.addEventListener(MODAL_DIALOG_CLOSED_EVENT, () => {
  if (inputHandler?.isActive()) inputHandler.focus();
});

function createEditorContextMenuTrigger(container: HTMLElement): () => void {
  return () => {
    const rect = container.getBoundingClientRect();
    const cx = Math.round(rect.left + rect.width / 2);
    const cy = Math.round(rect.top + Math.min(220, rect.height / 3));
    const ctxEvent = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: cx,
      clientY: cy,
      button: 2,
    }) as MouseEvent & { __hopAllowContextMenu?: boolean };
    ctxEvent.__hopAllowContextMenu = true;
    container.dispatchEvent(ctxEvent);
  };
}

function wireRulerCommit(activeRuler: Ruler): void {
  activeRuler.onCommitPin = (commit) => {
    if (!inputHandler) return;
    if (commit.kind === 'paraProps') {
      inputHandler.applyParaPropsAtCursor(commit.props);
      return;
    }
    inputHandler.executeOperation({
      kind: 'snapshot',
      operationType: 'pageMargin',
      operation: (w) => {
        w.setPageMargin(commit.pageIdx, commit.marginKind, commit.hwpunit);
        return inputHandler!.getCursorPosition();
      },
    });
  };
}

function wireTouchAndMobileSupport(
  container: HTMLElement,
  tableObjectRenderer: TableObjectRenderer,
  tableResizeRenderer: TableResizeRenderer,
  pictureObjectRenderer: TableObjectRenderer,
): void {
  const isMobileTouchUi = desktopPlatform === 'android'
    || (typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches));
  const hasTouchInput = isMobileTouchUi
    || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
  let lastPointerType = isMobileTouchUi ? 'touch' : 'mouse';

  if (isMobileTouchUi) {
    document.documentElement.dataset.mobileTouch = 'true';
    document.addEventListener(
      'pointerdown',
      (event) => {
        lastPointerType = (event as PointerEvent).pointerType || lastPointerType;
      },
      true,
    );
    const touchHitOptions = { shouldExpand: () => lastPointerType !== 'mouse' };
    enhanceRendererTouchTargets(tableObjectRenderer as never, tableResizeRenderer as never, touchHitOptions);
    enhanceRendererTouchTargets(pictureObjectRenderer as never, undefined, touchHitOptions);

    mobileTouchToolbar = new MobileTouchToolbar({
      host: document.getElementById('editor-area') ?? container,
      hasDocument: () => wasm.pageCount > 0,
      dispatchCommand: (cmdId) => { dispatcher.dispatch(cmdId); },
      openContextMenuAtSelection: createEditorContextMenuTrigger(container),
    });
    installMobileViewportSupport({
      container,
      menuBar: document.getElementById('menu-bar'),
      getPageCount: () => wasm.pageCount,
      getFirstPageWidth: () => {
        if (wasm.pageCount <= 0) return null;
        try {
          return wasm.getPageInfo(0).width;
        } catch {
          return null;
        }
      },
      getZoom: () => canvasView?.getViewportManager().getZoom() ?? 1.0,
      setZoom: (zoom, anchor) => { canvasView?.getViewportManager().setZoom(zoom, anchor); },
      onVirtualKeyboardShown: () => {
        if (inputHandler?.isActive()) {
          // skipScroll = false so the active caret scrolls above the virtual keyboard.
          (inputHandler as unknown as TouchAdapterInputHandlerLike).updateCaret?.(false);
        }
      },
    });
  }

  if (hasTouchInput) {
    installMobileTouchAdapter({
      container,
      getInputHandler: () => inputHandler as unknown as TouchAdapterInputHandlerLike | null,
      eventBus,
      isDragSelectModeEnabled: () => mobileTouchToolbar?.isDragSelectMode() ?? false,
    });
  }
}

async function initialize(): Promise<void> {
  const msg = sbMessage();
  try {
    const tauriRuntime = isTauriRuntime();
    desktopPlatform = await hydrateDesktopPlatform();
    document.documentElement.dataset.platform = desktopPlatform;
    applyDesktopChromePlatformState(document, desktopPlatform);
    msg.textContent = t('hop.status.loadingWebFonts');
    await loadStoredLocalFonts().catch(() => null);
    await loadWebFonts([]);
    msg.textContent = t('hop.status.loadingEngine');
    await wasm.initialize();
    msg.textContent = t('hop.status.chooseFile');

    const container = document.getElementById('scroll-container')!;
    canvasView = new CanvasView(container, wasm, eventBus, rendererSession);
    homeScreen = new HomeScreen(container, wasm, {
      openFile: () => { dispatcher.dispatch('file:open'); },
      createNewDocument: () => { dispatcher.dispatch('file:new-doc'); },
      quitApp: desktopPlatform === 'android'
        ? () => { dispatcher.dispatch('file:quit'); }
        : undefined,
      onDocumentLoaded: (payload) => { eventBus.emit('desktop-document-loaded', payload); },
      setMessage: (message) => { sbMessage().textContent = message; },
    });

    ruler = new Ruler(
      document.getElementById('h-ruler') as HTMLCanvasElement,
      document.getElementById('v-ruler') as HTMLCanvasElement,
      container,
      eventBus,
      wasm,
      canvasView.getVirtualScroll(),
      canvasView.getViewportManager(),
    );
    wireRulerCommit(ruler);

    inputHandler = new InputHandler(
      container, wasm, eventBus,
      canvasView.getVirtualScroll(),
      canvasView.getViewportManager(),
    );
    inputHandler.setEditMode(commandRuntime.getEditMode());

    toolbar = new Toolbar(document.getElementById('style-bar')!, wasm, eventBus, dispatcher);
    initStyleToolbarOverflow(document.getElementById('style-bar'));
    toolbar.setEnabled(false);

    const tableObjectRenderer = new TableObjectRenderer(container, canvasView.getVirtualScroll());
    const tableResizeRenderer = new TableResizeRenderer(container, canvasView.getVirtualScroll());
    const pictureObjectRenderer = new TableObjectRenderer(container, canvasView.getVirtualScroll(), true);
    inputHandler.setDispatcher(dispatcher);
    inputHandler.setContextMenu(new ContextMenu(dispatcher, registry));
    inputHandler.setCommandPalette(new CommandPalette(registry, dispatcher));
    inputHandler.setCellSelectionRenderer(new CellSelectionRenderer(container, canvasView.getVirtualScroll()));
    inputHandler.setTableObjectRenderer(tableObjectRenderer);
    inputHandler.setTableResizeRenderer(tableResizeRenderer);
    inputHandler.setPictureObjectRenderer(pictureObjectRenderer);

    enhanceCustomSelects(document);
    new MenuBar(document.getElementById('menu-bar')!, eventBus, dispatcher, registry);
    installNonEditorContextMenuGuards(document);
    installEditorFocusGuard({
      getInputHandler: () => inputHandler as unknown as EditorFocusInputHandler | null,
    });

    setupToolbarButtons(dispatcher);
    setupFileInput();
    setupZoomControls({
      canvasView,
      dispatcher,
      getPageCount: () => wasm.pageCount,
      getDesktopPlatform: () => desktopPlatform,
      isTauriRuntime,
      sbZoomVal,
    });
    wireTouchAndMobileSupport(container, tableObjectRenderer, tableResizeRenderer, pictureObjectRenderer);
    setupStatusBarAndEditorEvents({
      wasm: wasm as unknown as DirtyAwareBridge,
      eventBus,
      documentState,
      getTotalSections: () => totalSections,
      sbMessage,
      sbPage,
      sbSection,
      sbZoomVal,
    });
    setupGlobalShortcuts({
      isEditorActive: () => Boolean(inputHandler?.isActive()),
      getDesktopPlatform: () => desktopPlatform,
      dispatcher,
    });

    const updateNotice = tauriRuntime && desktopPlatform !== 'android'
      ? new UpdateNotice(updateNoticeActions(wasm))
      : null;
    void setupDesktopEvents({
      bridge: wasm,
      dispatcher,
      eventBus,
      setMessage: (message) => { sbMessage().textContent = message; },
      onUpdateState: (state) => { updateNotice?.setState(state); },
    }).catch((error) => {
      console.error('[main] desktop event setup failed:', error);
    }).finally(() => {
      void homeScreen?.refresh(wasm.pageCount > 0);
      mobileTouchToolbar?.refreshVisibility();
    });

    if (import.meta.env.DEV) {
      (window as any).__inputHandler = inputHandler;
      (window as any).__canvasView = canvasView;
    }
  } catch (error) {
    msg.textContent = t('hop.status.engineInitFailed', { error: String(error) });
    console.error('[main] 문서 엔진 초기화 실패:', error);
  }
}

function updateNoticeActions(bridge: unknown): UpdateNoticeActions {
  const desktop = bridge as Partial<
    Pick<DesktopBridgeApi, 'startUpdateInstall' | 'restartToApplyUpdate'>
  >;
  return {
    startUpdateInstall: desktop.startUpdateInstall ? () => desktop.startUpdateInstall!() : undefined,
    restartToApplyUpdate: desktop.restartToApplyUpdate ? () => desktop.restartToApplyUpdate!() : undefined,
  };
}

function setupFileInput(): void {
  const fileInput = document.getElementById('file-input') as HTMLInputElement;
  fileInput.addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    const skipUnsavedGuard = input.dataset.skipUnsavedGuard === 'true';
    delete input.dataset.skipUnsavedGuard;
    const file = input.files?.[0];
    if (!file) return;
    if (!isSupportedDocumentPath(file.name)) {
      alert(t('hop.status.onlyHwpSupported'));
      fileInput.value = '';
      return;
    }
    await loadFile(file, { skipUnsavedGuard });
    fileInput.value = '';
  });

  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => e.preventDefault());

  const container = document.getElementById('scroll-container')!;
  container.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (!isTauriRuntime()) container.classList.add('drag-over');
  });
  container.addEventListener('dragleave', () => { container.classList.remove('drag-over'); });
  container.addEventListener('drop', async (e) => {
    e.preventDefault();
    container.classList.remove('drag-over');
    if (isTauriRuntime()) return;
    const file = e.dataTransfer?.files[0];
    if (!file) return;
    if (!isSupportedDocumentPath(file.name)) {
      alert(t('hop.status.onlyHwpSupported'));
      return;
    }
    await loadFile(file);
  });
}

async function initializeDocument(docInfo: DocumentInfo, displayName: string): Promise<void> {
  const msg = sbMessage();
  try {
    eventBus.emit('document-swapped');
    canvasView?.prepareDocumentLoad();
    if (docInfo.fontsUsed?.length) {
      await loadWebFonts(docInfo.fontsUsed, (loaded, total) => {
        msg.textContent = t('hop.status.loadingFonts', { loaded, total });
      });
    }
    msg.textContent = displayName;
    totalSections = docInfo.sectionCount ?? 1;
    sbSection().textContent = t('ui.sbSection.text', { p1: 1, p2: totalSections });
    void homeScreen?.refresh(true);
    mobileTouchToolbar?.refreshVisibility();
    inputHandler?.deactivate();
    const desktopZoom = isTauriRuntime() && desktopPlatform !== 'android'
      ? canvasView?.getViewportManager().getZoom()
      : undefined;
    await canvasView?.loadDocument();
    if (desktopZoom !== undefined) canvasView?.getViewportManager().setZoom(desktopZoom);
    toolbar?.setEnabled(true);
    toolbar?.initFontDropdown(docInfo.fontsUsed);
    toolbar?.initStyleDropdown();
    inputHandler?.activateWithCaretPosition();
    documentState.markClean('document-initialized');
  } catch (error) {
    console.error('[initDoc] 오류:', error);
    if (window.innerWidth < 768) alert(t('hop.status.initError', { error: String(error) }));
  }
}

async function canReplaceCurrentDocument(skipUnsavedGuard?: boolean): Promise<boolean> {
  return skipUnsavedGuard === true || await confirmSaveBeforeReplacingDocument(commandServices);
}

async function loadFile(file: File, options: { skipUnsavedGuard?: boolean } = {}): Promise<void> {
  if (documentReplacementPending) return;
  documentReplacementPending = true;
  const msg = sbMessage();
  const previousMessage = msg.textContent;
  try {
    if (!await canReplaceCurrentDocument(options.skipUnsavedGuard)) return;
    msg.textContent = t('hop.status.loadingFile');
    const startTime = performance.now();
    const data = new Uint8Array(await file.arrayBuffer());
    const docInfo = await loadDocumentForOpen(wasm, data, file.name);
    if (!docInfo) {
      msg.textContent = previousMessage;
      return;
    }
    const elapsed = performance.now() - startTime;
    await initializeDocument(
      docInfo,
      t('ui.sbMessage.filePagesTimed', { p1: file.name, p2: docInfo.pageCount, p3: elapsed.toFixed(1) }),
    );
  } catch (error) {
    const errMsg = t('hop.status.fileLoadFailed', { error: String(error) });
    msg.textContent = errMsg;
    console.error('[main] 파일 로드 실패:', error);
    if (window.innerWidth < 768) alert(errMsg);
  } finally {
    documentReplacementPending = false;
  }
}

async function createNewDocument(): Promise<void> {
  if (documentReplacementPending) return;
  documentReplacementPending = true;
  const msg = sbMessage();
  const previousMessage = msg.textContent;
  let completed = false;
  try {
    msg.textContent = t('hop.status.creatingDocument');
    const payload = await createDesktopDocument(wasm);
    if (payload) {
      await initializeDocument(payload.docInfo, payload.message);
      completed = true;
      return;
    }
    if (isTauriRuntime() || !await canReplaceCurrentDocument()) return;

    const docInfo = wasm.createNewDocument();
    await initializeDocument(docInfo, t('ui.sbMessage.newDocPages', { p1: docInfo.pageCount }));
    completed = true;
  } catch (error) {
    completed = true;
    msg.textContent = t('hop.status.createDocumentFailed', { error: String(error) });
    console.error('[main] 새 문서 생성 실패:', error);
  } finally {
    if (!completed) msg.textContent = previousMessage;
    documentReplacementPending = false;
  }
}

eventBus.on('create-new-document', () => { createNewDocument(); });
eventBus.on('desktop-document-loaded', (payload) => {
  const p = payload as { docInfo: DocumentInfo; message: string };
  initializeDocument(p.docInfo, p.message);
});
eventBus.on('desktop-document-saved', (payload) => {
  const saved = payload as { dirty?: boolean } | undefined;
  const bridge = wasm as unknown as DirtyAwareBridge;
  if (saved?.dirty || bridge.hasUnsavedChanges?.()) {
    documentState.markDirty('edited-during-save');
    sbMessage().textContent = t('hop.status.modified');
    return;
  }
  documentState.markClean('save');
  sbMessage().textContent = t('hop.status.saved');
});
eventBus.on('desktop-status', (message) => { sbMessage().textContent = String(message); });
eventBus.on('equation-edit-request', () => { dispatcher.dispatch('insert:equation-edit'); });

initialize();
