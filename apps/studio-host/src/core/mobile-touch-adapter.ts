import {
  createTouchSelectionHandles,
  expandInitialHoldSelection,
} from './mobile-selection-handles';
import {
  enhanceRendererTouchTargets,
  shouldStartImmediateTouchDrag,
  type TouchAdapterInputHandlerLike,
} from './mobile-touch-hit';
import {
  beginTouchGesture,
  classifyPendingMove,
  createTouchGestureState,
  HOLD_DRAG_THRESHOLD_PX,
  HOLD_SELECT_DELAY_MS,
  isSelectionCollapsed,
  recordTapAndCheckDoubleTap,
  shouldSuppressTouchContextMenu,
  updateTouchPoint,
} from './mobile-touch-state';
import {
  createContainerScrollLock,
  createFrameCoalescer,
  dispatchSyntheticMouse,
  installMobileUiTouchHelpers,
} from './mobile-ui-touch';

export {
  enhanceRendererTouchTargets,
  shouldStartImmediateTouchDrag,
  type TouchAdapterInputHandlerLike,
};

export interface TouchAdapterEventBusLike {
  on(event: string, listener: (...args: unknown[]) => void): void;
  off?(event: string, listener: (...args: unknown[]) => void): void;
}

export interface MobileTouchAdapterOptions {
  container: HTMLElement;
  getInputHandler(): TouchAdapterInputHandlerLike | null;
  eventBus?: TouchAdapterEventBusLike;
  isDragSelectModeEnabled?(): boolean;
  onGestureComplete?(): void;
}

function vibrateBriefly(): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(15);
  } catch {
    // Ignore vibration permission errors.
  }
}

