import type { CharProperties, EventBus, FontSet, ParaProperties, WasmBridge } from '@/upstream/core';
import type { CommandDispatcher } from '@/upstream/commands';
import { loadWebFonts } from '@/core/font-loader';
import { sanitizeAuthoringFontFamily } from '@/core/font-authoring-policy';
import { syncCustomSelect } from './custom-select';
import { setupColorPicker } from './color-picker';
import { setupBulletPopup } from './toolbar-bullet-popup';
import {
  findFontSetByValue,
  initBaseFontOptions,
  populateFontSetOptions,
  populateLocalFontOptions,
  resolveDisplayFontFamily,
  resolveFontNameByLang,
  setFontNameSelectValue,
} from './toolbar-font-options';
import { ensureLineSpacingOption, setupLineSpacingControls } from './toolbar-line-spacing';
import { closeToolbarPopup } from './toolbar-popup';

/** 서식 도구 모음 (style-bar) 컨트롤러 */
export class Toolbar {
  private styleName: HTMLSelectElement;
  private fontName: HTMLSelectElement;
  private fontSize: HTMLInputElement;
  private btnBold: HTMLButtonElement;
  private btnItalic: HTMLButtonElement;
  private btnUnderline: HTMLButtonElement;
  private btnStrike: HTMLButtonElement;
  private btnTextColor: HTMLButtonElement;
  private colorPicker: HTMLInputElement;
  private colorBar: HTMLElement;
  private btnHighlight: HTMLButtonElement;
  private highlightBar: HTMLElement;
  private highlightPicker: HTMLInputElement;
  private btnSizeUp: HTMLButtonElement;
  private btnSizeDown: HTMLButtonElement;
  private charfxDropdown: HTMLElement;
  private charfxBtn: HTMLButtonElement;
  private charfxMenu: HTMLElement;
  private lsSelect: HTMLSelectElement;
  private btnLsUp: HTMLButtonElement;
  private btnLsDown: HTMLButtonElement;
  private fontLang: HTMLSelectElement;
  private fontApplyRequestId = 0;
  private documentVersion = 0;
  private alignButtons: Array<{ button: HTMLButtonElement; alignment: string }> = [];
  private styleDropdownInitialized = false;
  /** 마지막으로 받은 fontFamilies (언어별 7개 배열) */
  private lastFontFamilies?: string[];

  constructor(
    private container: HTMLElement,
    private wasm: WasmBridge,
    private eventBus: EventBus,
    private dispatcher: CommandDispatcher,
  ) {
    this.styleName = container.querySelector('#style-name')!;
    this.fontName = container.querySelector('#font-name')!;
    this.fontSize = container.querySelector('#font-size')!;
    this.btnBold = container.querySelector('#btn-bold')!;
    this.btnItalic = container.querySelector('#btn-italic')!;
    this.btnUnderline = container.querySelector('#btn-underline')!;
    this.btnStrike = container.querySelector('#btn-strike')!;
    this.btnTextColor = container.querySelector('#btn-text-color')!;
    this.colorPicker = container.querySelector('#text-color-picker')!;
    this.colorBar = container.querySelector('#color-bar')!;
    this.btnHighlight = container.querySelector('#btn-highlight')!;
    this.highlightBar = container.querySelector('#highlight-bar')!;
    this.btnSizeUp = container.querySelector('#btn-size-up')!;
    this.btnSizeDown = container.querySelector('#btn-size-down')!;
    this.charfxDropdown = container.querySelector('#charfx-dropdown')!;
    this.charfxBtn = container.querySelector('#btn-charfx')!;
    this.charfxMenu = container.querySelector('#charfx-menu')!;
    this.lsSelect = container.querySelector('#linespacing-select')!;
    this.btnLsUp = container.querySelector('#btn-ls-up')!;
    this.btnLsDown = container.querySelector('#btn-ls-down')!;
    this.fontLang = container.querySelector('#font-lang')!;

    this.setupFormatButtons();
    this.setupCharfxDropdown();
    setupLineSpacingControls(this.lsSelect, this.btnLsUp, this.btnLsDown, this.dispatcher);
    this.setupFontControls();
    this.setupColorPicker();
    this.highlightPicker = this.setupHighlightPicker();
    this.setupAlignButtons();
    setupBulletPopup(this.dispatcher);
    this.setupStyleDropdown();

    eventBus.on('document-swapped', () => {
      this.setEnabled(false);
      this.beginFontApplyRequest();
    });
    eventBus.on('cursor-format-changed', (props) => this.updateState(props as CharProperties));
    eventBus.on('cursor-para-changed', (props) => this.updateParaState(props as ParaProperties));
    eventBus.on('cursor-style-changed', (info) => this.updateStyleState(info as { id: number; name: string }));
  }

