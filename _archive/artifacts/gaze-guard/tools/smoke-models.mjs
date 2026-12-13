import jpeg from 'jpeg-js';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fastModelConfig } from '../src/shared/model-config.ts';

// Human's browser bundle stubs Node's util module. Select TFJS's standard
// browser fetch/encoding platform, while passing real tensors (no fake canvas).
// This only adapts the test harness; extension runtime is a real Chrome document.
globalThis.window = { document: {}, location: { search: '' } };
globalThis.document = globalThis.window.document;
const { default: Human } = await import('../node_modules/@vladmandic/human/dist/human.esm.js');

// A model-level smoke test, not a claim of accuracy and not a browser E2E test.
const base = process.argv[2] || 'http://localhost:80/models/';
// Same config the extension detector uses, so this smoke test cannot drift from the shipped pipeline.
const human = new Human(fastModelConfig(base, base, 'cpu'));
await human.init();
await human.load();
const stats = human.models.stats();
assert.equal(stats.modelStats.filter(m => m.loaded).length, 2, 'Both localization models must load');
const decoded = jpeg.decode(await readFile(new URL('../public/images/illustrative-subject.jpg', import.meta.url)));
const { tf } = human;
const input = tf.tidy(() => tf.image.resizeBilinear(tf.cast(tf.slice(
  tf.tensor3d(decoded.data, [decoded.height, decoded.width, 4], 'int32'), [0,0,0],[-1,-1,3]), 'float32'), [512,384]));
const detection = await human.detect(input);
assert.ok(!detection.error, String(detection.error));
assert.ok(detection.face.length > 0, 'A face must be found in the non-explicit illustration fixture');
// The extension enables the body model only for its second stage, so the smoke test does the same.
const posed = await human.detect(input, { body: { enabled: true } });
assert.ok(posed.body.length > 0, 'A body must be found when the second stage asks for one');
const face = detection.face[0];
assert.ok(face.gender === 'female' || face.gender === 'male', 'faceres must classify the fixture face');
assert.ok(Number.isFinite(face.genderScore), 'faceres must return a margin');
console.log(JSON.stringify({localizationModels:stats.numLoadedModels,faces:detection.face.length,bodies:posed.body.length,
  gender:face.gender,margin:+(face.genderScore||0).toFixed(3),passed:true}));
