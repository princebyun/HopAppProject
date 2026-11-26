export interface ZoomAnchor {
  x: number;
  y: number;
}

const CENTER_ZOOM_ANCHOR: ZoomAnchor = { x: 0.5, y: 0.5 };

function normalizeZoomAnchor(anchor: ZoomAnchor): ZoomAnchor {
  const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5);
  return {
    x: clamp01(anchor.x),
    y: clamp01(anchor.y),
  };
}

export interface MobileViewportControllerTarget {
  container: HTMLElement;
  menuBar: HTMLElement | null;
  getPageCount(): number;
  getFirstPageWidth(): number | null;
  getZoom(): number;
  setZoom(zoom: number, anchor?: ZoomAnchor): void;
  onVirtualKeyboardShown?(): void;
}

const MIN_PINCH_DISTANCE_PX = 12;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4.0;
const AUTO_FIT_MAX_VIEWPORT_WIDTH = 1024;
const PAGE_HORIZONTAL_PADDING_PX = 24;

export function computeFitWidthZoom(containerWidth: number, pageWidth: number): number | null {
  const available = containerWidth - PAGE_HORIZONTAL_PADDING_PX;
  if (available <= 0 || pageWidth <= 0) return null;
  return clampZoom(available / pageWidth);
}

function clampZoom(zoom: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
}

function touchDistance(
  a: { clientX: number; clientY: number },
  b: { clientX: number; clientY: number },
): number {
  return Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
}

function touchMidpointAnchor(
  a: { clientX: number; clientY: number },
  b: { clientX: number; clientY: number },
  rect: { left: number; top: number; width: number; height: number },
): ZoomAnchor {
  if (rect.width <= 0 || rect.height <= 0) return CENTER_ZOOM_ANCHOR;
  const midX = (a.clientX + b.clientX) / 2;
  const midY = (a.clientY + b.clientY) / 2;
  return normalizeZoomAnchor({
    x: (midX - rect.left) / rect.width,
    y: (midY - rect.top) / rect.height,
  });
}

