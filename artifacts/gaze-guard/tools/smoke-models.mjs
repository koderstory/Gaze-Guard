import jpeg from 'jpeg-js';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { modelConfig } from '../src/shared/model-config.ts';

// Human's browser bundle stubs Node's util module. Select TFJS's standard
// browser fetch/encoding platform, while passing real tensors (no fake canvas).
// This only adapts the test harness; extension runtime is a real Chrome document.
globalThis.window = { document: {}, location: { search: '' } };
globalThis.document = globalThis.window.document;
const { default: Human } = await import('../node_modules/@vladmandic/human/dist/human.esm.js');

// A model-level smoke test, not a claim of accuracy and not a browser E2E test.
const base = process.argv[2] || 'http://localhost:80/models/';
const human = new Human(modelConfig(base, 'cpu'));
await human.init();
await human.load();
const stats = human.models.stats();
assert.equal(stats.modelStats.filter(m => m.loaded).length, 2, 'Both localization models must load');
const gender = await human.tf.loadGraphModel(`${base}gender.json`);
const decoded = jpeg.decode(await readFile(new URL('../public/images/illustrative-subject.jpg', import.meta.url)));
const { tf } = human;
const input = tf.tidy(() => tf.image.resizeBilinear(tf.cast(tf.slice(
  tf.tensor3d(decoded.data, [decoded.height, decoded.width, 4], 'int32'), [0,0,0],[-1,-1,3]), 'float32'), [512,384]));
const detection = await human.detect(input);
assert.ok(!detection.error, String(detection.error));
assert.ok(detection.face.length > 0, 'A face must be found in the non-explicit illustration fixture');
assert.ok(detection.body.length > 0, 'A body must be found in the non-explicit illustration fixture');
const [x,y,w,h] = detection.face[0].box;
const crop = tf.tidy(() => {
  const normalized = tf.expandDims(tf.div(input,255),0);
  const resized = tf.image.cropAndResize(normalized, [[y/512,x/384,(y+h)/512,(x+w)/384]],[0],[64,64]);
  return tf.mul(tf.sub(tf.sum(tf.mul(resized,tf.tensor1d([.2989,.587,.114])),3,true),.5),2);
});
const prediction = gender.execute(crop);
const scores = Array.from(await prediction.data());
assert.equal(scores.length, 2);
assert.ok(scores.every(Number.isFinite));
assert.ok(scores[0] >= .65, 'Fixture must exercise the selected female-appearance threshold');
console.log(JSON.stringify({localizationModels:stats.numLoadedModels,faces:detection.face.length,bodies:detection.body.length,appearanceOutput:scores.map(s=>+s.toFixed(3)),passed:true}));
tf.dispose([input,crop,prediction]); gender.dispose();
