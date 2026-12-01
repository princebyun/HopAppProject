import type { TouchAdapterInputHandlerLike } from './mobile-touch-hit';

export type TouchMode = 'idle' | 'pending' | 'dragging' | 'scrolling';

export interface TouchGestureState {
  mode: TouchMode;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  touchTarget: EventTarget;
  holdActivatedSelection: boolean;
  draggedAfterHold: boolean;
  lastTapTime: number;
  lastTapX: number;
  lastTapY: number;
  lastTouchInteractionAt: number;
}

export const SCROLL_SLOP_PX = 14;
export const HOLD_SELECT_DELAY_MS = 220;
export const DOUBLE_TAP_DELAY_MS = 320;
export const DOUBLE_TAP_DISTANCE_PX = 24;
export const HOLD_DRAG_THRESHOLD_PX = 6;
export const CONTEXT_MENU_SUPPRESS_MS = 600;

export function createTouchGestureState(defaultTarget: EventTarget): TouchGestureState {
  return {
    mode: 'idle',
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    touchTarget: defaultTarget,
    holdActivatedSelection: false,
    draggedAfterHold: false,
    lastTapTime: 0,
    lastTapX: 0,
    lastTapY: 0,
    lastTouchInteractionAt: 0,
  };
}

export function beginTouchGesture(
  state: TouchGestureState,
  clientX: number,
  clientY: number,
  target: EventTarget,
  now: number,
): void {
  state.startX = clientX;
  state.startY = clientY;
  state.lastX = clientX;
  state.lastY = clientY;
  state.touchTarget = target;
  state.holdActivatedSelection = false;
  state.draggedAfterHold = false;
  state.lastTouchInteractionAt = now;
}

export function updateTouchPoint(
  state: TouchGestureState,
  clientX: number,
  clientY: number,
  now: number,
): void {
  state.lastX = clientX;
  state.lastY = clientY;
  state.lastTouchInteractionAt = now;
}

export function classifyPendingMove(
  state: TouchGestureState,
  canHorizontalScroll: boolean,
): 'none' | 'horizontal-drag' | 'scroll' {
  const dx = state.lastX - state.startX;
  const dy = state.lastY - state.startY;
  if (Math.hypot(dx, dy) <= SCROLL_SLOP_PX) return 'none';
  if (!canHorizontalScroll && Math.abs(dx) > Math.abs(dy) * 1.35) {
    return 'horizontal-drag';
  }
  return 'scroll';
}

export function shouldSuppressTouchContextMenu(state: TouchGestureState, now: number): boolean {
  return state.mode !== 'idle' || now - state.lastTouchInteractionAt < CONTEXT_MENU_SUPPRESS_MS;
}

export function recordTapAndCheckDoubleTap(state: TouchGestureState, now: number): boolean {
  const isDouble =
    now - state.lastTapTime <= DOUBLE_TAP_DELAY_MS
    && Math.hypot(state.lastX - state.lastTapX, state.lastY - state.lastTapY) <= DOUBLE_TAP_DISTANCE_PX;
  if (isDouble) {
    state.lastTapTime = 0;
    return true;
  }
  state.lastTapTime = now;
  state.lastTapX = state.lastX;
  state.lastTapY = state.lastY;
  return false;
}

export function isSelectionCollapsed(ih: TouchAdapterInputHandlerLike | null): boolean {
  const ordered = ih?.cursor?.getSelectionOrdered?.();
  if (!ordered) return true;
  return (
    ordered.start.sectionIndex === ordered.end.sectionIndex
    && ordered.start.paragraphIndex === ordered.end.paragraphIndex
    && ordered.start.charOffset === ordered.end.charOffset
  );
}
