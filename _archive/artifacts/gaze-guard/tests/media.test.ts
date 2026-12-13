import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAnimatedImage } from '../src/shared/media.ts';

test('animated formats are recognised, query strings and hashes ignored', () => {
  for (const source of ['https://x.test/a.gif', 'https://x.test/a.webp?w=200', 'https://x.test/a.apng#t',
    'https://x.test/b.AVIF', 'data:image/gif;base64,AAA']) {
    assert.equal(isAnimatedImage(source), source.includes('data:') ? false : true, source);
  }
});

test('still images and page urls are not treated as animation', () => {
  for (const source of ['https://x.test/a.jpg', 'https://x.test/a.png?v=2', 'https://x.test/page']) {
    assert.equal(isAnimatedImage(source), false);
  }
});
