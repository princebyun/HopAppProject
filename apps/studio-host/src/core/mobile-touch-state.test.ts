import { describe, expect, it } from 'vitest';
import {
  beginTouchGesture,
  classifyPendingMove,
  createTouchGestureState,
  isSelectionCollapsed,
  recordTapAndCheckDoubleTap,
  shouldSuppressTouchContextMenu,
  updateTouchPoint,
} from './mobile-touch-state';

describe('mobile-touch-state', () => {
  const target = {} as EventTarget;

  it('classifies small moves as none, vertical moves as scroll, and horizontal swipes as drag', () => {
    const state = createTouchGestureState(target);
    beginTouchGesture(state, 100, 100, target, 1000);

    updateTouchPoint(state, 108, 106, 1010);
    expect(classifyPendingMove(state, false)).toBe('none');

    updateTouchPoint(state, 108, 130, 1020);
    expect(classifyPendingMove(state, false)).toBe('scroll');

    updateTouchPoint(state, 140, 105, 1030);
    expect(classifyPendingMove(state, false)).toBe('horizontal-drag');
    expect(classifyPendingMove(state, true)).toBe('scroll');
  });

  it('detects double taps within delay and distance and resets tap memory', () => {
    const state = createTouchGestureState(target);
    beginTouchGesture(state, 50, 50, target, 1000);
    expect(recordTapAndCheckDoubleTap(state, 1000)).toBe(false);

    beginTouchGesture(state, 58, 54, target, 1200);
    expect(recordTapAndCheckDoubleTap(state, 1200)).toBe(true);

    // Third tap should not chain as another double tap.
    beginTouchGesture(state, 58, 54, target, 1300);
    expect(recordTapAndCheckDoubleTap(state, 1300)).toBe(false);
  });

  it('suppresses contextmenu during active gestures or shortly after touch interaction', () => {
    const state = createTouchGestureState(target);
    beginTouchGesture(state, 10, 10, target, 2000);
    state.mode = 'dragging';
    expect(shouldSuppressTouchContextMenu(state, 3000)).toBe(true);

    state.mode = 'idle';
    expect(shouldSuppressTouchContextMenu(state, 2400)).toBe(true);
    expect(shouldSuppressTouchContextMenu(state, 2700)).toBe(false);
  });

  it('reports collapsed vs expanded selections accurately', () => {
    expect(isSelectionCollapsed(null)).toBe(true);
    expect(
      isSelectionCollapsed({
        cursor: {
          getSelectionOrdered: () => ({
            start: { sectionIndex: 0, paragraphIndex: 1, charOffset: 3 },
            end: { sectionIndex: 0, paragraphIndex: 1, charOffset: 3 },
          }),
        },
      }),
    ).toBe(true);
    expect(
      isSelectionCollapsed({
        cursor: {
          getSelectionOrdered: () => ({
            start: { sectionIndex: 0, paragraphIndex: 1, charOffset: 3 },
            end: { sectionIndex: 0, paragraphIndex: 1, charOffset: 5 },
          }),
        },
      }),
    ).toBe(false);
  });
});
