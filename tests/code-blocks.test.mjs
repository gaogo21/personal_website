import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderDocument } from '../dist/prose.js';
import { copyCode } from '../dist/code-blocks.js';

test('reading code frames retain whitespace, safe source text, line numbers and a copy icon', () => {
  const source = 'const html = "<script>alert(1)</script>";\n\treturn 1;\n';
  const html = renderDocument({ type: 'codeBlock', attrs: { language: 'javascript' }, content: [{ type: 'text', text: source }] });
  assert.match(html, /class="code-window reading-code"/);
  assert.match(html, /data-lines="3">1\n2\n3/);
  assert.match(html, /aria-label="复制代码"/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<select'));
  assert.match(html, /\n\treturn 1;\n<\/code>/);
});

test('copy uses the clipboard API with the unmodified source when available', async () => {
  let copied;
  await copyCode('a\n\tb\n', { defaultView: { navigator: { clipboard: { async writeText(value) { copied = value; } } } } });
  assert.equal(copied, 'a\n\tb\n');
});

test('HTTP or denied clipboard permission falls back to selection and restores focus', async () => {
  for (const available of [false, true]) {
    let copied, removed = false, focused = false, restored = false;
    const range = {};
    const selection = { rangeCount: 1, getRangeAt() { return { cloneRange: () => range }; }, removeAllRanges() {}, addRange(value) { restored = value === range; } };
    const input = { style: {}, focus() {}, select() { copied = this.value; }, remove() { removed = true; } };
    const doc = {
      getSelection: () => selection,
      activeElement: { focus() { focused = true; } },
      defaultView: { navigator: available ? { clipboard: { async writeText() { throw Error('Denied'); } } } : {}, scrollX: 10, scrollY: 20, scrollTo(x, y) { assert.equal(x, 10); assert.equal(y, 20); } },
      createElement: () => input,
      body: { append() {} },
      execCommand(command) { assert.equal(command, 'copy'); return true; },
    };
    await copyCode('raw\n  source\n', doc);
    assert.equal(copied, 'raw\n  source\n');
    assert.ok(removed && focused && restored);
    doc.execCommand = () => false;
    await assert.rejects(copyCode('failure', doc), /复制失败/);
  }
});
