import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readingHref, resolveReading } from '../dist/reading-state.js';

const chapters = [{ id: 'study' }, { id: 'reading' }];
const groups = [
  { id: 'programming', chapter: 'study', articles: [{ id: 'debug', title: '调试' }] },
  { id: 'book', chapter: 'reading', articles: [] },
];

test('article deep links resolve their actual parent even with stale chapter and group parameters', () => {
  const selected = resolveReading(groups, chapters, new URLSearchParams('article=debug&group=book&chapter=reading'));
  assert.equal(selected.chapter, 'study');
  assert.equal(selected.group.id, 'programming');
  assert.equal(selected.article.id, 'debug');
  assert.equal(readingHref({ article: selected.article.id }), '/read/?article=debug');
});

test('empty directories and theme overview remain navigable without picking an unrelated article', () => {
  const book = resolveReading(groups, chapters, new URLSearchParams('group=book'));
  assert.equal(book.chapter, 'reading');
  assert.equal(book.group.id, 'book');
  assert.equal(book.article, undefined);
  assert.deepEqual(resolveReading(groups, chapters, new URLSearchParams('chapter=reading')), { chapter: 'reading' });
  assert.deepEqual(resolveReading(groups, chapters, new URLSearchParams()), { chapter: 'study' });
});

test('unavailable articles and directories show an error instead of unrelated content', () => {
  for (const query of ['article=withdrawn', 'group=deleted', 'chapter=missing']) {
    const result = resolveReading(groups, chapters, new URLSearchParams(query));
    assert.ok(result.error);
    assert.equal(result.article, undefined);
  }
  assert.equal(readingHref({ group: 'a & b' }), '/read/?group=a+%26+b');
});
