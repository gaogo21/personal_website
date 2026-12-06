import assert from 'node:assert/strict';
import { test } from 'node:test';
import { webcrypto } from 'node:crypto';
import { randomUUID } from '../dist/admin/uuid.js';

test('browser UUID preserves native crypto receiver when available', () => {
  const api = { randomUUID() { assert.equal(this, api); return 'native-id'; } };
  assert.equal(randomUUID(api), 'native-id');
});

test('HTTP fallback sets UUID v4 version and variant using secure random bytes', () => {
  for (const byte of [0, 255]) {
    const api = { getRandomValues(buffer) { assert.equal(this, api); return buffer.fill(byte); } };
    assert.equal(randomUUID(api), byte ? 'ffffffff-ffff-4fff-bfff-ffffffffffff' : '00000000-0000-4000-8000-000000000000');
  }
  const api = { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) };
  const ids = new Set(Array.from({ length: 1000 }, () => randomUUID(api)));
  assert.equal(ids.size, 1000);
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('missing secure randomness fails explicitly', () => {
  assert.throws(() => randomUUID({}), /安全随机数/);
});
