import type { CommandDispatcher } from '@/upstream/commands';
import { getCustomSelectRoot, syncCustomSelect } from './custom-select';
import { requestEditorFocusRestore } from '../host/editor-focus-guard';

/** 프리셋에 없는 줄간격 값이면 option을 정렬 순서로 동적 추가한다 */
export function ensureLineSpacingOption(lsSelect: HTMLSelectElement, val: number): void {
  const str = String(val);
  if (!lsSelect.querySelector(`option[value="${str}"]`)) {
    const opt = document.createElement('option');
    opt.value = str;
    opt.textContent = `${val} %`;
    let inserted = false;
    for (const existing of lsSelect.options) {
      if (Number(existing.value) > val) {
        lsSelect.insertBefore(opt, existing);
        inserted = true;
        break;
      }
    }
    if (!inserted) lsSelect.appendChild(opt);
  }
  syncCustomSelect(lsSelect);
}

/** 줄 간격 셀렉트 + 증감 버튼 + 더블클릭 직접 입력 설정 */
export function setupLineSpacingControls(
  lsSelect: HTMLSelectElement,
  btnLsUp: HTMLButtonElement,
  btnLsDown: HTMLButtonElement,
  dispatcher: CommandDispatcher,
): void {
  lsSelect.addEventListener('change', () => {
    const val = Number(lsSelect.value);
    if (val > 0) dispatcher.dispatch('format:line-spacing', { value: val });
  });

  lsSelect.addEventListener('dblclick', (e) => {
    e.preventDefault();
    const host = getCustomSelectRoot(lsSelect) ?? lsSelect;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'sb-ls-select';
    input.style.textAlign = 'center';
    input.value = lsSelect.value;
    host.style.display = 'none';
    host.parentElement!.insertBefore(input, host);
    input.focus();
    input.select();

    let finished = false;
    const finish = (apply: boolean, restoreFocus: boolean) => {
      if (finished) return;
      finished = true;
      if (apply) {
        const num = parseInt(input.value, 10);
        if (num > 0) {
          const clamped = Math.min(500, num);
          ensureLineSpacingOption(lsSelect, clamped);
          lsSelect.value = String(clamped);
          syncCustomSelect(lsSelect);
          dispatcher.dispatch('format:line-spacing', { value: clamped });
        }
      }
      input.remove();
      host.style.display = '';
      if (restoreFocus) requestEditorFocusRestore(document);
    };

    input.addEventListener('keydown', (ke) => {
      if (ke.key === 'Enter') { ke.preventDefault(); finish(true, true); }
      else if (ke.key === 'Escape') { ke.preventDefault(); finish(false, true); }
    });
    input.addEventListener('blur', () => {
      const active = document.activeElement;
      const shouldRestore = !active || active === document.body || active === input;
      finish(true, shouldRestore);
    });
  });

  const stepLineSpacing = (delta: number) => {
    const cur = Number(lsSelect.value) || 160;
    const next = Math.max(5, Math.min(500, cur + delta));
    ensureLineSpacingOption(lsSelect, next);
    lsSelect.value = String(next);
    syncCustomSelect(lsSelect);
    dispatcher.dispatch('format:line-spacing', { value: next });
  };

  btnLsUp.addEventListener('mousedown', (e) => { e.preventDefault(); stepLineSpacing(5); });
  btnLsDown.addEventListener('mousedown', (e) => { e.preventDefault(); stepLineSpacing(-5); });
}
