import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODAL_DIALOG_CLOSED_EVENT } from '@/upstream/ui';
import { openRecentDocumentsDialog } from './recent-documents-dialog';

class FakeNode {
  tagName: string;
  className = '';
  textContent = '';
  type = '';
  disabled = false;
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  children: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  private attrs = new Map<string, string>();
  private listeners = new Map<string, Array<(event: unknown) => void>>();

  constructor(tagName: string, private readonly doc: FakeDocument) {
    this.tagName = tagName.toUpperCase();
  }

  append(...nodes: FakeNode[]): void {
    for (const node of nodes) this.appendChild(node);
  }

  appendChild(node: FakeNode): FakeNode {
    node.parentNode = this;
    this.children.push(node);
    return node;
  }

  replaceChildren(...nodes: FakeNode[]): void {
    this.children = [];
    this.append(...nodes);
  }

  remove(): void {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  click(): void {
    for (const listener of this.listeners.get('click') ?? []) {
      listener({ target: this, preventDefault() {}, stopPropagation() {} });
    }
  }

  focus(): void {
    this.doc.activeElement = this;
  }

  querySelectorAll(selector: string): FakeNode[] {
    const className = selector.startsWith('.') ? selector.slice(1) : null;
    const matches: FakeNode[] = [];
    const visit = (node: FakeNode) => {
      for (const child of node.children) {
        if (className && child.className.split(/\s+/).includes(className)) {
          matches.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return matches;
  }
}

class FakeDocument {
  body: FakeNode;
  activeElement: FakeNode | null = null;
  dispatchedEvents: string[] = [];
  private listeners = new Map<string, Array<(event: unknown) => void>>();

  constructor() {
    this.body = new FakeNode('body', this);
  }

  createElement(tag: string): FakeNode {
    return new FakeNode(tag, this);
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(type, list.filter((item) => item !== listener));
  }

  dispatchEvent(event: { type: string }): boolean {
    this.dispatchedEvents.push(event.type);
    for (const listener of this.listeners.get(event.type) ?? []) {
      listener(event);
    }
    return true;
  }

  pressKey(key: string): void {
    for (const listener of [...(this.listeners.get('keydown') ?? [])]) {
      listener({ key, preventDefault: vi.fn(), stopPropagation: vi.fn() });
    }
  }
}

describe('openRecentDocumentsDialog', () => {
  const originalDocument = globalThis.document;
  const originalCustomEvent = globalThis.CustomEvent;
  let fakeDoc: FakeDocument;

  beforeEach(() => {
    fakeDoc = new FakeDocument();
    (globalThis as { document?: unknown }).document = fakeDoc;
    (globalThis as { CustomEvent?: unknown }).CustomEvent = class {
      constructor(public readonly type: string) {}
    };
  });

  afterEach(() => {
    (globalThis as { document?: unknown }).document = originalDocument;
    (globalThis as { CustomEvent?: unknown }).CustomEvent = originalCustomEvent;
  });

  it('closes without opening a document when Enter is pressed on the cancel button', async () => {
    const docs = [{ path: 'content://doc/1', fileName: 'report.hwp' }];
    const promise = openRecentDocumentsDialog(docs, { clearRecentDocuments: vi.fn() });

    const buttons = fakeDoc.body.querySelectorAll('.dialog-btn');
    const cancelBtn = buttons[buttons.length - 1];
    cancelBtn.focus();
    fakeDoc.pressKey('Enter');

    await expect(promise).resolves.toBeNull();
    expect(fakeDoc.dispatchedEvents).toContain(MODAL_DIALOG_CLOSED_EVENT);
  });

  it('triggers clearRecentDocuments when Enter is pressed on the clear button', async () => {
    const clearRecentDocuments = vi.fn().mockResolvedValue(undefined);
    const docs = [{ path: 'content://doc/1', fileName: 'report.hwp' }];
    const promise = openRecentDocumentsDialog(docs, { clearRecentDocuments });

    const clearBtn = fakeDoc.body.querySelectorAll('.recent-documents-clear')[0];
    clearBtn.focus();
    fakeDoc.pressKey('Enter');

    await expect(promise).resolves.toBeNull();
    expect(clearRecentDocuments).toHaveBeenCalledOnce();
  });

  it('opens the selected document when Enter is pressed on the default open button', async () => {
    const docs = [
      { path: 'content://doc/1', fileName: 'first.hwp' },
      { path: 'content://doc/2', fileName: 'second.hwp' },
    ];
    const promise = openRecentDocumentsDialog(docs, { clearRecentDocuments: vi.fn() });

    fakeDoc.pressKey('ArrowDown');
    fakeDoc.pressKey('Enter');

    await expect(promise).resolves.toEqual(docs[1]);
  });
});
