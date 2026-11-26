export interface TouchDocumentPositionLike {
  sectionIndex: number;
  paragraphIndex: number;
  charOffset: number;
  parentParaIndex?: number;
  controlIndex?: number;
  cellIndex?: number;
  cellParaIndex?: number;
}

export interface TouchAdapterInputHandlerLike {
  isDragging?: boolean;
  imagePlacementMode?: boolean;
  textboxPlacementMode?: boolean;
  connectorDrawingMode?: boolean;
  polygonDrawingMode?: boolean;
  highlightPenColor?: string | null;
  tableResizeRenderer?: {
    hitTestBorder?: (pageX: number, pageY: number, bboxes: unknown[], tolerance?: number) => unknown;
  } | null;
  pictureObjectRenderer?: {
    getHandleAtPoint?: (x: number, y: number) => string | null;
    handles?: Array<{ dir: string; cx: number; cy: number }>;
  } | null;
  tableObjectRenderer?: {
    getHandleAtPoint?: (x: number, y: number) => string | null;
    handles?: Array<{ dir: string; cx: number; cy: number }>;
  } | null;
  cachedCellBboxes?: Array<{ pageIndex: number; x: number; y: number; w: number; h: number }> | null;
  cursor?: {
    isInCellSelectionMode?: () => boolean;
    isInPictureObjectSelection?: () => boolean;
    isInTableObjectSelection?: () => boolean;
    isInHeaderFooter?: () => boolean;
    isInFootnote?: () => boolean;
    hfCharOffset?: number;
    fnCharOffset?: number;
    getPosition?: () => TouchDocumentPositionLike;
    moveTo?: (pos: TouchDocumentPositionLike) => void;
    setAnchor?: () => void;
    setHfAnchor?: () => void;
    setFnAnchor?: () => void;
    clearSelection?: () => void;
    moveHorizontal?: (delta: number) => void;
    moveHorizontalInHf?: (delta: number) => void;
    moveHorizontalInFn?: (delta: number) => void;
    getSelectionOrdered?: () => { start: TouchDocumentPositionLike; end: TouchDocumentPositionLike } | null;
    getHeaderFooterSelectionOrdered?: () => unknown;
    getFootnoteSelectionOrdered?: () => unknown;
    getSelectedPictureRef?: () => unknown;
    getSelectedPictureRefs?: () => unknown[];
    getSelectedTableRef?: () => { sec: number; ppi: number; ci: number } | null;
  };
  updateTextSelectionDragPointer?: (e: { clientX: number; clientY: number }) => void;
  updateTextSelectionDragFromPointer?: () => void;
  stopTextSelectionDrag?: () => void;
  updateCaretDuringDrag?: () => void;
  updateSelection?: () => void;
  updateCaret?: (skipScroll?: boolean) => void;
  findPictureBbox?: (ref: unknown) => { pageIndex: number; x: number; y: number; w: number; h: number } | null;
  pagePointFromClientPoint?: (clientX: number, clientY: number) => {
    pageIdx: number;
    pageX: number;
    pageY: number;
  } | null;
  wasm?: {
    pageCount?: number;
    getTableBBoxAtPage?: (
      sec: number,
      ppi: number,
      ci: number,
      pageIdx: number,
    ) => { x: number; y: number; width: number; height: number };
  };
}

export const TOUCH_HANDLE_RADIUS_PX = 24;
export const TOUCH_BORDER_TOLERANCE_PX = 10;

export function enhanceRendererTouchTargets(
  objectRenderer: TouchAdapterInputHandlerLike['pictureObjectRenderer'],
  resizeRenderer?: TouchAdapterInputHandlerLike['tableResizeRenderer'],
): void {
  if (objectRenderer && typeof objectRenderer.getHandleAtPoint === 'function') {
    const originalGetHandle = objectRenderer.getHandleAtPoint.bind(objectRenderer);
    objectRenderer.getHandleAtPoint = (x: number, y: number): string | null => {
      const exact = originalGetHandle(x, y);
      if (exact) return exact;
      const handles = objectRenderer.handles;
      if (!Array.isArray(handles) || handles.length === 0) return null;

      let bestDir: string | null = null;
      let bestDist = TOUCH_HANDLE_RADIUS_PX + 1;
      for (const h of handles) {
        const dist = Math.hypot(x - h.cx, y - h.cy);
        const radius = h.dir === 'rotate' ? TOUCH_HANDLE_RADIUS_PX + 4 : TOUCH_HANDLE_RADIUS_PX;
        if (dist <= radius && dist < bestDist) {
          bestDist = dist;
          bestDir = h.dir;
        }
      }
      return bestDir;
    };
  }

  if (resizeRenderer && typeof resizeRenderer.hitTestBorder === 'function') {
    const originalHitBorder = resizeRenderer.hitTestBorder.bind(resizeRenderer);
    resizeRenderer.hitTestBorder = (
      pageX: number,
      pageY: number,
      bboxes: unknown[],
      tolerance = TOUCH_BORDER_TOLERANCE_PX,
    ): unknown => originalHitBorder(pageX, pageY, bboxes, Math.max(tolerance, TOUCH_BORDER_TOLERANCE_PX));
  }
}

