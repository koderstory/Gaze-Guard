import assert from 'node:assert/strict';
import { test } from 'node:test';
import { genderFromProbability } from '../extension/faceres.ts';

test('gender threshold sits at 0.5, the way faceres was trained', () => {
  assert.equal(genderFromProbability(0.4).gender, 'female');
  assert.equal(genderFromProbability(0.5).gender, 'female');
  assert.equal(genderFromProbability(0.51).gender, 'male');
});

test('margin is twice the distance from 50/50, truncated to two decimals', () => {
  // Measured live: 0.117 classified female, 0.67 classified male.
  assert.deepEqual(genderFromProbability(0.117), { gender: 'female', margin: 0.76 });
  assert.deepEqual(genderFromProbability(0.67), { gender: 'male', margin: 0.34 });
  assert.deepEqual(genderFromProbability(0.5), { gender: 'female', margin: 0 });
});

test('a saturated score caps at 0.99 instead of claiming certainty', () => {
  assert.deepEqual(genderFromProbability(0.001), { gender: 'female', margin: 0.99 });
  assert.deepEqual(genderFromProbability(0.999), { gender: 'male', margin: 0.99 });
  assert.deepEqual(genderFromProbability(1), { gender: 'male', margin: 0.99 });
  assert.deepEqual(genderFromProbability(0), { gender: 'female', margin: 0.99 });
});
