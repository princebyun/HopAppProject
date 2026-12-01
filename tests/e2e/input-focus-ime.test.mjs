import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, before } from 'node:test';
import { findChromeBinary, launchCdpBrowser, sleep, startStudioDevServer } from './cdp-harness.mjs';

const repoRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const chromePath = findChromeBinary();
let server = null;
let browser = null;
let session = null;

async function resetNewDocument() {
  const prevGen = await session.evaluate(`window.__wasm.documentGeneration ?? 0`);
  await session.evaluate(`(window.__documentState?.markClean?.('e2e-reset'), window.__eventBus.emit('create-new-document'), true)`);
  await session.waitFor(`(window.__wasm?.documentGeneration ?? 0) > ${prevGen} && Boolean(window.__inputHandler?.isActive?.()) && window.__wasm?.pageCount > 0`);
  await sleep(150);
  await session.evaluate(`(window.__inputHandler.focus(), true)`);
}

async function getParagraphText(paraIdx = 0) {
  return session.evaluate(`(() => { const n = window.__wasm.getParagraphLength(0, ${paraIdx}); return n > 0 ? window.__wasm.getTextRange(0, ${paraIdx}, 0, n) : ''; })()`);
}

async function getActiveElementSummary() {
  return session.evaluate(`(() => { const el = document.activeElement; return { tag: el?.tagName ?? null, id: el?.id ?? '', ariaLabel: el?.getAttribute?.('aria-label') ?? null }; })()`);
}

async function getCaretScreenPoint() {
  return session.evaluate(`(() => { const c = document.querySelector('.caret'); if (!c) return null; const r = c.getBoundingClientRect(); return r.height > 0 ? { x: r.left + Math.max(1, r.width / 2), y: r.top + r.height / 2 } : null; })()`);
}

