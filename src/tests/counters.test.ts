import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeCounts, normalizeCounts } from '../src/shared/counters.ts';

test('counts keep only finite non-negative integers', () => {
  assert.deepEqual(normalizeCounts({ scanned: 4.6, covered: -2, failed: Number.NaN }),
    { scanned: 5, covered: 0, failed: 0 });
  assert.deepEqual(normalizeCounts({ scanned: 1e9 }), { scanned: 100_000, covered: 0, failed: 0 });
});

test('garbage never reports progress', () => {
  for (const value of [undefined, null, 'x', 7, {}]) {
    assert.deepEqual(normalizeCounts(value), { scanned: 0, covered: 0, failed: 0 });
    assert.equal(describeCounts(value), 'No images analysed on this page yet.');
  }
});

test('a page with work done reports each number', () => {
  assert.equal(describeCounts({ scanned: 12, covered: 3, failed: 1 }),
    '12 analysed · 3 covered · 1 unreadable on this page.');
});

test('a page where everything failed still reports the failures', () => {
  assert.equal(describeCounts({ scanned: 0, covered: 0, failed: 2 }),
    '0 analysed · 0 covered · 2 unreadable on this page.');
});
