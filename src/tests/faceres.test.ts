import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideGender, genderFromProbability } from '../extension/faceres.ts';

test('gender threshold sits at 0.5, the way faceres was trained', () => {
  assert.equal(genderFromProbability(0.4).gender, 'female');
  assert.equal(genderFromProbability(0.5).gender, 'female');
  assert.equal(genderFromProbability(0.51).gender, 'male');
});

test('margin is twice the distance from 50/50, truncated to two decimals', () => {
  // Measured live: 0.117 classified female, 0.67 classified male.
  assert.deepEqual(genderFromProbability(0.117), { gender: 'female', margin: 0.76, probability: 0.117 });
  assert.deepEqual(genderFromProbability(0.67), { gender: 'male', margin: 0.34, probability: 0.67 });
  assert.deepEqual(genderFromProbability(0.5), { gender: 'female', margin: 0, probability: 0.5 });
});

test('a saturated score caps at 0.99 instead of claiming certainty', () => {
  assert.deepEqual(genderFromProbability(0.001), { gender: 'female', margin: 0.99, probability: 0.001 });
  assert.deepEqual(genderFromProbability(0.999), { gender: 'male', margin: 0.99, probability: 0.999 });
});

test('one female-leaning crop is enough to cover a face', () => {
  // Measured on a portrait of a woman in sunglasses and a headscarf: every crop leaned male, but only just.
  const votes = [0.63, 0.67, 0.56].map(genderFromProbability);
  const decided = decideGender(votes);
  assert.equal(decided?.gender, 'female');
  // The margin has to clear the cover gate, otherwise a sympathetic crop would still be filtered out.
  assert.ok((decided?.margin ?? 0) >= 0.15);
});

test('a face reads male only when every crop leans male', () => {
  // Measured on male.jpg.
  const votes = [0.81, 0.885, 0.935].map(genderFromProbability);
  const decided = decideGender(votes);
  assert.equal(decided?.gender, 'male');
  assert.equal(decided?.probability, 0.935);
});

test('no crops means no verdict', () => {
  assert.equal(decideGender([]), null);
});
