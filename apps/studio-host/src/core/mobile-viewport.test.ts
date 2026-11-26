import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeFitWidthZoom, installMobileViewportSupport } from './mobile-viewport';

class FakeElement {
  clientWidth = 412;
  clientHeight = 820;
  classList = {
    classes: new Set<string>(),
    add: (c: string) => this.classList.classes.add(c),
    remove: (c: string) => this.classList.classes.delete(c),
    toggle: (c: string) => {
      if (this.classList.classes.has(c)) {
        this.classList.classes.delete(c);
        return false;
      }
      this.classList.classes.add(c);
      return true;
    },
    contains: (c: string) => this.classList.classes.has(c),
  };
  parentElement: FakeElement | null = null;
  children: FakeElement[] = [];
  private listeners = new Map<string, Set<(event: unknown) => void>>();

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, event: Record<string, unknown>): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
  }

  querySelectorAll(): FakeElement[] {
    return [];
  }
}

describe('mobile-viewport support', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('computes fit-width zoom for phone and Galaxy Tab viewports', () => {
    const phoneZoom = computeFitWidthZoom(412, 794);
    expect(phoneZoom).toBeCloseTo((412 - 24) / 794, 4);

    const tabPortraitZoom = computeFitWidthZoom(800, 794);
    expect(tabPortraitZoom).toBeCloseTo((800 - 24) / 794, 4);
  });

  it('coalesces 120Hz two-finger pinch touchmove events per animation frame and flushes on touchend', () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', vi.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    }));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const container = new FakeElement();
    let currentZoom = 1.0;
    const setZoom = vi.fn((zoom: number) => {
      currentZoom = zoom;
    });

    const cleanup = installMobileViewportSupport({
      container: container as unknown as HTMLElement,
      menuBar: null,
      getPageCount: () => 2,
      getFirstPageWidth: () => 794,
      getZoom: () => currentZoom,
      setZoom,
    });

    container.dispatch('touchstart', {
      touches: [
        { clientX: 100, clientY: 200 },
        { clientX: 200, clientY: 200 },
      ],
    });

    const preventDefault = vi.fn();
    container.dispatch('touchmove', {
      touches: [
        { clientX: 80, clientY: 200 },
        { clientX: 220, clientY: 200 },
      ],
      preventDefault,
    });
    container.dispatch('touchmove', {
      touches: [
        { clientX: 50, clientY: 200 },
        { clientX: 250, clientY: 200 },
      ],
      preventDefault,
    });

    expect(preventDefault).toHaveBeenCalledTimes(2);
    expect(setZoom).not.toHaveBeenCalled();

    rafQueue.shift()?.(16);
    expect(setZoom).toHaveBeenCalledTimes(1);
    expect(currentZoom).toBeCloseTo(2.0, 3);

    // Final touchmove right before touchend flushes immediately on finger lift
    container.dispatch('touchmove', {
      touches: [
        { clientX: 25, clientY: 200 },
        { clientX: 275, clientY: 200 },
      ],
      preventDefault,
    });
    container.dispatch('touchend', { touches: [] });
    expect(setZoom).toHaveBeenCalledTimes(2);
    expect(currentZoom).toBeCloseTo(2.5, 3);
    cleanup();
  });

  it('auto-fits width on split-screen/multi-window width change without resetting on height-only IME resize, and scrolls caret on IME open', () => {
    const winListeners = new Map<string, (event: unknown) => void>();
    vi.stubGlobal('window', {
      innerWidth: 412,
      addEventListener: vi.fn((type: string, cb: (event: unknown) => void) => winListeners.set(type, cb)),
      removeEventListener: vi.fn(),
    });

    const container = new FakeElement();
    const setZoom = vi.fn();
    const onVirtualKeyboardShown = vi.fn();

    const cleanup = installMobileViewportSupport({
      container: container as unknown as HTMLElement,
      menuBar: null,
      getPageCount: () => 1,
      getFirstPageWidth: () => 794,
      getZoom: () => 1,
      setZoom,
      onVirtualKeyboardShown,
    });

    // Height-only change (virtual keyboard opening) does not alter zoom
    container.clientHeight = 480;
    winListeners.get('resize')?.({});
    expect(setZoom).not.toHaveBeenCalled();

    // IME open event triggers caret scroll-into-view
    winListeners.get('hop-ime-visibility')?.({ detail: { open: true } });
    expect(onVirtualKeyboardShown).toHaveBeenCalledOnce();

    // Split-screen / rotation width change (>= 24px) triggers auto-fit
    (globalThis.window as { innerWidth: number }).innerWidth = 800;
    container.clientWidth = 800;
    winListeners.get('resize')?.({});
    expect(setZoom).toHaveBeenCalledTimes(1);
    expect(setZoom.mock.calls[0]?.[0]).toBeCloseTo((800 - 24) / 794, 4);
    cleanup();
  });

  it('toggles touch submenus (.md-sub) on tap and closes sibling submenus', () => {
    const container = new FakeElement();
    const menuBar = new FakeElement();
    const dropdown = new FakeElement();
    const subA = new FakeElement();
    const subB = new FakeElement();
    subA.classList.add('md-sub');
    subB.classList.add('md-sub');
    subA.parentElement = dropdown;
    subB.parentElement = dropdown;
    dropdown.children = [subA, subB];

    const cleanup = installMobileViewportSupport({
      container: container as unknown as HTMLElement,
      menuBar: menuBar as unknown as HTMLElement,
      getPageCount: () => 1,
      getFirstPageWidth: () => 794,
      getZoom: () => 1,
      setZoom: vi.fn(),
    });

    const targetA = {
      closest: (selector: string) => (selector === '.md-sub' ? subA : null),
    };
    menuBar.dispatch('click', {
      target: targetA,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(subA.classList.contains('open')).toBe(true);

    const targetB = {
      closest: (selector: string) => (selector === '.md-sub' ? subB : null),
    };
    menuBar.dispatch('click', {
      target: targetB,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(subA.classList.contains('open')).toBe(false);
    expect(subB.classList.contains('open')).toBe(true);
    cleanup();
  });
});
