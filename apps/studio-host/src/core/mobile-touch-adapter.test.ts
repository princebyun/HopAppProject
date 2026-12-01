import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  enhanceRendererTouchTargets,
  installMobileTouchAdapter,
  shouldStartImmediateTouchDrag,
  type TouchAdapterInputHandlerLike,
} from './mobile-touch-adapter';
import { createContainerScrollLock } from './mobile-ui-touch';

describe('mobile-touch-adapter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('expands object handle hit radius to 24px and border tolerance to 10px', () => {
    const objectRenderer = {
      handles: [
        { dir: 'se', cx: 100, cy: 200 },
        { dir: 'rotate', cx: 50, cy: 20 },
      ],
      getHandleAtPoint: vi.fn((_x: number, _y: number): string | null => null),
    };
    const resizeRenderer = {
      hitTestBorder: vi.fn((_x: number, _y: number, _b: unknown[], tol?: number) => tol),
    };

    enhanceRendererTouchTargets(objectRenderer, resizeRenderer);

    expect(objectRenderer.getHandleAtPoint(116, 212)).toBe('se');
    expect(objectRenderer.getHandleAtPoint(68, 35)).toBe('rotate');
    expect(objectRenderer.getHandleAtPoint(200, 300)).toBeNull();
    expect(resizeRenderer.hitTestBorder(10, 20, [], 4)).toBe(10);
    // Short table rows clamp border tolerance so cell interiors stay clickable/tappable.
    expect(resizeRenderer.hitTestBorder(10, 20, [{ pageIndex: 0, x: 0, y: 0, w: 100, h: 20 }], 4)).toBe(5);
    expect(resizeRenderer.hitTestBorder(10, 20, [{ pageIndex: 0, x: 0, y: 0, w: 100, h: 14 }], 4)).toBe(4);
    expect(resizeRenderer.hitTestBorder(10, 20, [{ pageIndex: 0, x: 0, y: 0, w: 100, h: 60 }], 4)).toBe(10);
  });

  it('keeps exact upstream hit targets when mouse pointer is active on touch-capable devices', () => {
    let pointerType: 'touch' | 'mouse' = 'mouse';
    const objectRenderer = {
      handles: [{ dir: 'se', cx: 100, cy: 200 }],
      getHandleAtPoint: vi.fn((_x: number, _y: number): string | null => null),
    };
    const resizeRenderer = {
      hitTestBorder: vi.fn((_x: number, _y: number, _b: unknown[], tol?: number) => tol),
    };

    enhanceRendererTouchTargets(objectRenderer, resizeRenderer, {
      shouldExpand: () => pointerType !== 'mouse',
    });

    expect(objectRenderer.getHandleAtPoint(116, 212)).toBeNull();
    expect(resizeRenderer.hitTestBorder(10, 20, [{ h: 60 }], 4)).toBe(4);

    pointerType = 'touch';
    expect(objectRenderer.getHandleAtPoint(116, 212)).toBe('se');
    expect(resizeRenderer.hitTestBorder(10, 20, [{ h: 60 }], 4)).toBe(10);
  });

  it('starts immediate touch drag in image placement mode, drag-select mode, or on selected object handles', () => {
    const scrollContent = {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 800 }),
    };
    const container = {
      querySelector: vi.fn(() => scrollContent),
    } as unknown as HTMLElement;

    const baseHandler: TouchAdapterInputHandlerLike = {
      wasm: { pageCount: 1 },
      imagePlacementMode: false,
      cursor: {
        isInCellSelectionMode: () => false,
        isInPictureObjectSelection: () => false,
        isInTableObjectSelection: () => false,
      },
    };

    expect(shouldStartImmediateTouchDrag(baseHandler, container, 50, 50, false)).toBe(false);
    expect(shouldStartImmediateTouchDrag(baseHandler, container, 50, 50, true)).toBe(true);
    expect(
      shouldStartImmediateTouchDrag(
        { ...baseHandler, imagePlacementMode: true },
        container,
        50,
        50,
        false,
      ),
    ).toBe(true);

    const selectedPicHandler: TouchAdapterInputHandlerLike = {
      ...baseHandler,
      cursor: {
        isInPictureObjectSelection: () => true,
        getSelectedPictureRefs: () => [{ sec: 0, ppi: 0, ci: 0 }],
      },
      pictureObjectRenderer: {
        getHandleAtPoint: (x, y) => (x === 100 && y === 100 ? 'se' : null),
      },
    };
    expect(shouldStartImmediateTouchDrag(selectedPicHandler, container, 100, 100, false)).toBe(true);
  });

  it('immediately enters selection mode at 220ms hold and keeps selecting characters past 600ms without contextmenu interruption', () => {
    const listeners = new Map<string, (e: any) => void>();
    const dispatchedOnContainer: string[] = [];
    const dispatchedOnDoc: string[] = [];

    const scrollContent = {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 800 }),
      querySelector: vi.fn(() => null),
      append: vi.fn(),
    };
    const container = {
      style: { overflow: '' },
      scrollWidth: 400,
      clientWidth: 400,
      querySelector: vi.fn(() => scrollContent),
      addEventListener: vi.fn((type: string, cb: (e: any) => void) => listeners.set(type, cb)),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn((e: Event) => {
        dispatchedOnContainer.push(e.type);
        return true;
      }),
    } as unknown as HTMLElement;

    vi.stubGlobal('MouseEvent', class {
      type: string;
      clientX: number;
      clientY: number;
      constructor(type: string, init: any = {}) {
        this.type = type;
        this.clientX = init.clientX ?? 0;
        this.clientY = init.clientY ?? 0;
      }
    });
    vi.stubGlobal('document', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn((e: Event) => {
        dispatchedOnDoc.push(e.type);
        return true;
      }),
    });

    const moveHorizontal = vi.fn();
    const updateTextSelectionDragPointer = vi.fn();
    const updateTextSelectionDragFromPointer = vi.fn();
    const ih: TouchAdapterInputHandlerLike = {
      isDragging: true,
      wasm: { pageCount: 1 },
      cursor: {
        getPosition: () => ({ sectionIndex: 0, paragraphIndex: 0, charOffset: 2 }),
        setAnchor: vi.fn(),
        moveHorizontal,
      },
      updateTextSelectionDragPointer,
      updateTextSelectionDragFromPointer,
      updateSelection: vi.fn(),
    };

    installMobileTouchAdapter({
      container,
      getInputHandler: () => ih,
      isDragSelectModeEnabled: () => false,
    });

    listeners.get('touchstart')?.({
      touches: [{ clientX: 50, clientY: 60 }],
      target: container,
    });

    // At 230ms (>= 220ms), hold immediately locks selection mode and selects initial char
    vi.advanceTimersByTime(230);
    expect(dispatchedOnContainer).toContain('mousedown');
    expect(moveHorizontal).toHaveBeenCalledWith(1);
    expect(container.style.overflow).toBe('hidden');

    // Even if the user continues holding past 600ms (where native Android contextmenu fires),
    // native contextmenu is suppressed and subsequent touchmove selects multiple characters!
    vi.advanceTimersByTime(400);
    const nativeCtxPrevent = vi.fn();
    const nativeCtxStop = vi.fn();
    listeners.get('contextmenu')?.({
      preventDefault: nativeCtxPrevent,
      stopImmediatePropagation: nativeCtxStop,
    });
    expect(nativeCtxPrevent).toHaveBeenCalledOnce();
    expect(nativeCtxStop).toHaveBeenCalledOnce();

    const movePrevent = vi.fn();
    listeners.get('touchmove')?.({
      touches: [{ clientX: 140, clientY: 65 }],
      cancelable: true,
      preventDefault: movePrevent,
    });

    expect(movePrevent).toHaveBeenCalled();
    expect(updateTextSelectionDragPointer).toHaveBeenCalledWith({ clientX: 140, clientY: 65 });
    expect(updateTextSelectionDragFromPointer).toHaveBeenCalledOnce();

    listeners.get('touchend')?.({
      touches: [],
      changedTouches: [{ clientX: 140, clientY: 65 }],
      cancelable: true,
      preventDefault: vi.fn(),
    });
    expect(dispatchedOnDoc).toContain('mouseup');
    expect(container.style.overflow).toBe('');
  });

  it('coalesces high-rate 120Hz touchmove selection updates to once per frame and flushes pending coordinate on touchend', () => {
    const listeners = new Map<string, (e: any) => void>();
    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', vi.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    }));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('MouseEvent', class {
      type: string;
      clientX: number;
      clientY: number;
      constructor(type: string, init: any = {}) {
        this.type = type;
        this.clientX = init.clientX ?? 0;
        this.clientY = init.clientY ?? 0;
      }
    });
    vi.stubGlobal('document', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => true),
    });

    const container = {
      style: { overflow: '' },
      scrollWidth: 400,
      clientWidth: 400,
      querySelector: vi.fn(() => null),
      addEventListener: vi.fn((type: string, cb: (e: any) => void) => listeners.set(type, cb)),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => true),
    } as unknown as HTMLElement;

    const updateTextSelectionDragPointer = vi.fn();
    const updateTextSelectionDragFromPointer = vi.fn();
    const ih: TouchAdapterInputHandlerLike = {
      isDragging: true,
      wasm: { pageCount: 1 },
      cursor: {},
      updateTextSelectionDragPointer,
      updateTextSelectionDragFromPointer,
      updateSelection: vi.fn(),
    };

    installMobileTouchAdapter({
      container,
      getInputHandler: () => ih,
      isDragSelectModeEnabled: () => true,
    });

    listeners.get('touchstart')?.({
      touches: [{ clientX: 20, clientY: 40 }],
      target: container,
    });

    for (const x of [40, 70, 110]) {
      listeners.get('touchmove')?.({
        touches: [{ clientX: x, clientY: 42 }],
        cancelable: true,
        preventDefault: vi.fn(),
      });
    }
    expect(updateTextSelectionDragFromPointer).not.toHaveBeenCalled();

    rafQueue.shift()?.(8);
    expect(updateTextSelectionDragPointer).toHaveBeenCalledTimes(1);
    expect(updateTextSelectionDragPointer).toHaveBeenLastCalledWith({ clientX: 110, clientY: 42 });
    expect(updateTextSelectionDragFromPointer).toHaveBeenCalledTimes(1);

    // Unflushed move right before finger lift is flushed synchronously on touchend
    listeners.get('touchmove')?.({
      touches: [{ clientX: 155, clientY: 44 }],
      cancelable: true,
      preventDefault: vi.fn(),
    });
    listeners.get('touchend')?.({
      touches: [],
      changedTouches: [{ clientX: 155, clientY: 44 }],
      cancelable: true,
      preventDefault: vi.fn(),
    });
    expect(updateTextSelectionDragPointer).toHaveBeenLastCalledWith({ clientX: 155, clientY: 44 });
    expect(updateTextSelectionDragFromPointer).toHaveBeenCalledTimes(2);
  });

  it('keeps container overflow restorable across overlapping scroll locks and clears handles on document events', () => {
    const container = {
      style: { overflow: 'auto' },
      scrollWidth: 400,
      clientWidth: 400,
      querySelector: vi.fn(() => null),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => true),
    } as unknown as HTMLElement;

    const lockA = createContainerScrollLock(container);
    const lockB = createContainerScrollLock(container);
    lockA.lock();
    lockB.lock();
    expect(container.style.overflow).toBe('hidden');
    lockA.unlock();
    expect(container.style.overflow).toBe('hidden');
    lockB.unlock();
    expect(container.style.overflow).toBe('auto');

    const busListeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const eventBus = {
      on: vi.fn((name: string, fn: (...args: unknown[]) => void) => {
        const set = busListeners.get(name) ?? new Set();
        set.add(fn);
        busListeners.set(name, set);
      }),
      off: vi.fn((name: string, fn: (...args: unknown[]) => void) => {
        busListeners.get(name)?.delete(fn);
      }),
    };
    const fakeEl = () => ({
      className: '',
      hidden: false,
      style: {},
      parentElement: null,
      appendChild: vi.fn(),
      addEventListener: vi.fn(),
      remove: vi.fn(),
    });
    const createdHandles: Array<{ hidden: boolean; remove: ReturnType<typeof vi.fn> }> = [];
    vi.stubGlobal('document', {
      createElement: vi.fn(() => {
        const el = fakeEl();
        if (createdHandles.length < 2) createdHandles.push(el);
        return el;
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => true),
    });

    const dispose = installMobileTouchAdapter({
      container,
      getInputHandler: () => null,
      eventBus,
    });
    expect(busListeners.get('document-swapped')?.size).toBe(1);
    expect(busListeners.get('document-changed')?.size).toBe(1);
    expect(busListeners.get('document-mutated')?.size).toBe(1);

    createdHandles[0]!.hidden = false;
    busListeners.get('document-swapped')?.forEach((fn) => fn());
    expect(createdHandles[0]!.hidden).toBe(true);

    dispose();
    expect(busListeners.get('document-swapped')?.size).toBe(0);
  });
});
