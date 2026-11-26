import type { TouchAdapterInputHandlerLike } from './mobile-touch-hit';
import { createFrameCoalescer } from './mobile-ui-touch';

export interface SelectionHandlesController {
  sync(): void;
  clear(): void;
  dispose(): void;
}

export function expandInitialHoldSelection(ih: TouchAdapterInputHandlerLike | null): boolean {
  const cursor = ih?.cursor;
  if (!ih || !cursor) return false;
  if (
    cursor.isInPictureObjectSelection?.() ||
    cursor.isInTableObjectSelection?.() ||
    cursor.isInCellSelectionMode?.()
  ) {
    return false;
  }

  if (cursor.isInHeaderFooter?.()) {
    cursor.setHfAnchor?.();
    const before = cursor.hfCharOffset ?? 0;
    cursor.moveHorizontalInHf?.(1);
    if ((cursor.hfCharOffset ?? 0) === before) {
      cursor.moveHorizontalInHf?.(-1);
    }
    ih.updateCaretDuringDrag?.();
    ih.updateSelection?.();
    return true;
  }

  if (cursor.isInFootnote?.()) {
    cursor.setFnAnchor?.();
    const before = cursor.fnCharOffset ?? 0;
    cursor.moveHorizontalInFn?.(1);
    if ((cursor.fnCharOffset ?? 0) === before) {
      cursor.moveHorizontalInFn?.(-1);
    }
    ih.updateCaretDuringDrag?.();
    ih.updateSelection?.();
    return true;
  }

  const startPos = cursor.getPosition?.();
  if (!startPos) return false;
  cursor.setAnchor?.();
  cursor.moveHorizontal?.(1);
  const afterRight = cursor.getPosition?.();
  const movedRight =
    afterRight &&
    (afterRight.charOffset !== startPos.charOffset ||
      afterRight.paragraphIndex !== startPos.paragraphIndex);
  if (!movedRight) {
    cursor.moveHorizontal?.(-1);
  }
  ih.updateCaretDuringDrag?.();
  ih.updateSelection?.();
  return true;
}

