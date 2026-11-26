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
  createFrameCoalescer,
  dispatchSyntheticMouse,
  installMobileUiTouchHelpers,
} from './mobile-ui-touch';

export {
  enhanceRendererTouchTargets,
  shouldStartImmediateTouchDrag,
  type TouchAdapterInputHandlerLike,
};

export interface MobileTouchAdapterOptions {
  container: HTMLElement;
  getInputHandler(): TouchAdapterInputHandlerLike | null;
  isDragSelectModeEnabled?(): boolean;
  onGestureComplete?(): void;
}

const SCROLL_SLOP_PX = 14;
const HOLD_SELECT_DELAY_MS = 220;
const DOUBLE_TAP_DELAY_MS = 320;
const DOUBLE_TAP_DISTANCE_PX = 24;

export function installMobileTouchAdapter(options: MobileTouchAdapterOptions): () => void {
  const { container, getInputHandler, isDragSelectModeEnabled, onGestureComplete } = options;
  const selectionHandles = createTouchSelectionHandles(container, getInputHandler);
  const disposeUiTouchHelpers = installMobileUiTouchHelpers();

  type TouchMode = 'idle' | 'pending' | 'dragging' | 'scrolling';
  let mode: TouchMode = 'idle';
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let touchTarget: EventTarget = container;
  let holdActivatedSelection = false;
  let draggedAfterHold = false;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let lastTapTime = 0;
  let lastTapX = 0;
  let lastTapY = 0;
  let lastTouchInteractionAt = 0;
  let savedOverflow = '';

  const clearTimers = (): void => {
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
  };

  const lockContainerScroll = (): void => {
    if (container.style) {
      savedOverflow = container.style.overflow;
      container.style.overflow = 'hidden';
    }
  };

  const unlockContainerScroll = (): void => {
    if (container.style) {
      container.style.overflow = savedOverflow;
    }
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
    mode = 'dragging';
    lockContainerScroll();
    dispatchSyntheticMouse(touchTarget, 'mousedown', startX, startY, 0);
    if (activateHoldHighlight) {
      holdActivatedSelection = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(15);
        } catch {
          // Ignore vibration permission errors.
        }
      }
      expandInitialHoldSelection(getInputHandler());
      selectionHandles.sync();
    }
  };

  // Suppress Android WebView's native long-press contextmenu during touch selection
  // so it never interrupts hold-to-select-multiple-characters.
  const onContextMenuCapture = (event: Event): void => {
    const allowed =
      (event as Event & { __hopAllowContextMenu?: boolean }).__hopAllowContextMenu === true;
    if (allowed) return;
    if (mode !== 'idle' || Date.now() - lastTouchInteractionAt < 600) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };

  const onTouchStart = (event: TouchEvent): void => {
    lastTouchInteractionAt = Date.now();
    const targetEl = event.target as HTMLElement | null;
    if (targetEl?.closest?.('.hop-sel-handle')) return;

    if (event.touches.length !== 1) {
      clearTimers();
      dragMoveCoalescer.flush();
      if (mode === 'dragging') {
        unlockContainerScroll();
        dispatchSyntheticMouse(document, 'mouseup', lastX, lastY, 0);
      }
      mode = 'idle';
      return;
    }

    const touch = event.touches[0]!;
    startX = touch.clientX;
    startY = touch.clientY;
    lastX = startX;
    lastY = startY;
    touchTarget = event.target ?? container;
    holdActivatedSelection = false;
    draggedAfterHold = false;
    clearTimers();
    dragMoveCoalescer.cancel();

    dispatchSyntheticMouse(container, 'mousemove', startX, startY, 0);

    const ih = getInputHandler();
    if (
      shouldStartImmediateTouchDrag(
        ih,
        container,
        startX,
        startY,
        isDragSelectModeEnabled?.() ?? false,
      )
    ) {
      beginDragAtStartPoint(false);
      return;
    }

    mode = 'pending';
    holdTimer = setTimeout(() => {
      holdTimer = null;
      if (mode !== 'pending') return;
      beginDragAtStartPoint(true);
    }, HOLD_SELECT_DELAY_MS);
  };

  const onTouchMove = (event: TouchEvent): void => {
    lastTouchInteractionAt = Date.now();
    if (event.touches.length !== 1) return;
    const touch = event.touches[0]!;
    lastX = touch.clientX;
    lastY = touch.clientY;

    if (mode === 'dragging') {
      if (event.cancelable) event.preventDefault();
      if (Math.hypot(lastX - startX, lastY - startY) > 6) {
        draggedAfterHold = true;
      }
      dragMoveCoalescer.schedule(lastX, lastY);
      return;
    }

    if (mode !== 'pending') return;
    const dx = lastX - startX;
    const dy = lastY - startY;
    if (Math.hypot(dx, dy) <= SCROLL_SLOP_PX) return;

    clearTimers();
    const canHorizontalScroll =
      (container.scrollWidth ?? 0) > (container.clientWidth ?? 0) + 8;
    const isHorizontalTextSwipe = !canHorizontalScroll && Math.abs(dx) > Math.abs(dy) * 1.35;

    if (isHorizontalTextSwipe) {
      if (event.cancelable) event.preventDefault();
      beginDragAtStartPoint(false);
      draggedAfterHold = true;
      dragMoveCoalescer.schedule(lastX, lastY);
    } else {
      mode = 'scrolling';
      selectionHandles.clear();
    }
  };

  const onTouchEnd = (event: TouchEvent): void => {
    lastTouchInteractionAt = Date.now();
    clearTimers();
    if (mode === 'dragging') {
      dragMoveCoalescer.flush();
      unlockContainerScroll();
      if (event.cancelable) event.preventDefault();
      const ih = getInputHandler();
      if (holdActivatedSelection && !draggedAfterHold) {
        ih?.stopTextSelectionDrag?.();
        const ordered = ih?.cursor?.getSelectionOrdered?.();
        const isCollapsed =
          !ordered ||
          (ordered.start.sectionIndex === ordered.end.sectionIndex &&
            ordered.start.paragraphIndex === ordered.end.paragraphIndex &&
            ordered.start.charOffset === ordered.end.charOffset);
        if (isCollapsed) {
          expandInitialHoldSelection(ih);
        }
        ih?.updateCaret?.(true);
        ih?.updateSelection?.();
      } else {
        dispatchSyntheticMouse(document, 'mouseup', lastX, lastY, 0);
      }
      selectionHandles.sync();
      mode = 'idle';
      onGestureComplete?.();
      return;
    }

    if (mode === 'pending') {
      const now = Date.now();
      if (
        now - lastTapTime <= DOUBLE_TAP_DELAY_MS &&
        Math.hypot(lastX - lastTapX, lastY - lastTapY) <= DOUBLE_TAP_DISTANCE_PX
      ) {
        lastTapTime = 0;
        dispatchSyntheticMouse(touchTarget, 'dblclick', lastX, lastY, 0);
      } else {
        lastTapTime = now;
        lastTapX = lastX;
        lastTapY = lastY;
      }
      setTimeout(() => selectionHandles.sync(), 0);
      onGestureComplete?.();
    }
    mode = 'idle';
  };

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
    container.removeEventListener('contextmenu', onContextMenuCapture, true);
    container.removeEventListener('touchstart', onTouchStart);
    container.removeEventListener('touchmove', onTouchMove);
    container.removeEventListener('touchend', onTouchEnd);
    container.removeEventListener('touchcancel', onTouchEnd);
  };
}