  private setupFormatButtons(): void {
    const buttons: [HTMLButtonElement, string][] = [
      [this.btnBold, 'format:bold'],
      [this.btnItalic, 'format:italic'],
      [this.btnUnderline, 'format:underline'],
      [this.btnStrike, 'format:strikethrough'],
    ];
    for (const [btn, cmdId] of buttons) {
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.dispatcher.dispatch(cmdId);
      });
      btn.addEventListener('click', (event) => {
        if (event.detail === 0) this.dispatcher.dispatch(cmdId);
      });
    }
  }

  private setupCharfxDropdown(): void {
    this.charfxBtn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.charfxDropdown.classList.toggle('open');
    });
    this.charfxMenu.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const item = (e.target as HTMLElement).closest('.sb-dropdown-item') as HTMLElement | null;
      if (!item) return;
      if (item.dataset.format) this.dispatcher.dispatch(`format:${item.dataset.format}`);
      this.charfxDropdown.classList.remove('open');
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.charfxDropdown.contains(e.target as Node)) {
        this.charfxDropdown.classList.remove('open');
      }
    });
  }

  private setupFontControls(): void {
    populateFontSetOptions(this.fontName);
    populateLocalFontOptions(this.fontName);

    this.fontName.addEventListener('change', () => {
      const name = this.fontName.value;
      if (!name) return;
      const fontSet = findFontSetByValue(name);
      if (fontSet) void this.applyFontSet(fontSet);
      else void this.applyFontSelection(name);
    });

    this.fontLang.addEventListener('change', () => {
      const displayFont = resolveFontNameByLang(this.fontLang.value, this.lastFontFamilies);
      if (displayFont) setFontNameSelectValue(this.fontName, displayFont);
    });

    const commitFontSizeInput = () => {
      const pt = parseFloat(this.fontSize.value);
      if (!isNaN(pt) && pt > 0) {
        const clampedPt = Math.min(4096, Math.max(1, pt));
        this.fontSize.value = String(clampedPt);
        this.eventBus.emit('format-char', { fontSize: Math.round(clampedPt * 100) } as CharProperties);
      }
    };
    this.fontSize.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitFontSizeInput();
      }
    });
    this.fontSize.addEventListener('change', commitFontSizeInput);

    const stepFontSize = (delta: number) => {
      const pt = parseFloat(this.fontSize.value) || 10;
      const nextPt = Math.max(1, Math.min(4096, pt + delta));
      this.fontSize.value = String(nextPt);
      this.eventBus.emit('format-char', { fontSize: Math.round(nextPt * 100) } as CharProperties);
    };
    this.btnSizeUp.addEventListener('mousedown', (e) => { e.preventDefault(); stepFontSize(1); });
    this.btnSizeDown.addEventListener('mousedown', (e) => { e.preventDefault(); stepFontSize(-1); });
  }

  initFontDropdown(docFonts?: string[]): void {
    closeToolbarPopup();
    this.beginFontApplyRequest();
    this.lastFontFamilies = undefined;
    initBaseFontOptions(this.fontName, docFonts);
    this.populateFontSetOptions();
    this.populateLocalFontOptions();
    syncCustomSelect(this.fontName);
  }

  private populateFontSetOptions(): void {
    populateFontSetOptions(this.fontName);
  }

  private populateLocalFontOptions(): void {
    populateLocalFontOptions(this.fontName);
  }

  private setupColorPicker(): void {
    setupColorPicker(this.btnTextColor.parentElement!, (color) => {
      this.colorBar.style.background = color;
      this.eventBus.emit('format-char', { textColor: color } as CharProperties);
    }, { remember: true, documentVersion: () => this.documentVersion });
  }

  private setupHighlightPicker(): HTMLInputElement {
    const picker = setupColorPicker(this.btnHighlight.parentElement!, (color) => {
      this.highlightBar.style.background = color;
      this.eventBus.emit('format-char', { shadeColor: color } as CharProperties);
    }, { clear: true, documentVersion: () => this.documentVersion });
    picker.value = '#ffff00';
    return picker;
  }

  private setupAlignButtons(): void {
    const aligns: [string, string, string][] = [
      ['#btn-align-left', 'left', 'format:align-left'],
      ['#btn-align-center', 'center', 'format:align-center'],
      ['#btn-align-right', 'right', 'format:align-right'],
      ['#btn-align-justify', 'justify', 'format:align-justify'],
      ['#btn-align-distribute', 'distribute', 'format:align-distribute'],
      ['#btn-align-split', 'split', 'format:align-split'],
    ];
    for (const [sel, alignment, cmdId] of aligns) {
      const btn = this.container.querySelector(sel) as HTMLButtonElement | null;
      if (!btn) continue;
      this.alignButtons.push({ button: btn, alignment });
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        this.dispatcher.dispatch(cmdId);
      });
      btn.addEventListener('click', (event) => {
        if (event.detail === 0) this.dispatcher.dispatch(cmdId);
      });
    }
  }

  private setupStyleDropdown(): void {
    this.styleName.addEventListener('change', () => {
      const styleId = parseInt(this.styleName.value);
      if (!isNaN(styleId)) this.dispatcher.dispatch('format:apply-style', { styleId });
    });
  }

  initStyleDropdown(): void {
    this.lastFontFamilies = undefined;
    try {
      const styles = this.wasm.getStyleList();
      this.styleName.replaceChildren();
      for (const style of styles) {
        const opt = document.createElement('option');
        opt.value = String(style.id);
        opt.textContent = style.name;
        this.styleName.appendChild(opt);
      }
      this.styleDropdownInitialized = true;
      syncCustomSelect(this.styleName);
    } catch {
      // 문서 미로드 시 무시
    }
  }

  private updateParaState(props: ParaProperties): void {
    for (const { button, alignment } of this.alignButtons) {
      button.classList.toggle('active', props.alignment === alignment);
    }
    if (props.lineSpacingType === 'Percent' && props.lineSpacing !== undefined) {
      const val = Math.round(props.lineSpacing);
      ensureLineSpacingOption(this.lsSelect, val);
      this.lsSelect.value = String(val);
      syncCustomSelect(this.lsSelect);
      return;
    }
    this.lsSelect.selectedIndex = -1;
    syncCustomSelect(this.lsSelect);
  }

  private updateStyleState(info: { id: number; name: string }): void {
    if (!this.styleDropdownInitialized) return;
    this.styleName.value = String(info.id);
    syncCustomSelect(this.styleName);
  }

  updateState(props: CharProperties): void {
    this.btnBold.classList.toggle('active', !!props.bold);
    this.btnItalic.classList.toggle('active', !!props.italic);
    this.btnUnderline.classList.toggle('active', !!props.underline);
    this.btnStrike.classList.toggle('active', !!props.strikethrough);

    const fxState: Record<string, boolean> = {
      emboss: !!props.emboss,
      engrave: !!props.engrave,
      outline: Boolean(props.outlineType),
      superscript: !!props.superscript,
      subscript: !!props.subscript,
    };
    let anyFxActive = false;
    for (const item of this.charfxMenu.querySelectorAll<HTMLElement>('.sb-dropdown-item')) {
      const on = fxState[item.dataset.format ?? ''] ?? false;
      item.classList.toggle('active', on);
      if (on) anyFxActive = true;
    }
    this.charfxBtn.classList.toggle('active', anyFxActive);

    if (props.fontFamilies) this.lastFontFamilies = props.fontFamilies;
    const displayFont = resolveDisplayFontFamily(this.fontLang.value, props);
    if (displayFont) setFontNameSelectValue(this.fontName, displayFont);
    if (props.fontSize !== undefined) this.fontSize.value = (props.fontSize / 100).toFixed(1);
    if (props.textColor) {
      this.colorBar.style.background = props.textColor;
      this.colorPicker.value = props.textColor;
    }
    if (props.shadeColor) {
      this.highlightBar.style.background = props.shadeColor;
      this.highlightPicker.value = props.shadeColor;
    }
  }

  setEnabled(enabled: boolean): void {
    if (!enabled) this.documentVersion += 1;
    this.container.style.opacity = enabled ? '1' : '0.5';
    this.container.style.pointerEvents = enabled ? 'auto' : 'none';
    this.container.setAttribute('aria-disabled', String(!enabled));
    this.container.inert = !enabled;
    if (!enabled) closeToolbarPopup();
  }

  private beginFontApplyRequest(): number {
    this.fontApplyRequestId += 1;
    return this.fontApplyRequestId;
  }

  private isLatestFontApplyRequest(requestId: number): boolean {
    return requestId === this.fontApplyRequestId;
  }

  private async applyFontSelection(name: string): Promise<void> {
    const requestId = this.beginFontApplyRequest();
    const authoringName = sanitizeAuthoringFontFamily(name);
    await loadWebFonts([authoringName]).catch(() => undefined);
    if (!this.isLatestFontApplyRequest(requestId)) return;

    const langVal = this.fontLang.value;
    if (langVal === 'all') {
      const fontId = this.wasm.findOrCreateFontId(authoringName);
      if (fontId >= 0) this.eventBus.emit('format-char', { fontId } as CharProperties);
      return;
    }

    const langIdx = parseInt(langVal, 10);
    const fontId = this.wasm.findOrCreateFontIdForLang(langIdx, authoringName);
    if (fontId >= 0 && this.lastFontFamilies) {
      const ids: number[] = [];
      for (let i = 0; i < 7; i++) {
        if (i === langIdx) {
          ids.push(fontId);
        } else {
          const existingName = this.lastFontFamilies[i] || this.lastFontFamilies[0];
          ids.push(this.wasm.findOrCreateFontIdForLang(i, existingName));
        }
      }
      this.eventBus.emit('format-char', { fontIds: ids } as CharProperties);
    }
  }

  private async applyFontSet(fs: FontSet): Promise<void> {
    const requestId = this.beginFontApplyRequest();
    const langKeys: (keyof Omit<FontSet, 'name'>)[] = [
      'korean', 'english', 'chinese', 'japanese', 'other', 'symbol', 'user',
    ];
    const authoringFonts = langKeys.map((key) => sanitizeAuthoringFontFamily(fs[key]));
    await loadWebFonts(authoringFonts).catch(() => undefined);
    if (!this.isLatestFontApplyRequest(requestId)) return;
    const ids = authoringFonts.map((fontName, i) => this.wasm.findOrCreateFontIdForLang(i, fontName));
    this.eventBus.emit('format-char', { fontIds: ids } as CharProperties);
  }
}
