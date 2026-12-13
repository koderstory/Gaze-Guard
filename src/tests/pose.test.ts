import { test } from 'node:test';
import assert from 'node:assert/strict';
import { poseHeadBox } from '../src/shared/geometry.ts';

const includes = (r: { x: number; y: number; width: number; height: number }, x: number, y: number) =>
  x >= r.x && y >= r.y && x <= r.x + r.width && y <= r.y + r.height;

test('a back view with visible head keypoints produces a square head box around them', () => {
  const points = [
    { part: 'nose', x: 0.50, y: 0.20, score: 0.6 },
    { part: 'leftEye', x: 0.48, y: 0.19, score: 0.5 },
    { part: 'rightEye', x: 0.52, y: 0.19, score: 0.5 },
    { part: 'leftEar', x: 0.46, y: 0.21, score: 0.4 },
    { part: 'rightEar', x: 0.54, y: 0.21, score: 0.4 },
  ];
  const box = poseHeadBox(points, 400, 300);
  assert.ok(box);
  assert.equal(Math.round(box.width), Math.round(box.height));
  for (const point of points) assert.ok(includes(box, point.x * 400, point.y * 300), point.part);
});

test('keypoints are matched by name, so out-of-order input still works', () => {
  const named = poseHeadBox([{ part: 'nose', x: 0.5, y: 0.5, score: 0.9 }], 200, 200);
  const unnamed = poseHeadBox([{ x: 0.5, y: 0.5, score: 0.9 }], 200, 200);
  assert.deepEqual(named, unnamed);
});

test('a headless or low-confidence pose has no head box, so it is left visible', () => {
  assert.equal(poseHeadBox([], 400, 300), null);
  assert.equal(poseHeadBox([{ part: 'nose', x: 0.5, y: 0.2, score: 0.1 }], 400, 300), null);
  assert.equal(poseHeadBox([{ part: 'leftShoulder', x: 0.4, y: 0.4, score: 0.9 },
    { part: 'rightShoulder', x: 0.6, y: 0.4, score: 0.9 }], 400, 300), null);
});

test('a head at the frame edge is clamped inside the image', () => {
  const box = poseHeadBox([{ part: 'nose', x: 0.02, y: 0.02, score: 0.9 }], 400, 300);
  assert.ok(box);
  assert.equal(box.x, 0);
  assert.equal(box.y, 0);
  assert.ok(box.x + box.width <= 400);
  assert.ok(box.y + box.height <= 300);
});
