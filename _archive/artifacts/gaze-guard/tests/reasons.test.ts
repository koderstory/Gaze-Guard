import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explainError } from '../src/shared/reasons.ts';

test('each failure the extension reports gets its own plain-language reason', () => {
  assert.equal(explainError('Image exceeds the local analysis size limit.'), 'too large to scan');
  assert.equal(explainError('Local-network image addresses are not fetched.'), 'it is on your local network');
  assert.equal(explainError('Unsupported image address.'), 'its address is not an image');
  assert.equal(explainError('Queue full'), 'the scan queue is full');
  assert.equal(explainError('Scan timed out'), 'the scan timed out');
  assert.equal(explainError('Offscreen detector unavailable'), 'the detector is unavailable');
  assert.equal(explainError('Failed to fetch image'), 'the image server refused the request');
});

test('an empty or unknown reason still explains itself instead of saying Error', () => {
  assert.equal(explainError(undefined), 'the image could not be read');
  assert.equal(explainError(''), 'the image could not be read');
  assert.equal(explainError('boom'), 'the image could not be read');
});
