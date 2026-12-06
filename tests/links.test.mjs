import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeHref, normalizeDocument } from '../server/contract.mjs';
import { renderDocument } from '../dist/prose.js';
import { openStore } from '../server/store.js';

test('article links accept HTTP, HTTPS, internal public paths and anchors', () => {
  for (const href of ['http://10.100.3.64:81/browse/FMS-33261', 'http://example.com/path?q=1', 'https://example.com/path', '/read/?article=debug', '#section'])
    assert.equal(safeHref(href), href);
  for (const href of ['javascript:alert(1)', 'data:text/html,hello', '//evil.example', 'http://name:secret@example.com/', '/admin/', '/api/admin/catalog', '/%61dmin/', 'http://example.com/%0a', 'http://example.com/\\evil'])
    assert.equal(safeHref(href), null, href);
});

test('renamed HTTP link survives server normalization, publication and reading rendering', () => {
  const href = 'http://10.100.3.64:81/browse/FMS-33261';
  const doc = normalizeDocument({ type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: '查看工单 FMS-33261', marks: [{ type: 'link', attrs: { href } }] },
  ] }] });
  const store = openStore(':memory:');
  try {
    store.saveArticle({ ...store.article('debug'), summary: '链接功能回归测试。', doc, action: 'publish' });
    const published = store.publicData().groups.flatMap(group => group.articles).find(article => article.id === 'debug');
    assert.equal(published.doc.content[0].content[0].marks[0].attrs.href, href);
    assert.equal(renderDocument(published.doc), `<p><a href="${href}">查看工单 FMS-33261</a></p>`);
  } finally { store.db.close(); }
});
