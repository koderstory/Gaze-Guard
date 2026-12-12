import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Offscreen documents only expose chrome.runtime in current Chrome. Touching another API there throws during
// module evaluation, so the message listener never registers and every analysis fails at runtime — the unit
// tests cannot see it, because they stub chrome.
test('the offscreen document talks to the background instead of chrome.storage', async () => {
  const offscreen = await readFile(new URL('../extension/offscreen.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(offscreen, /chrome\.storage/);
  assert.match(offscreen, /type: 'health'/);
  const background = await readFile(new URL('../extension/background.ts', import.meta.url), 'utf8');
  assert.match(background, /message\.type === 'health'/, 'the background must persist the health report');
});
