import type { CommandDispatcher } from '@/upstream/commands';

const BULLETS = [
  '●', '■', '◆', '▶', '○', '□',
  '◇', '▷', '★', '☆', '♠', '♣',
  '♥', '♦', '✓', '→', '-', '·',
];

/** 글머리표 버튼 팝업 (18종 선택 그리드) */
export function setupBulletPopup(dispatcher: CommandDispatcher): void {
  const btn = document.getElementById('tb-bullet');
  if (!btn) return;

  let popup: HTMLDivElement | null = null;
  const showPopup = () => {
    if (popup) {
      popup.remove();
      popup = null;
      return;
    }
    popup = document.createElement('div');
    popup.className = 'bullet-popup';
    popup.style.cssText = 'position:fixed;z-index:1000;background:var(--color-surface-raised);border:1px solid var(--ui-border-light);border-radius:4px;box-shadow:var(--shadow-dropdown);padding:6px;display:grid;grid-template-columns:repeat(6,1fr);gap:4px;';
    const rect = btn.getBoundingClientRect();
    const popupWidth = 6 * 34 + 5 * 4 + 12;
    const clampedLeft = Math.max(8, Math.min(rect.left, window.innerWidth - popupWidth - 8));
    popup.style.left = `${clampedLeft}px`;
    popup.style.top = `${rect.bottom + 2}px`;

    for (const ch of BULLETS) {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.style.cssText = 'width:34px;height:34px;border:1px solid var(--color-border);border-radius:3px;background:var(--color-surface);color:var(--color-text);cursor:pointer;font-size:16px;display:flex;align-items:center;justify-content:center;';
      cell.textContent = ch;
      cell.title = ch;
      cell.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        popup?.remove();
        popup = null;
        dispatcher.dispatch('format:apply-bullet', { bulletChar: ch });
      });
      cell.addEventListener('mouseenter', () => { cell.style.background = 'var(--ui-hover)'; });
      cell.addEventListener('mouseleave', () => { cell.style.background = 'var(--color-surface)'; });
      popup.appendChild(cell);
    }

    document.body.appendChild(popup);
    const close = (e: MouseEvent) => {
      if (popup && !popup.contains(e.target as Node) && e.target !== btn) {
        popup.remove();
        popup = null;
        document.removeEventListener('mousedown', close);
      }
    };
    setTimeout(() => document.addEventListener('mousedown', close), 0);
  };

  btn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    showPopup();
  });
}
