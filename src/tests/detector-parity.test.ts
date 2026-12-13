import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// GG-03: the lab must judge an image exactly as the extension does. A source guard keeps a second
// pipeline from creeping back in, since a model-level test cannot run here.
test('the lab detector delegates to the extension detector', async () => {
  const source = await readFile(new URL('../src/shared/detector.ts', import.meta.url), 'utf8');
  assert.match(source, /fastDetectBlob/);
  assert.doesNotMatch(source, /gender\.json/);
  assert.doesNotMatch(source, /new Human\(/);
  const smoke = await readFile(new URL('../tools/smoke-models.mjs', import.meta.url), 'utf8');
  assert.match(smoke, /fastModelConfig/, 'the model smoke test must use the shipped config');
});
