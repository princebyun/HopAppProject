import { requestEditorFocusRestore } from '../host/editor-focus-guard';
import { t } from '../hop-i18n';

export interface MobileTouchToolbarOptions {
  host: HTMLElement;
  hasDocument(): boolean;
  dispatchCommand(commandId: string): void;
  openContextMenuAtSelection(): void;
}

export class MobileTouchToolbar {
  private readonly root: HTMLElement;
  private readonly dragModeBtn: HTMLButtonElement;
  private dragSelectEnabled = false;

  constructor(private readonly options: MobileTouchToolbarOptions) {
    this.root = document.createElement('div');
    this.root.className = 'hop-touch-quickbar';
    this.root.hidden = true;

    this.dragModeBtn = this.createButton(
      t('hop.touch.dragSelect'),
      'hop-touch-btn hop-touch-mode-btn',
      () => {
        this.setDragSelectEnabled(!this.dragSelectEnabled);
        requestEditorFocusRestore();
      },
    );
    this.dragModeBtn.setAttribute('aria-pressed', 'false');

    const copyBtn = this.createButton(t('hop.touch.copy'), 'hop-touch-btn', () => {
      this.options.dispatchCommand('edit:copy');
      requestEditorFocusRestore();
    });
    const cutBtn = this.createButton(t('hop.touch.cut'), 'hop-touch-btn', () => {
      this.options.dispatchCommand('edit:cut');
      requestEditorFocusRestore();
    });
    const pasteBtn = this.createButton(t('hop.touch.paste'), 'hop-touch-btn', () => {
      this.options.dispatchCommand('edit:paste');
      requestEditorFocusRestore();
    });
    const menuBtn = this.createButton(t('hop.touch.menu'), 'hop-touch-btn hop-touch-menu-btn', () => {
      this.options.openContextMenuAtSelection();
    });

    this.root.append(this.dragModeBtn, copyBtn, cutBtn, pasteBtn, menuBtn);
    this.options.host.appendChild(this.root);
    this.refreshVisibility();
  }

  isDragSelectMode(): boolean {
    return this.dragSelectEnabled;
  }

  setDragSelectEnabled(enabled: boolean): void {
    this.dragSelectEnabled = enabled;
    this.dragModeBtn.classList.toggle('active', enabled);
    this.dragModeBtn.setAttribute('aria-pressed', String(enabled));
    this.dragModeBtn.textContent = enabled
      ? t('hop.touch.dragSelectOn')
      : t('hop.touch.dragSelect');
  }

  refreshVisibility(): void {
    this.root.hidden = !this.options.hasDocument();
  }

  private createButton(
    label: string,
    className: string,
    onActivate: () => void,
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = label;
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onActivate();
    });
    return btn;
  }
}