async function getElementCenter(selector) {
  return session.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, right: r.right }; })()`);
}

if (!chromePath) {
  test.skip('headless Chrome not found (set CHROME_PATH to run E2E input tests)', () => {});
} else {
  before(async () => {
    server = await startStudioDevServer(repoRoot);
    browser = await launchCdpBrowser(chromePath);
    session = browser.session;
    await session.send('Page.navigate', { url: server.url });
    await session.waitFor(`Boolean(window.__wasm && window.__eventBus && window.__inputHandler)`, 25000);
    await session.waitFor(`document.getElementById('sb-message')?.textContent?.length > 0`, 15000);
  });

  after(async () => {
    if (browser) await browser.close();
    if (server) await server.close();
  });

  test('IME composition commits before mouse click so subsequent input goes to the clicked position', async () => {
    await resetNewDocument();
    await session.insertText('ABCDEF');
    await sleep(60);

    // Measure caret after A vs end of line.
    await session.pressKey('Home', 'Home');
    await session.pressKey('ArrowRight', 'ArrowRight');
    const afterA = await getCaretScreenPoint();
    await session.pressKey('End', 'End');
    assert.ok(afterA, 'caret rect should be available');

    // Start composing Korean at end of line, then click between A and B.
    await session.imeSetComposition('한');
    await sleep(40);
    assert.equal(await getParagraphText(0), 'ABCDEF한');

    await session.clickAt(afterA.x, afterA.y);
    await sleep(60);
    await session.imeSetComposition('가');
    await session.insertText('가');
    await sleep(60);

    assert.equal(await getParagraphText(0), 'A가BCDEF한');
  });

  test('IME composition commits before mouse drag selection without losing text between ranges', async () => {
    await resetNewDocument();
    await session.insertText('1234567890');
    await sleep(60);

    await session.pressKey('Home', 'Home');
    await session.pressKey('ArrowRight', 'ArrowRight');
    await session.pressKey('ArrowRight', 'ArrowRight');
    const pos2 = await getCaretScreenPoint();
    await session.pressKey('ArrowRight', 'ArrowRight');
    await session.pressKey('ArrowRight', 'ArrowRight');
    const pos4 = await getCaretScreenPoint();
    await session.pressKey('End', 'End');
    assert.ok(pos2 && pos4, 'caret coordinates should be available');

    // Compose at the end, then drag-select '34' and type '가'.
    await session.imeSetComposition('끝');
    await sleep(40);
    await session.drag(pos2.x, pos2.y, pos4.x, pos4.y);
    await sleep(60);

    await session.imeSetComposition('가');
    await session.insertText('가');
    await sleep(60);

    // '끝' must remain preserved at the end; only '34' is replaced by '가'.
    assert.equal(await getParagraphText(0), '12가567890끝');
  });

  test('IME composition commits cleanly before synthetic touch/mousedown selection', async () => {
    await resetNewDocument();
    await session.insertText('Hello');
    await sleep(60);

    await session.pressKey('Home', 'Home');
    const pos0 = await getCaretScreenPoint();
    await session.pressKey('End', 'End');
    assert.ok(pos0);

    await session.imeSetComposition('테');
    await sleep(40);

    // Simulate mobile-touch-adapter dispatching synthetic mousedown at start of paragraph.
    await session.evaluate(`(() => {
      const container = document.getElementById('scroll-container');
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: ${pos0.x}, clientY: ${pos0.y}, button: 0 });
      const up = new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: ${pos0.x}, clientY: ${pos0.y}, button: 0 });
      container.dispatchEvent(down);
      document.dispatchEvent(up);
      return true;
    })()`);
    await sleep(60);

    await session.insertText('X');
    await sleep(60);
    assert.equal(await getParagraphText(0), 'XHello테');
  });

  test('IME composition commits cleanly before toolbar button click', async () => {
    await resetNewDocument();
    await session.insertText('Hi');
    await sleep(60);

    await session.imeSetComposition('글');
    await sleep(40);
    const boldBtn = await getElementCenter('#btn-bold');
    assert.ok(boldBtn);
    await session.clickAt(boldBtn.x, boldBtn.y);
    await sleep(60);

    await session.insertText('!');
    await sleep(60);
    assert.equal(await getParagraphText(0), 'Hi글!');
    const active = await getActiveElementSummary();
    assert.equal(active.ariaLabel, '문서 편집 입력');
  });

  test('clicking status bar controls, rulers, and toolbar empty spaces preserves editor focus and shortcuts', async () => {
    await resetNewDocument();
    await session.insertText('Base');
    await sleep(60);

    const targets = [
      '#sb-zoom-in',
      '#sb-zoom-out',
      '#sb-zoom-fit-width',
      '#sb-zoom-fit',
      '#sb-message',
      '#h-ruler',
      '#v-ruler',
    ];

    for (const selector of targets) {
      const pt = await getElementCenter(selector);
      assert.ok(pt, `missing element ${selector}`);
      await session.clickAt(pt.x, pt.y);
      await sleep(40);
      const active = await getActiveElementSummary();
      assert.equal(active.ariaLabel, '문서 편집 입력', `focus lost after clicking ${selector}: ${JSON.stringify(active)}`);
    }

    // Click empty area on the right side of #style-bar and #icon-toolbar.
    for (const barSelector of ['#style-bar', '#icon-toolbar', '#menu-bar']) {
      const rect = await getElementCenter(barSelector);
      assert.ok(rect, `missing bar ${barSelector}`);
      await session.clickAt(rect.right - 8, rect.y);
      await sleep(40);
      const active = await getActiveElementSummary();
      assert.equal(active.ariaLabel, '문서 편집 입력', `focus lost after clicking empty area of ${barSelector}: ${JSON.stringify(active)}`);
    }

    // Typing and Ctrl+Z must still work immediately.
    await session.insertText('!');
    await sleep(60);
    assert.equal(await getParagraphText(0), 'Base!');

    await session.pressKey('z', 'KeyZ', 2); // Ctrl+Z
    await sleep(80);
    assert.equal(await getParagraphText(0), 'Base');
  });

  test('right-click context menu cut keeps editor focus for immediate typing and undo', async () => {
    await resetNewDocument();
    await session.insertText('AlphaBeta');
    await sleep(60);

    // Select all and open context menu.
    await session.pressKey('a', 'KeyA', 2); // Ctrl+A
    await sleep(50);
    const caret = await getCaretScreenPoint();
    assert.ok(caret);
    await session.clickAt(caret.x, caret.y, 'right');
    await session.waitFor(`Boolean(document.querySelector('.context-menu .md-item[data-cmd="edit:cut"]'))`);

    const cutBtn = await getElementCenter('.context-menu .md-item[data-cmd="edit:cut"]');
    assert.ok(cutBtn);
    await session.clickAt(cutBtn.x, cutBtn.y);
    await sleep(120);

    const active = await getActiveElementSummary();
    assert.equal(active.ariaLabel, '문서 편집 입력', `focus lost after context menu cut: ${JSON.stringify(active)}`);

    await session.insertText('Z');
    await sleep(60);
    assert.equal(await getParagraphText(0), 'Z');
  });

  test('style and line-spacing custom selects restore editor focus and do not hijack ArrowDown', async () => {
    await resetNewDocument();
    await session.insertText('FirstLine');
    await session.pressKey('Enter', 'Enter');
    await session.insertText('SecondLine');
    await session.pressKey('ArrowUp', 'ArrowUp');
    await sleep(60);

    // Open #style-name custom select and pick the second option.
    const styleTrigger = await getElementCenter('.custom-select[data-select-id="style-name"] .custom-select-trigger');
    assert.ok(styleTrigger, 'style custom-select trigger should exist');
    await session.clickAt(styleTrigger.x, styleTrigger.y);
    await sleep(50);

    const secondOption = await getElementCenter('.custom-select[data-select-id="style-name"] .custom-select-option:nth-child(2)');
    assert.ok(secondOption, 'second style option should exist');
    await session.clickAt(secondOption.x, secondOption.y);
    await sleep(80);

    const selectedStyleAfterPick = await session.evaluate(`document.getElementById('style-name').value`);
    const activeAfterStyle = await getActiveElementSummary();
    assert.equal(activeAfterStyle.ariaLabel, '문서 편집 입력', `focus trapped after style select: ${JSON.stringify(activeAfterStyle)}`);

    // Pressing ArrowDown must move cursor to paragraph 1, NOT change paragraph 0's style!
    await session.pressKey('ArrowDown', 'ArrowDown');
    await sleep(60);
    const para0StyleAfterArrow = await session.evaluate(`String(window.__wasm.getStyleAt(0, 0).id)`);
    const cursorPara = await session.evaluate(`window.__inputHandler.getCursorPosition().paragraphIndex`);
    assert.equal(cursorPara, 1, 'ArrowDown should move cursor to second paragraph');
    assert.equal(para0StyleAfterArrow, selectedStyleAfterPick, 'ArrowDown must not mutate style select');

    // Typing after ArrowDown must insert into the second paragraph.
    await session.insertText('!');
    await sleep(60);
    assert.ok((await getParagraphText(1)).includes('!'), 'typing after style select should reach editor');

    // Also test opening #linespacing-select and dismissing with Escape keeps editor focus.
    const lsTrigger = await getElementCenter('.custom-select[data-select-id="linespacing-select"] .custom-select-trigger');
    assert.ok(lsTrigger);
    await session.clickAt(lsTrigger.x, lsTrigger.y);
    await sleep(50);
    await session.pressKey('Escape', 'Escape');
    await sleep(50);
    const activeAfterEscape = await getActiveElementSummary();
    assert.equal(activeAfterEscape.ariaLabel, '문서 편집 입력', `focus stolen after Escape: ${JSON.stringify(activeAfterEscape)}`);
  });
}