export function installMobileTouchAdapter(options: MobileTouchAdapterOptions): () => void {
  const { container, getInputHandler, eventBus, isDragSelectModeEnabled, onGestureComplete } = options;
  const selectionHandles = createTouchSelectionHandles(container, getInputHandler);
  const scrollLock = createContainerScrollLock(container);
  const disposeUiTouchHelpers = installMobileUiTouchHelpers();
  const state = createTouchGestureState(container);
  let holdTimer: ReturnType<typeof setTimeout> | null = null;

  const clearTimers = (): void => {
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
  };

  const lockContainerScroll = (): void => {
    scrollLock.lock();
  };

  const unlockContainerScroll = (): void => {
    scrollLock.unlock();
  };

  const applyDragPointToInputHandler = (clientX: number, clientY: number): void => {
    dispatchSyntheticMouse(container, 'mousemove', clientX, clientY, 0);
    const ih = getInputHandler();
    if (ih?.isDragging) {
      ih.updateTextSelectionDragPointer?.({ clientX, clientY });
      ih.updateTextSelectionDragFromPointer?.();
      ih.updateSelection?.();
    }
    selectionHandles.sync();
  };

  const dragMoveCoalescer = createFrameCoalescer(applyDragPointToInputHandler);

  const beginDragAtStartPoint = (activateHoldHighlight: boolean): void => {
    state.mode = 'dragging';
    lockContainerScroll();
    dispatchSyntheticMouse(state.touchTarget, 'mousedown', state.startX, state.startY, 0);
    if (!activateHoldHighlight) return;
    state.holdActivatedSelection = true;
    vibrateBriefly();
    expandInitialHoldSelection(getInputHandler());
    selectionHandles.sync();
  };

  const finishDragGesture = (event: TouchEvent): void => {
    dragMoveCoalescer.flush();
    unlockContainerScroll();
    if (event.cancelable) event.preventDefault();
    const ih = getInputHandler();
    if (state.holdActivatedSelection && !state.draggedAfterHold) {
      ih?.stopTextSelectionDrag?.();
      if (isSelectionCollapsed(ih)) expandInitialHoldSelection(ih);
      ih?.updateCaret?.(true);
      ih?.updateSelection?.();
    } else {
      dispatchSyntheticMouse(document, 'mouseup', state.lastX, state.lastY, 0);
    }
    selectionHandles.sync();
    state.mode = 'idle';
    onGestureComplete?.();
  };

  // Suppress Android WebView's native long-press contextmenu during touch selection
  // so it never interrupts hold-to-select-multiple-characters.
  const onContextMenuCapture = (event: Event): void => {
    const allowed =
      (event as Event & { __hopAllowContextMenu?: boolean }).__hopAllowContextMenu === true;
    if (allowed) return;
    if (shouldSuppressTouchContextMenu(state, Date.now())) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  const onTouchStart = (event: TouchEvent): void => {
    const now = Date.now();
    state.lastTouchInteractionAt = now;
    const targetEl = event.target as HTMLElement | null;
    if (targetEl?.closest?.('.hop-sel-handle')) return;

    if (event.touches.length !== 1) {
      clearTimers();
      dragMoveCoalescer.flush();
      if (state.mode === 'dragging') {
        unlockContainerScroll();
        dispatchSyntheticMouse(document, 'mouseup', state.lastX, state.lastY, 0);
      }
      state.mode = 'idle';
      return;
    }

    const touch = event.touches[0]!;
    beginTouchGesture(state, touch.clientX, touch.clientY, event.target ?? container, now);
    clearTimers();
    dragMoveCoalescer.cancel();
    dispatchSyntheticMouse(container, 'mousemove', state.startX, state.startY, 0);

    const immediate = shouldStartImmediateTouchDrag(
      getInputHandler(),
      container,
      state.startX,
      state.startY,
      isDragSelectModeEnabled?.() ?? false,
    );
    if (immediate) {
      beginDragAtStartPoint(false);
      return;
    }

    state.mode = 'pending';
    holdTimer = setTimeout(() => {
      holdTimer = null;
      if (state.mode === 'pending') beginDragAtStartPoint(true);
    }, HOLD_SELECT_DELAY_MS);
  };

  const onTouchMove = (event: TouchEvent): void => {
    const now = Date.now();
    if (event.touches.length !== 1) {
      state.lastTouchInteractionAt = now;
      return;
    }
    const touch = event.touches[0]!;
    updateTouchPoint(state, touch.clientX, touch.clientY, now);

    if (state.mode === 'dragging') {
      if (event.cancelable) event.preventDefault();
      if (Math.hypot(state.lastX - state.startX, state.lastY - state.startY) > HOLD_DRAG_THRESHOLD_PX) {
        state.draggedAfterHold = true;
      }
      dragMoveCoalescer.schedule(state.lastX, state.lastY);
      return;
    }
    if (state.mode !== 'pending') return;

    const canHorizontalScroll = (container.scrollWidth ?? 0) > (container.clientWidth ?? 0) + 8;
    const decision = classifyPendingMove(state, canHorizontalScroll);
    if (decision === 'none') return;

    clearTimers();
    if (decision === 'horizontal-drag') {
      if (event.cancelable) event.preventDefault();
      beginDragAtStartPoint(false);
      state.draggedAfterHold = true;
      dragMoveCoalescer.schedule(state.lastX, state.lastY);
    } else {
      state.mode = 'scrolling';
      selectionHandles.clear();
    }
  };

  const onTouchEnd = (event: TouchEvent): void => {
    const now = Date.now();
    state.lastTouchInteractionAt = now;
    clearTimers();
    if (state.mode === 'dragging') {
      finishDragGesture(event);
      return;
    }
    if (state.mode === 'pending') {
      if (recordTapAndCheckDoubleTap(state, now)) {
        dispatchSyntheticMouse(state.touchTarget, 'dblclick', state.lastX, state.lastY, 0);
      }
      setTimeout(() => selectionHandles.sync(), 0);
      onGestureComplete?.();
    }
    state.mode = 'idle';
  };

  const onDocumentSwapped = (): void => {
    selectionHandles.clear();
  };
  const onDocumentEdited = (): void => {
    selectionHandles.sync();
  };
  eventBus?.on('document-swapped', onDocumentSwapped);
  eventBus?.on('document-changed', onDocumentEdited);
  eventBus?.on('document-mutated', onDocumentEdited);

  container.addEventListener('contextmenu', onContextMenuCapture, true);
  container.addEventListener('touchstart', onTouchStart, { passive: true });
  container.addEventListener('touchmove', onTouchMove, { passive: false });
  container.addEventListener('touchend', onTouchEnd, { passive: false });
  container.addEventListener('touchcancel', onTouchEnd, { passive: false });

  return () => {
    clearTimers();
    dragMoveCoalescer.cancel();
    unlockContainerScroll();
    selectionHandles.dispose();
    disposeUiTouchHelpers();
    eventBus?.off?.('document-swapped', onDocumentSwapped);
    eventBus?.off?.('document-changed', onDocumentEdited);
    eventBus?.off?.('document-mutated', onDocumentEdited);
    container.removeEventListener('contextmenu', onContextMenuCapture, true);
    container.removeEventListener('touchstart', onTouchStart);
    container.removeEventListener('touchmove', onTouchMove);
    container.removeEventListener('touchend', onTouchEnd);
    container.removeEventListener('touchcancel', onTouchEnd);
  };
}
