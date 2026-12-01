export interface ContainerScrollLock {
  lock(): void;
  unlock(): void;
}

const activeScrollLocks = new WeakMap<HTMLElement, { count: number; savedOverflow: string }>();

/**
 * Reference-counted, idempotent overflow scroll lock shared across touch drag
 * and selection-handle interactions so overlapping locks never leave overflow stuck.
 */
export function createContainerScrollLock(container: HTMLElement): ContainerScrollLock {
  let locked = false;

  const lock = (): void => {
    if (locked || !container.style) return;
    locked = true;
    const existing = activeScrollLocks.get(container);
    if (existing) {
      existing.count += 1;
      return;
    }
    activeScrollLocks.set(container, { count: 1, savedOverflow: container.style.overflow });
    container.style.overflow = 'hidden';
  };

  const unlock = (): void => {
    if (!locked) return;
    locked = false;
    const existing = activeScrollLocks.get(container);
    if (!existing) return;
    existing.count -= 1;
    if (existing.count <= 0) {
      activeScrollLocks.delete(container);
      if (container.style) container.style.overflow = existing.savedOverflow;
    }
  };

  return { lock, unlock };
}

export interface FrameCoalescer {
  schedule(clientX: number, clientY: number): void;
  flush(): void;
  cancel(): void;
}

/**
 * Coalesces high-frequency 120Hz mobile touchmove streams into at most one
 * layout/WASM update per animation frame while supporting immediate flush on touchend.
 */
export function createFrameCoalescer(
  run: (clientX: number, clientY: number) => void,
): FrameCoalescer {
  let rafId: number | null = null;
  let pendingX = 0;
  let pendingY = 0;
  let hasPending = false;

  const flush = (): void => {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
    }
    rafId = null;
    if (!hasPending) return;
    hasPending = false;
    run(pendingX, pendingY);
  };

  const schedule = (clientX: number, clientY: number): void => {
    pendingX = clientX;
    pendingY = clientY;
    hasPending = true;
    if (typeof requestAnimationFrame !== 'function') {
      flush();
      return;
    }
    if (rafId !== null) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      if (!hasPending) return;
      hasPending = false;
      run(pendingX, pendingY);
    });
  };

  const cancel = (): void => {
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
    }
    rafId = null;
    hasPending = false;
  };

  return { schedule, flush, cancel };
}

export function dispatchSyntheticMouse(
  target: EventTarget,
  type: 'mousedown' | 'mousemove' | 'mouseup' | 'click' | 'dblclick' | 'contextmenu',
  clientX: number,
  clientY: number,
  button = 0,
): void {
  const buttons =
    type === 'mouseup' || type === 'click' || type === 'dblclick' ? 0 : button === 2 ? 2 : 1;
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
    button,
    buttons,
    view: typeof window !== 'undefined' ? window : null,
  });
  target.dispatchEvent(event);
}

/**
 * Bridges touch drag/tap for TableCreateDialog's 10x8 picker grid and clamps
 * body-mounted floating popups (.shape-picker, .context-menu) within mobile viewports.
 */
export function installMobileUiTouchHelpers(): () => void {
  let activeGridEl: HTMLElement | null = null;

  const onDocTouchStart = (event: TouchEvent): void => {
    if (event.touches.length !== 1) return;
    const target = event.target as HTMLElement | null;
    const cell = target?.closest?.<HTMLElement>('[data-row][data-col]');
    if (!cell?.parentElement) return;
    activeGridEl = cell.parentElement;
    const touch = event.touches[0]!;
    dispatchSyntheticMouse(activeGridEl, 'mousemove', touch.clientX, touch.clientY, 0);
  };

  const onDocTouchMove = (event: TouchEvent): void => {
    if (!activeGridEl || event.touches.length !== 1) return;
    if (event.cancelable) event.preventDefault();
    const touch = event.touches[0]!;
    dispatchSyntheticMouse(activeGridEl, 'mousemove', touch.clientX, touch.clientY, 0);
  };

  const onDocTouchEnd = (event: TouchEvent): void => {
    if (!activeGridEl) return;
    const grid = activeGridEl;
    activeGridEl = null;
    if (event.cancelable) event.preventDefault();
    const touch = event.changedTouches[0];
    if (touch) {
      dispatchSyntheticMouse(grid, 'mousemove', touch.clientX, touch.clientY, 0);
      dispatchSyntheticMouse(grid, 'click', touch.clientX, touch.clientY, 0);
    }
  };

  document.addEventListener('touchstart', onDocTouchStart, { passive: true });
  document.addEventListener('touchmove', onDocTouchMove, { passive: false });
  document.addEventListener('touchend', onDocTouchEnd, { passive: false });

  const popupObserver =
    typeof MutationObserver !== 'undefined' && typeof document.body !== 'undefined' && document.body
      ? new MutationObserver((records) => {
          for (const record of records) {
            record.addedNodes.forEach((node) => {
              if (
                node instanceof HTMLElement &&
                (node.classList.contains('shape-picker') || node.classList.contains('context-menu'))
              ) {
                clampFloatingPopupToViewport(node);
              }
            });
          }
        })
      : null;
  popupObserver?.observe(document.body, { childList: true });

  return () => {
    popupObserver?.disconnect();
    document.removeEventListener('touchstart', onDocTouchStart);
    document.removeEventListener('touchmove', onDocTouchMove);
    document.removeEventListener('touchend', onDocTouchEnd);
  };
}

function clampFloatingPopupToViewport(panel: HTMLElement): void {
  if (typeof window === 'undefined') return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (vw <= 0 || vh <= 0) return;
  const rect = panel.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const left = Math.max(8, Math.min(rect.left, vw - rect.width - 8));
  const top = Math.max(8, Math.min(rect.top, vh - rect.height - 8));
  panel.style.left = `${left}px`;
  panel.style.top = `${top}px`;
}
