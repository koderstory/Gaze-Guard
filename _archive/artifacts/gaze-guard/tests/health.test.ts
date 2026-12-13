import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeHealth } from '../src/shared/health.ts';

test('a ready detector names its backend', () => {
  assert.equal(describeHealth({ state: 'ready', backend: 'wasm' }), 'Detector: ready (wasm)');
  assert.equal(describeHealth({ state: 'ready' }), 'Detector: ready');
});

test('a loading detector says so', () => {
  assert.equal(describeHealth({ state: 'loading' }), 'Detector: loading models…');
});

test('a failed detector carries the reason instead of looking healthy', () => {
  assert.equal(describeHealth({ state: 'unavailable', error: 'wasm init timed out' }),
    'Detector: unavailable — wasm init timed out');
  assert.equal(describeHealth({ state: 'unavailable' }), 'Detector: unavailable');
});

test('missing or unknown health never reads as success', () => {
  for (const value of [undefined, null, {}, 'ready', 42, { state: 'other' }]) {
    const text = describeHealth(value);
    assert.match(text, /not started yet|status unknown/);
  }
});