export function shouldStartImmediateTouchDrag(
  ih: TouchAdapterInputHandlerLike | null,
  container: HTMLElement,
  clientX: number,
  clientY: number,
  dragSelectMode = false,
): boolean {
  if (!ih || (ih.wasm?.pageCount ?? 0) <= 0) return false;
  if (dragSelectMode) return true;
  if (
    ih.imagePlacementMode ||
    ih.textboxPlacementMode ||
    ih.connectorDrawingMode ||
    ih.polygonDrawingMode ||
    Boolean(ih.highlightPenColor)
  ) {
    return true;
  }
  if (ih.cursor?.isInCellSelectionMode?.()) return true;

  const scrollContent = container.querySelector<HTMLElement>('#scroll-content');
  if (!scrollContent) return false;
  const contentRect = scrollContent.getBoundingClientRect();
  const contentX = clientX - contentRect.left;
  const contentY = clientY - contentRect.top;

  if (isTouchingSelectedPicture(ih, contentX, contentY, clientX, clientY)) return true;
  if (isTouchingSelectedTable(ih, contentX, contentY, clientX, clientY)) return true;

  const pagePt = ih.pagePointFromClientPoint?.(clientX, clientY);
  if (pagePt && ih.tableResizeRenderer?.hitTestBorder && ih.cachedCellBboxes?.length) {
    const pageBboxes = ih.cachedCellBboxes.filter((b) => b.pageIndex === pagePt.pageIdx);
    if (
      pageBboxes.length > 0 &&
      ih.tableResizeRenderer.hitTestBorder(pagePt.pageX, pagePt.pageY, pageBboxes, TOUCH_BORDER_TOLERANCE_PX)
    ) {
      return true;
    }
  }

  return false;
}

function isTouchingSelectedPicture(
  ih: TouchAdapterInputHandlerLike,
  contentX: number,
  contentY: number,
  clientX: number,
  clientY: number,
): boolean {
  if (!ih.cursor?.isInPictureObjectSelection?.()) return false;
  if (ih.pictureObjectRenderer?.getHandleAtPoint?.(contentX, contentY)) return true;
  const pagePt = ih.pagePointFromClientPoint?.(clientX, clientY);
  const refs = ih.cursor.getSelectedPictureRefs?.() ?? [];
  const activeRefs = refs.length > 0 ? refs : [ih.cursor.getSelectedPictureRef?.()].filter(Boolean);
  for (const ref of activeRefs) {
    const bbox = ih.findPictureBbox?.(ref);
    if (
      bbox &&
      pagePt &&
      pagePt.pageIdx === bbox.pageIndex &&
      pagePt.pageX >= bbox.x - 12 &&
      pagePt.pageX <= bbox.x + bbox.w + 12 &&
      pagePt.pageY >= bbox.y - 12 &&
      pagePt.pageY <= bbox.y + bbox.h + 12
    ) {
      return true;
    }
  }
  return false;
}

function isTouchingSelectedTable(
  ih: TouchAdapterInputHandlerLike,
  contentX: number,
  contentY: number,
  clientX: number,
  clientY: number,
): boolean {
  if (!ih.cursor?.isInTableObjectSelection?.()) return false;
  if (ih.tableObjectRenderer?.getHandleAtPoint?.(contentX, contentY)) return true;
  const ref = ih.cursor.getSelectedTableRef?.();
  const pagePt = ih.pagePointFromClientPoint?.(clientX, clientY);
  if (!ref || !pagePt || !ih.wasm?.getTableBBoxAtPage) return false;
  try {
    const bbox = ih.wasm.getTableBBoxAtPage(ref.sec, ref.ppi, ref.ci, pagePt.pageIdx);
    return (
      pagePt.pageX >= bbox.x - 10 &&
      pagePt.pageX <= bbox.x + bbox.width + 10 &&
      pagePt.pageY >= bbox.y - 10 &&
      pagePt.pageY <= bbox.y + bbox.height + 10
    );
  } catch {
    return false;
  }
}