export function installMobileViewportSupport(target: MobileViewportControllerTarget): () => void {
  const { container, menuBar } = target;
  let pinchStartDistance = 0;
  let pinchStartZoom = 1.0;
  let userPinchedZoom = false;
  let lastAutoFitWidth = container.clientWidth;

  let pinchRafId: number | null = null;
  let pendingPinchZoom: number | null = null;
  let pendingPinchAnchor: ZoomAnchor | undefined;

  const flushPendingPinch = (): void => {
    if (pinchRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(pinchRafId);
    }
    pinchRafId = null;
    if (pendingPinchZoom === null) return;
    const zoom = pendingPinchZoom;
    const anchor = pendingPinchAnchor;
    pendingPinchZoom = null;
    pendingPinchAnchor = undefined;
    target.setZoom(zoom, anchor);
  };

  const schedulePinchZoom = (zoom: number, anchor: ZoomAnchor): void => {
    pendingPinchZoom = zoom;
    pendingPinchAnchor = anchor;
    if (typeof requestAnimationFrame !== 'function') {
      flushPendingPinch();
      return;
    }
    if (pinchRafId !== null) return;
    pinchRafId = requestAnimationFrame(() => {
      pinchRafId = null;
      flushPendingPinch();
    });
  };

  const onTouchStart = (event: TouchEvent): void => {
    if (event.touches.length !== 2 || target.getPageCount() <= 0) return;
    const first = event.touches[0]!;
    const second = event.touches[1]!;
    const distance = touchDistance(first, second);
    if (distance < MIN_PINCH_DISTANCE_PX) return;
    pinchStartDistance = distance;
    pinchStartZoom = target.getZoom();
  };

  const onTouchMove = (event: TouchEvent): void => {
    if (event.touches.length !== 2 || pinchStartDistance < MIN_PINCH_DISTANCE_PX) return;
    if (target.getPageCount() <= 0) return;
    const first = event.touches[0]!;
    const second = event.touches[1]!;
    const distance = touchDistance(first, second);
    if (distance < MIN_PINCH_DISTANCE_PX) return;

    event.preventDefault();
    userPinchedZoom = true;
    const nextZoom = clampZoom(pinchStartZoom * (distance / pinchStartDistance));
    const anchor = touchMidpointAnchor(first, second, container.getBoundingClientRect());
    schedulePinchZoom(nextZoom, anchor);
  };

  const onTouchEnd = (event: TouchEvent): void => {
    if (event.touches.length < 2) {
      flushPendingPinch();
      pinchStartDistance = 0;
    }
  };

  const onMenuClick = (event: Event): void => {
    const el = event.target as HTMLElement | null;
    if (!el || !menuBar) return;

    const cmdItem = el.closest('.md-item[data-cmd]') as HTMLElement | null;
    if (cmdItem && !cmdItem.classList.contains('disabled')) {
      menuBar.querySelectorAll('.md-sub.open').forEach((sub) => sub.classList.remove('open'));
      return;
    }

    const sub = el.closest('.md-sub') as HTMLElement | null;
    if (!sub || sub.classList.contains('disabled')) return;

    const parentSubOfTarget = (el.closest('.md-sub-panel')?.parentElement ?? null) as HTMLElement | null;
    if (parentSubOfTarget === sub) return;

    event.preventDefault();
    event.stopPropagation();

    const parentContainer = sub.parentElement;
    if (parentContainer) {
      Array.from(parentContainer.children).forEach((sibling) => {
        if (sibling !== sub && sibling.classList.contains('md-sub')) {
          sibling.classList.remove('open');
          sibling.querySelectorAll('.md-sub.open').forEach((nested) => nested.classList.remove('open'));
        }
      });
    }
    sub.classList.toggle('open');
  };

  const applyAutoFitIfEligible = (force = false): void => {
    if (target.getPageCount() <= 0) return;
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : container.clientWidth;
    if (viewportWidth > AUTO_FIT_MAX_VIEWPORT_WIDTH) return;
    if (!force && userPinchedZoom) return;

    const currentWidth = container.clientWidth;
    if (!force && Math.abs(currentWidth - lastAutoFitWidth) < 24) return;
    lastAutoFitWidth = currentWidth;

    const pageWidth = target.getFirstPageWidth();
    if (!pageWidth) return;
    const fitZoom = computeFitWidthZoom(currentWidth, pageWidth);
    if (fitZoom !== null) {
      target.setZoom(fitZoom, CENTER_ZOOM_ANCHOR);
    }
  };

  const onOrientationChange = (): void => {
    userPinchedZoom = false;
    applyAutoFitIfEligible(true);
  };

  const onContainerWidthMaybeChanged = (): void => {
    applyAutoFitIfEligible(false);
  };

  const onImeVisibility = (event: Event): void => {
    const open = Boolean((event as CustomEvent<{ open?: boolean }>).detail?.open);
    if (!open || target.getPageCount() <= 0) return;
    const notify = () => target.onVirtualKeyboardShown?.();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(notify);
    } else {
      notify();
    }
  };

  container.addEventListener('touchstart', onTouchStart, { passive: true });
  container.addEventListener('touchmove', onTouchMove, { passive: false });
  container.addEventListener('touchend', onTouchEnd, { passive: true });
  container.addEventListener('touchcancel', onTouchEnd, { passive: true });
  menuBar?.addEventListener('click', onMenuClick);

  const resizeObserver =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          onContainerWidthMaybeChanged();
        })
      : null;
  try {
    resizeObserver?.observe(container);
  } catch {
    // Non-DOM test doubles may not be valid ResizeObserver targets.
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('orientationchange', onOrientationChange);
    window.addEventListener('resize', onContainerWidthMaybeChanged);
    window.addEventListener('hop-ime-visibility', onImeVisibility);
  }

  return () => {
    if (pinchRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(pinchRafId);
      pinchRafId = null;
    }
    pendingPinchZoom = null;
    resizeObserver?.disconnect();
    container.removeEventListener('touchstart', onTouchStart);
    container.removeEventListener('touchmove', onTouchMove);
    container.removeEventListener('touchend', onTouchEnd);
    container.removeEventListener('touchcancel', onTouchEnd);
    menuBar?.removeEventListener('click', onMenuClick);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('orientationchange', onOrientationChange);
      window.removeEventListener('resize', onContainerWidthMaybeChanged);
      window.removeEventListener('hop-ime-visibility', onImeVisibility);
    }
  };
}
