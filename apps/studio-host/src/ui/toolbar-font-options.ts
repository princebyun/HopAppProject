import type { CharProperties, FontSet } from '@/upstream/core';
import { userSettings } from '@/upstream/core';
import { getLocalFonts } from '@/core/local-fonts';
import { syncCustomSelect } from './custom-select';
import { t } from '../hop-i18n';

const BASE_FONTS = ['함초롬바탕', '함초롬돋움', '맑은 고딕', '나눔고딕', '바탕', '돋움', '궁서'];

export function initBaseFontOptions(fontName: HTMLSelectElement, docFonts?: string[]): void {
  fontName.replaceChildren();
  const seen = new Set<string>();
  for (const name of [...BASE_FONTS, ...(docFonts ?? [])]) {
    if (seen.has(name)) continue;
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    fontName.appendChild(option);
    seen.add(name);
  }
}

/** 대표 글꼴 optgroup을 #font-name 드롭다운에 추가 */
export function populateFontSetOptions(fontName: HTMLSelectElement): void {
  const fontSets = userSettings.getAllFontSets();
  if (fontSets.length === 0) return;

  fontName.querySelectorAll('optgroup[data-hop-font-group="font-set"]').forEach((g) => g.remove());

  const group = document.createElement('optgroup');
  group.label = t('dialog.toolbar.label.xfef286');
  group.dataset.hopFontGroup = 'font-set';

  for (const fs of fontSets) {
    const opt = document.createElement('option');
    opt.value = `__fontset__${fs.name}`;
    opt.textContent = `◆ ${fs.name}`;
    group.appendChild(opt);
  }

  fontName.insertBefore(group, fontName.firstChild);
  syncCustomSelect(fontName);
}

/** 로컬 글꼴 optgroup을 #font-name 드롭다운에 추가 */
export function populateLocalFontOptions(fontName: HTMLSelectElement): void {
  fontName.querySelectorAll('optgroup[data-hop-font-group="local"]').forEach((g) => g.remove());

  const localFonts = getLocalFonts();
  if (localFonts.length === 0) return;

  const group = document.createElement('optgroup');
  group.label = t('dialog.options.localTitle.text');
  group.dataset.hopFontGroup = 'local';

  for (const name of localFonts) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    group.appendChild(opt);
  }

  const fontSetGroup = fontName.querySelector('optgroup[data-hop-font-group="font-set"]');
  if (fontSetGroup?.nextSibling) {
    fontName.insertBefore(group, fontSetGroup.nextSibling);
  } else {
    fontName.insertBefore(group, fontName.firstChild);
  }
  syncCustomSelect(fontName);
}

export function findFontSetByValue(value: string): FontSet | undefined {
  if (!value.startsWith('__fontset__')) return undefined;
  const name = value.slice('__fontset__'.length);
  return userSettings.getAllFontSets().find((fs) => fs.name === name);
}

export function setFontNameSelectValue(fontName: HTMLSelectElement, displayFont: string): void {
  if (!fontName.querySelector(`option[value="${CSS.escape(displayFont)}"]`)) {
    const opt = document.createElement('option');
    opt.value = displayFont;
    opt.textContent = displayFont;
    fontName.appendChild(opt);
  }
  fontName.value = displayFont;
  syncCustomSelect(fontName);
}

export function resolveDisplayFontFamily(
  langVal: string,
  props: CharProperties,
): string | undefined {
  if (langVal !== 'all' && props.fontFamilies) {
    const idx = parseInt(langVal, 10);
    if (idx >= 0 && idx < props.fontFamilies.length) return props.fontFamilies[idx];
  }
  return props.fontFamily;
}

export function resolveFontNameByLang(
  langVal: string,
  lastFontFamilies?: string[],
): string | undefined {
  if (!lastFontFamilies) return undefined;
  if (langVal === 'all') return lastFontFamilies[0];
  const idx = parseInt(langVal, 10);
  return idx >= 0 && idx < lastFontFamilies.length ? lastFontFamilies[idx] : undefined;
}
