import { describe, expect, it, vi } from 'vitest';
import {
  EDITOR_FOCUS_RESTORE_EVENT,
  installEditorFocusGuard,
  requestEditorFocusRestore,
  type EditorFocusInputHandler,
} from './editor-focus-guard';

interface FakeNodeOptions {
  tagName?: string;
  id?: string;
  classes?: string[];
  ariaLabel?: string;
  isContentEditable?: boolean;
  parent?: FakeNode | null;
}

class FakeNode {
  tagName: string;
  id: string;
  isContentEditable: boolean;
  parent: FakeNode | null;
  private classes: Set<string>;
  private ariaLabel?: string;
  blur = vi.fn();
  focus = vi.fn();

  constructor(options: FakeNodeOptions = {}) {
    this.tagName = (options.tagName ?? 'DIV').toUpperCase();
    this.id = options.id ?? '';
    this.classes = new Set(options.classes ?? []);
    this.ariaLabel = options.ariaLabel;
    this.isContentEditable = options.isContentEditable ?? false;
    this.parent = options.parent ?? null;
  }

  getAttribute(name: string): string | null {
    if (name === 'aria-label') return this.ariaLabel ?? null;
    return null;
  }

  matches(selector: string): boolean {
    return selector.split(',').map((part) => part.trim()).some((part) => {
      if (part.startsWith('#')) return this.id === part.slice(1);
      if (part.startsWith('.')) return this.classes.has(part.slice(1));
      if (part.startsWith('[contenteditable')) return this.isContentEditable;
      return this.tagName === part.toUpperCase();
    });
  }

  closest(selector: string): FakeNode | null {
    let cur: FakeNode | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parent;
    }
    return null;
  }
}

class FakeDoc {
  modalOpen = false;
  private listeners = new Map<string, Array<(event: FakeEvent) => void>>();

  addEventListener(type: string, listener: (event: FakeEvent) => void) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (event: FakeEvent) => void) {
    const list = this.listeners.get(type) ?? [];
    const idx = list.indexOf(listener);
    if (idx >= 0) list.splice(idx, 1);
  }

  dispatchEvent(event: FakeEvent) {
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) {
      listener(event);
    }
    return true;
  }

  querySelector(selector: string): FakeNode | null {
    if (selector === '.modal-overlay' && this.modalOpen) {
      return new FakeNode({ classes: ['modal-overlay'] });
    }
    return null;
  }
}

interface FakeEvent {
  type: string;
  target?: unknown;
  defaultPrevented: boolean;
  preventDefault: ReturnType<typeof vi.fn>;
}

function createEvent(type: string, target?: unknown): FakeEvent {
  const event: FakeEvent = {
    type,
    target,
    defaultPrevented: false,
    preventDefault: vi.fn(() => {
      event.defaultPrevented = true;
    }),
  };
  return event;
}

describe('editor-focus-guard', () => {
  it('commits active IME composition on pointerdown and keeps editor focus', () => {
    const doc = new FakeDoc();
    const textarea = new FakeNode({ tagName: 'textarea', ariaLabel: '문서 편집 입력' });
    const pageTarget = new FakeNode({ tagName: 'canvas' });
    const events: string[] = [];

    textarea.blur.mockImplementation(() => {
      events.push('blur');
      doc.dispatchEvent(createEvent('compositionend', textarea));
    });
    textarea.focus.mockImplementation(() => {
      events.push('focus');
    });

    const handler: EditorFocusInputHandler = {
      isActive: () => true,
      focus: vi.fn(),
      textarea: textarea as unknown as HTMLElement,
    };

    const dispose = installEditorFocusGuard({
      doc: doc as unknown as Document,
      getInputHandler: () => handler,
    });

    doc.dispatchEvent(createEvent('compositionstart', textarea));
    doc.dispatchEvent(createEvent('pointerdown', pageTarget));
    // Subsequent mousedown in the same click must not double-blur.
    doc.dispatchEvent(createEvent('mousedown', pageTarget));

    expect(events).toEqual(['blur', 'focus']);
    expect(textarea.focus).toHaveBeenCalledWith({ preventScroll: true });
    dispose();
  });

  it('commits composition without stealing focus when clicking another input', () => {
    const doc = new FakeDoc();
    const textarea = new FakeNode({ tagName: 'textarea', ariaLabel: '문서 편집 입력' });
    const styleBar = new FakeNode({ id: 'style-bar' });
    const fontSizeInput = new FakeNode({ tagName: 'input', id: 'font-size', parent: styleBar });

    const dispose = installEditorFocusGuard({
      doc: doc as unknown as Document,
      getInputHandler: () => ({ isActive: () => true, textarea: textarea as unknown as HTMLElement }),
    });

    doc.dispatchEvent(createEvent('compositionstart', textarea));
    const down = createEvent('mousedown', fontSizeInput);
    doc.dispatchEvent(down);

    expect(textarea.blur).toHaveBeenCalledOnce();
    expect(textarea.focus).not.toHaveBeenCalled();
    expect(down.defaultPrevented).toBe(false);
    dispose();
  });

  it('prevents mousedown focus loss across non-editor chrome surfaces', () => {
    const doc = new FakeDoc();
    const dispose = installEditorFocusGuard({
      doc: doc as unknown as Document,
      getInputHandler: () => ({ isActive: () => true }),
    });

    const targets = [
      new FakeNode({ tagName: 'span', parent: new FakeNode({ id: 'menu-bar' }) }),
      new FakeNode({ tagName: 'div', id: 'icon-toolbar' }),
      new FakeNode({ tagName: 'div', id: 'style-bar' }),
      new FakeNode({ tagName: 'button', id: 'sb-zoom-in', parent: new FakeNode({ id: 'status-bar' }) }),
      new FakeNode({ tagName: 'span', id: 'sb-message', parent: new FakeNode({ id: 'status-bar' }) }),
      new FakeNode({ tagName: 'canvas', id: 'h-ruler' }),
      new FakeNode({ tagName: 'canvas', id: 'v-ruler' }),
      new FakeNode({ tagName: 'div', id: 'ruler-corner' }),
      new FakeNode({ tagName: 'div', classes: ['md-item'], parent: new FakeNode({ classes: ['context-menu'] }) }),
    ];

    for (const target of targets) {
      const event = createEvent('mousedown', target);
      doc.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }

    const scrollCanvas = new FakeNode({ tagName: 'canvas', parent: new FakeNode({ id: 'scroll-container' }) });
    const editorDown = createEvent('mousedown', scrollCanvas);
    doc.dispatchEvent(editorDown);
    expect(editorDown.defaultPrevented).toBe(false);

    dispose();
  });

  it('restores editor focus on requestEditorFocusRestore only when active and no modal is open', () => {
    const doc = new FakeDoc();
    const focus = vi.fn();
    let active = true;

    const dispose = installEditorFocusGuard({
      doc: doc as unknown as Document,
      getInputHandler: () => ({ isActive: () => active, focus }),
    });

    requestEditorFocusRestore(doc as unknown as Document);
    expect(focus).toHaveBeenCalledTimes(1);

    doc.modalOpen = true;
    requestEditorFocusRestore(doc as unknown as Document);
    expect(focus).toHaveBeenCalledTimes(1);

    doc.modalOpen = false;
    active = false;
    requestEditorFocusRestore(doc as unknown as Document);
    expect(focus).toHaveBeenCalledTimes(1);

    dispose();
    active = true;
    doc.dispatchEvent(createEvent(EDITOR_FOCUS_RESTORE_EVENT));
    expect(focus).toHaveBeenCalledTimes(1);
  });
});