export function createTouchSelectionHandles(
  container: HTMLElement,
  getInputHandler: () => TouchAdapterInputHandlerLike | null,
): SelectionHandlesController {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return { sync() {}, clear() {}, dispose() {} };
  }

  const startHandle = createHandleElement('start');
  const endHandle = createHandleElement('end');
  let activeHandle: 'start' | 'end' | null = null;
  let savedOverflow = '';
  let lastCoordsKey = '';

  const attachToScrollContent = (): HTMLElement | null => {
    const scrollContent = container.querySelector<HTMLElement>('#scroll-content');
    if (!scrollContent) return null;
    if (startHandle.parentElement !== scrollContent) {
      scrollContent.append(startHandle, endHandle);
    }
    return scrollContent;
  };

  const clear = (): void => {
    startHandle.hidden = true;
    endHandle.hidden = true;
    lastCoordsKey = '';
  };

  const sync = (): void => {
    const scrollContent = attachToScrollContent();
    if (!scrollContent) return;
    const layer = scrollContent.querySelector<HTMLElement>('.selection-layer');
    if (!layer) {
      clear();
      return;
    }

    let first: HTMLElement | null = null;
    let last: HTMLElement | null = null;
    const nodes = layer.querySelectorAll<HTMLElement>('.selection-highlight');
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i]!;
      if (el.style.display === 'none' || !(parseFloat(el.style.width || '0') >= 0)) continue;
      if (!first) first = el;
      last = el;
    }

    const ih = getInputHandler();
    const sel = ih?.cursor?.getSelectionOrdered?.();
    const hasNonEmptyBodySel =
      sel &&
      (sel.start.sectionIndex !== sel.end.sectionIndex ||
        sel.start.paragraphIndex !== sel.end.paragraphIndex ||
        sel.start.charOffset !== sel.end.charOffset ||
        sel.start.cellParaIndex !== sel.end.cellParaIndex);
    const hasSubmodeSel =
      Boolean(ih?.cursor?.getHeaderFooterSelectionOrdered?.()) ||
      Boolean(ih?.cursor?.getFootnoteSelectionOrdered?.());

    if (!first || !last || (!hasNonEmptyBodySel && !hasSubmodeSel)) {
      clear();
      return;
    }

    const firstLeft = parseFloat(first.style.left || '0');
    const firstBottom = parseFloat(first.style.top || '0') + parseFloat(first.style.height || '16');
    const lastRight = parseFloat(last.style.left || '0') + parseFloat(last.style.width || '2');
    const lastBottom = parseFloat(last.style.top || '0') + parseFloat(last.style.height || '16');

    const nextKey = `${firstLeft}:${firstBottom}:${lastRight}:${lastBottom}`;
    if (nextKey !== lastCoordsKey) {
      lastCoordsKey = nextKey;
      startHandle.style.left = `${firstLeft}px`;
      startHandle.style.top = `${firstBottom}px`;
      endHandle.style.left = `${lastRight}px`;
      endHandle.style.top = `${lastBottom}px`;
    }
    startHandle.hidden = false;
    endHandle.hidden = false;
  };

  const dragCoalescer = createFrameCoalescer((targetX, targetY) => {
    const ih = getInputHandler();
    if (!ih) return;
    ih.isDragging = true;
    ih.updateTextSelectionDragPointer?.({ clientX: targetX, clientY: targetY });
    ih.updateTextSelectionDragFromPointer?.();
    ih.updateSelection?.();
    sync();
  });

  const bindHandleTouch = (handleEl: HTMLElement, which: 'start' | 'end'): void => {
    handleEl.addEventListener(
      'touchstart',
      (event: TouchEvent) => {
        if (event.touches.length !== 1) return;
        event.preventDefault();
        event.stopPropagation();
        const ih = getInputHandler();
        const cursor = ih?.cursor;
        if (!ih || !cursor) return;

        const ordered = cursor.getSelectionOrdered?.();
        if (ordered) {
          const anchorPos = which === 'start' ? ordered.end : ordered.start;
          const focusPos = which === 'start' ? ordered.start : ordered.end;
          cursor.clearSelection?.();
          cursor.moveTo?.(anchorPos);
          cursor.setAnchor?.();
          cursor.moveTo?.(focusPos);
        }

        activeHandle = which;
        ih.isDragging = true;
        if (container.style) {
          savedOverflow = container.style.overflow;
          container.style.overflow = 'hidden';
        }
      },
      { passive: false },
    );

    handleEl.addEventListener(
      'touchmove',
      (event: TouchEvent) => {
        if (activeHandle !== which || event.touches.length !== 1) return;
        event.preventDefault();
        event.stopPropagation();
        const touch = event.touches[0]!;
        dragCoalescer.schedule(touch.clientX, touch.clientY - 18);
      },
      { passive: false },
    );

    const onHandleEnd = (event: TouchEvent): void => {
      if (activeHandle !== which) return;
      event.preventDefault();
      event.stopPropagation();
      dragCoalescer.flush();
      activeHandle = null;
      const ih = getInputHandler();
      if (ih) {
        ih.stopTextSelectionDrag?.();
        ih.updateCaret?.(true);
        ih.updateSelection?.();
      }
      if (container.style) {
        container.style.overflow = savedOverflow;
      }
      sync();
    };

    handleEl.addEventListener('touchend', onHandleEnd, { passive: false });
    handleEl.addEventListener('touchcancel', onHandleEnd, { passive: false });
  };

  bindHandleTouch(startHandle, 'start');
  bindHandleTouch(endHandle, 'end');

  return {
    sync,
    clear,
    dispose() {
      dragCoalescer.cancel();
      startHandle.remove();
      endHandle.remove();
    },
  };
}

function createHandleElement(which: 'start' | 'end'): HTMLDivElement {
  const el = document.createElement('div');
  el.className = `hop-sel-handle hop-sel-handle-${which}`;
  el.hidden = true;
  const pin = document.createElement('div');
  pin.className = 'hop-sel-handle-pin';
  el.appendChild(pin);
  return el;
}
