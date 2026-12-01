export const EDITOR_FOCUS_RESTORE_EVENT = 'hop-editor-focus-restore';

const EDITOR_INPUT_ARIA_LABEL = '문서 편집 입력';
const NON_EDITOR_CHROME_SELECTOR = [
  '#menu-bar',
  '#icon-toolbar',
  '#style-bar',
  '#status-bar',
  '#h-ruler',
  '#v-ruler',
  '#ruler-corner',
  '.context-menu',
  '.bullet-popup',
  '.hop-touch-quickbar',
  '.hop-sel-handle',
].join(', ');
const EDITABLE_TARGET_SELECTOR = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]';

export interface EditorFocusInputHandler {
  isActive?(): boolean;
  focus?(): void;
  textarea?: HTMLElement;
  isComposing?: boolean;
}

export interface EditorFocusGuardOptions {
  doc?: Document;
  getInputHandler: () => EditorFocusInputHandler | null;
}

export function requestEditorFocusRestore(doc: Document = document): void {
  if (typeof doc.dispatchEvent !== 'function') return;
  const event = typeof Event === 'function'
    ? new Event(EDITOR_FOCUS_RESTORE_EVENT)
    : ({ type: EDITOR_FOCUS_RESTORE_EVENT } as Event);
  doc.dispatchEvent(event);
}

function asElement(target: EventTarget | null): HTMLElement | null {
  if (!target || typeof target !== 'object') return null;
  const candidate = target as Partial<HTMLElement>;
  return typeof candidate.tagName === 'string' ? (target as HTMLElement) : null;
}

function isEditableElement(target: EventTarget | null): boolean {
  const el = asElement(target);
  if (!el) return false;
  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return typeof el.closest === 'function' && Boolean(el.closest(EDITABLE_TARGET_SELECTOR));
}

function isEditorInputElement(
  target: EventTarget | null,
  inputHandler: EditorFocusInputHandler | null,
): target is HTMLElement {
  const el = asElement(target);
  if (!el) return false;
  if (inputHandler?.textarea && el === inputHandler.textarea) return true;
  const tag = el.tagName.toUpperCase();
  return (tag === 'TEXTAREA' || Boolean(el.isContentEditable))
    && el.getAttribute?.('aria-label') === EDITOR_INPUT_ARIA_LABEL;
}

function hasOpenModal(doc: Document): boolean {
  return typeof doc.querySelector === 'function' && Boolean(doc.querySelector('.modal-overlay'));
}

function isNonEditorChromeTarget(target: EventTarget | null): boolean {
  const el = asElement(target);
  if (!el || isEditableElement(el)) return false;
  return typeof el.closest === 'function' && Boolean(el.closest(NON_EDITOR_CHROME_SELECTOR));
}

function focusElementPreventScroll(element: HTMLElement): void {
  if (typeof element.focus !== 'function') return;
  try {
    element.focus({ preventScroll: true });
  } catch {
    element.focus();
  }
}

/**
 * Keeps editor keyboard focus intact across non-editor chrome interactions
 * and commits active IME composition before pointer/mouse handlers run.
 */
export function installEditorFocusGuard(options: EditorFocusGuardOptions): () => void {
  const doc = options.doc ?? document;
  let composingInput: HTMLElement | null = null;
  let committingComposition = false;

  const resolveComposingInput = (): HTMLElement | null => {
    if (composingInput) return composingInput;
    const handler = options.getInputHandler();
    if (handler?.isComposing && handler.textarea) return handler.textarea;
    return null;
  };

  const onCompositionStart = (event: Event): void => {
    if (isEditorInputElement(event.target, options.getInputHandler())) {
      composingInput = event.target;
    }
  };

  const onCompositionEnd = (event: Event): void => {
    if (event.target === composingInput) {
      composingInput = null;
    }
  };

  const onBlurCapture = (event: Event): void => {
    if (event.target === composingInput && !committingComposition) {
      composingInput = null;
    }
  };

  const commitCompositionForPointer = (event: Event): void => {
    if (committingComposition) return;
    const activeInput = resolveComposingInput();
    if (!activeInput || event.target === activeInput) return;

    committingComposition = true;
    try {
      activeInput.blur?.();
    } finally {
      committingComposition = false;
      composingInput = null;
    }

    if (!isEditableElement(event.target) && !hasOpenModal(doc)) {
      focusElementPreventScroll(activeInput);
    }
  };

  const onMouseDownCapture = (event: Event): void => {
    commitCompositionForPointer(event);
    if (isNonEditorChromeTarget(event.target)) {
      event.preventDefault();
    }
  };

  const onEditorFocusRestore = (): void => {
    if (hasOpenModal(doc)) return;
    const handler = options.getInputHandler();
    if (handler?.isActive?.()) {
      handler.focus?.();
    }
  };

  doc.addEventListener('compositionstart', onCompositionStart, true);
  doc.addEventListener('compositionend', onCompositionEnd, true);
  doc.addEventListener('blur', onBlurCapture, true);
  doc.addEventListener('pointerdown', commitCompositionForPointer, true);
  doc.addEventListener('mousedown', onMouseDownCapture, true);
  doc.addEventListener(EDITOR_FOCUS_RESTORE_EVENT, onEditorFocusRestore);

  return () => {
    composingInput = null;
    doc.removeEventListener('compositionstart', onCompositionStart, true);
    doc.removeEventListener('compositionend', onCompositionEnd, true);
    doc.removeEventListener('blur', onBlurCapture, true);
    doc.removeEventListener('pointerdown', commitCompositionForPointer, true);
    doc.removeEventListener('mousedown', onMouseDownCapture, true);
    doc.removeEventListener(EDITOR_FOCUS_RESTORE_EVENT, onEditorFocusRestore);
  };
}
