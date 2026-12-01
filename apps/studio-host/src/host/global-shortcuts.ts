import { hasPrimaryModifier, type DesktopPlatform } from '../core/platform';
import type { CommandDispatcherLike } from './toolbar-controls';

/**
 * 전역 단축키 핸들러 — InputHandler.active 여부와 무관하게 동작해야 하는 단축키.
 * 예: 문서 미로드 상태에서도 Alt+N(새 문서), Ctrl+O(열기) 등.
 */
export function setupGlobalShortcuts(options: {
  isEditorActive(): boolean;
  getDesktopPlatform(): DesktopPlatform;
  dispatcher: CommandDispatcherLike;
}): void {
  const { isEditorActive, getDesktopPlatform, dispatcher } = options;

  document.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement;
    if (
      target instanceof HTMLInputElement
      || target instanceof HTMLTextAreaElement
      || target instanceof HTMLSelectElement
      || target.isContentEditable
    ) {
      return;
    }
    if (isEditorActive()) return;

    const primaryModifier = hasPrimaryModifier(e, getDesktopPlatform());
    if (e.altKey && !primaryModifier && !e.shiftKey) {
      if (e.key === 'n' || e.key === 'N' || e.key === 'ㅜ') {
        e.preventDefault();
        dispatcher.dispatch('file:new-doc');
        return;
      }
    }

    if (!primaryModifier) return;
    let commandId: string | null = null;
    const key = e.key.toLowerCase();
    if (e.shiftKey && !e.altKey && key === 'n') commandId = 'file:new-window';
    else if (!e.shiftKey && e.altKey && key === 'o') commandId = 'file:open-recent';
    else if (!e.shiftKey && !e.altKey && key === 'o') commandId = 'file:open';
    else if (!e.shiftKey && !e.altKey && key === 's') commandId = 'file:save';
    else if (e.shiftKey && !e.altKey && key === 's') commandId = 'file:save-as';
    else if (!e.shiftKey && !e.altKey && key === 'p') commandId = 'file:print';

    if (commandId) {
      e.preventDefault();
      dispatcher.dispatch(commandId);
    }
  }, false);
}
