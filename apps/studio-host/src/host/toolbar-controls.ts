import type { CanvasView } from '@/upstream/view';
import { closeToolbarSplitMenus, setToolbarSplitOpen } from '@/upstream/ui';
import type { DesktopPlatform } from '../core/platform';

const ZOOM_STEP = 0.1;

export interface CommandDispatcherLike {
  dispatch(commandId: string, payload?: unknown): unknown;
}

export function setupToolbarButtons(dispatcher: CommandDispatcherLike): void {
  document.querySelectorAll('.tb-btn[data-cmd]').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const cmd = (btn as HTMLElement).dataset.cmd;
      if (cmd) dispatcher.dispatch(cmd, { anchorEl: btn as HTMLElement });
    });
  });

  document.querySelectorAll('.tb-split').forEach((split) => {
    const arrow = split.querySelector('.tb-split-arrow');
    if (arrow) {
      arrow.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeToolbarSplitMenus(document, split);
        setToolbarSplitOpen(split, !split.classList.contains('open'));
      });
    }
    split.querySelectorAll('.tb-split-item[data-cmd]').forEach((item) => {
      item.addEventListener('mousedown', (e) => {
        e.preventDefault();
        setToolbarSplitOpen(split, false);
        const cmd = (item as HTMLElement).dataset.cmd;
        if (cmd) dispatcher.dispatch(cmd, { anchorEl: item as HTMLElement });
      });
    });
  });

  document.addEventListener('mousedown', () => {
    closeToolbarSplitMenus(document);
  });
}

export function setupZoomControls(options: {
  canvasView: CanvasView | null;
  dispatcher: CommandDispatcherLike;
  getPageCount(): number;
  getDesktopPlatform(): DesktopPlatform;
  isTauriRuntime(): boolean;
  sbZoomVal(): HTMLElement;
}): void {
  const { canvasView, dispatcher, getPageCount, getDesktopPlatform, isTauriRuntime, sbZoomVal } = options;
  if (!canvasView) return;
  const vm = canvasView.getViewportManager();
  const applyIncrementalZoom = (direction: 1 | -1) => {
    vm.setZoom(vm.getZoom() + ZOOM_STEP * direction);
  };

  if (isTauriRuntime() && getDesktopPlatform() === 'windows') {
    document.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        e.stopPropagation();
        if (getPageCount() === 0) return;
        applyIncrementalZoom(e.deltaY < 0 ? 1 : -1);
      },
      { capture: true, passive: false },
    );
  }

  document.getElementById('sb-zoom-in')!.addEventListener('click', () => applyIncrementalZoom(1));
  document.getElementById('sb-zoom-out')!.addEventListener('click', () => applyIncrementalZoom(-1));
  document.getElementById('sb-zoom-fit-width')!.addEventListener('click', () => {
    dispatcher.dispatch('view:zoom-fit-width');
  });
  document.getElementById('sb-zoom-fit')!.addEventListener('click', () => {
    dispatcher.dispatch('view:zoom-fit-page');
  });
  sbZoomVal().addEventListener('click', () => dispatcher.dispatch('view:zoom-dialog'));

  document.addEventListener('keydown', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    if (e.key === '=' || e.key === '+') {
      e.preventDefault();
      applyIncrementalZoom(1);
    } else if (e.key === '-') {
      e.preventDefault();
      applyIncrementalZoom(-1);
    } else if (e.key === '0') {
      e.preventDefault();
      vm.setZoom(1.0);
    }
  });
}
