import type { DocumentDirtyState, EventBus } from '@/upstream/core';
import { t } from '../hop-i18n';

export type DirtyAwareBridge = {
  pageCount: number;
  getPageInfo(pageIndex: number): { sectionIndex: number };
  markDocumentDirty?(): void;
  hasUnsavedChanges?(): boolean;
};

export function setupStatusBarAndEditorEvents(options: {
  wasm: DirtyAwareBridge;
  eventBus: EventBus;
  documentState: DocumentDirtyState;
  getTotalSections(): number;
  sbMessage(): HTMLElement;
  sbPage(): HTMLElement;
  sbSection(): HTMLElement;
  sbZoomVal(): HTMLElement;
}): void {
  const {
    wasm,
    eventBus,
    documentState,
    getTotalSections,
    sbMessage,
    sbPage,
    sbSection,
    sbZoomVal,
  } = options;

  const notifyDocumentEdited = (reason: unknown, fallback: string) => {
    const wasDirty = wasm.hasUnsavedChanges?.() ?? false;
    wasm.markDocumentDirty?.();
    if (!wasDirty && wasm.hasUnsavedChanges?.()) {
      sbMessage().textContent = t('hop.status.modified');
    }
    documentState.markDirty(typeof reason === 'string' ? reason : fallback);
  };

  eventBus.on('document-changed', (reason) => notifyDocumentEdited(reason, 'document-changed'));
  eventBus.on('document-mutated', (reason) => notifyDocumentEdited(reason, 'document-mutated'));

  eventBus.on('document-dirty-changed', (payload) => {
    const dirty = typeof payload === 'object' && payload !== null && 'dirty' in payload
      ? Boolean((payload as { dirty: unknown }).dirty)
      : documentState.isDirty();
    if (dirty && !wasm.hasUnsavedChanges?.()) {
      wasm.markDocumentDirty?.();
      if (wasm.hasUnsavedChanges?.()) {
        sbMessage().textContent = t('hop.status.modified');
      }
    }
    eventBus.emit('command-state-changed');
  });

  eventBus.on('current-page-changed', (page, total) => {
    const pageIdx = page as number;
    sbPage().textContent = t('ui.sbPage.text', { p1: pageIdx + 1, p2: String(total) });
    if (wasm.pageCount > 0) {
      try {
        const pageInfo = wasm.getPageInfo(pageIdx);
        sbSection().textContent = t('ui.sbSection.text', {
          p1: pageInfo.sectionIndex + 1,
          p2: getTotalSections(),
        });
      } catch {
        // Ignore transient page info errors while swapping documents.
      }
    }
  });

  eventBus.on('zoom-level-display', (zoom) => {
    sbZoomVal().textContent = `${Math.round((zoom as number) * 100)}%`;
  });

  eventBus.on('insert-mode-changed', (insertMode) => {
    document.getElementById('sb-mode')!.textContent = (insertMode as boolean)
      ? t('ui.sbMode.label')
      : t('ui.sbMode.label.overwrite');
  });

  const sbField = document.getElementById('sb-field');
  eventBus.on('field-info-changed', (info) => {
    if (!sbField) return;
    const fi = info as { fieldId: number; fieldType: string; guideName?: string } | null;
    if (fi) {
      sbField.textContent = t('hop.status.field', { label: fi.guideName || `#${fi.fieldId}` });
      sbField.style.display = '';
    } else {
      sbField.textContent = '';
      sbField.style.display = 'none';
    }
  });

  const rotateGroup = document.querySelector('.tb-rotate-group') as HTMLElement | null;
  if (rotateGroup) {
    eventBus.on('picture-object-selection-changed', (selected) => {
      rotateGroup.style.display = (selected as boolean) ? '' : 'none';
    });
  }

  const hfGroup = document.querySelector('.tb-headerfooter-group') as HTMLElement | null;
  const hfLabel = hfGroup?.querySelector('.tb-hf-label') as HTMLElement | null;
  const defaultTbGroups = document.querySelectorAll(
    '#icon-toolbar > .tb-group:not(.tb-headerfooter-group):not(.tb-rotate-group), #icon-toolbar > .tb-sep',
  );
  const scrollContainer = document.getElementById('scroll-container');

  eventBus.on('headerFooterModeChanged', (mode) => {
    const isActive = (mode as string) !== 'none';
    if (hfGroup) hfGroup.style.display = isActive ? '' : 'none';
    if (hfLabel) {
      hfLabel.textContent = (mode as string) === 'header'
        ? t('hop.hf.header')
        : (mode as string) === 'footer'
          ? t('hop.hf.footer')
          : '';
    }
    defaultTbGroups.forEach((el) => {
      (el as HTMLElement).style.display = isActive ? 'none' : '';
    });
    if (scrollContainer) {
      scrollContainer.classList.toggle('hf-editing', isActive);
    }
  });
}
