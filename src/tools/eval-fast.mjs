import jpeg from 'jpeg-js';
import { readFile } from 'node:fs/promises';
import { FEMALE_MIN_MARGIN, MALE_MIN_MARGIN, MIN_FACE_SCORE } from '../src/shared/detection-thresholds.ts';

// Offline harness that mirrors extension/fast-detector.ts on the CPU backend so
// classification changes can be checked against real thumbnails before shipping.
// Usage: node tools/eval-fast.mjs <modelBaseUrl> <label>=<file.jpg> ...
// Knobs for evaluating a recall change before shipping it: ROTATION=1 MAX_FACES=32 MIN_SCORE=0.5
globalThis.window = { document: {}, location: { search: '' } };
globalThis.document = globalThis.window.document;
const { default: Human } = await import('../node_modules/@vladmandic/human/dist/human.esm.js');

const [base, ...cases] = process.argv.slice(2);
const rotation = process.env.ROTATION === '1';
const maxDetected = Number(process.env.MAX_FACES ?? 12);
const minConfidence = Number(process.env.MIN_SCORE ?? 0.6);
const maxDim = Number(process.env.MAX_DIM ?? 384);
const twoPass = process.env.TWOPASS === '1';
const human = new Human({
  backend: 'cpu', modelBasePath: base, cacheModels: false, cacheSensitivity: 0, debug: false, async: false,
  warmup: 'none', filter: { enabled: false, return: false },
  face: { enabled: true, detector: { modelPath: 'blazeface.json', maxDetected, minConfidence, minSize: 16,
    rotation, return: false, skipFrames: 0, skipTime: 0 },
  mesh: { enabled: process.env.MESH === '1' }, iris: { enabled: false }, attention: { enabled: false }, description: { enabled: true, modelPath: 'faceres.json', minConfidence: 0, skipFrames: 0, skipTime: 0 },
  emotion: { enabled: false }, antispoof: { enabled: false }, liveness: { enabled: false }, gear: { enabled: false } },
  body: { enabled: false }, hand: { enabled: false }, object: { enabled: false }, gesture: { enabled: false },
  segmentation: { enabled: false },
});
await human.init();
await human.load();
const { tf } = human;

console.log(`settings rotation=${rotation} maxFaces=${maxDetected} minScore=${minConfidence} maxDim=${maxDim}`);
for (const item of cases) {
  const [label, file] = item.split('=');
  const decoded = jpeg.decode(await readFile(file));
  const scale = Math.min(1, maxDim / Math.max(decoded.width, decoded.height));
  const W = Math.round(decoded.width * scale), H = Math.round(decoded.height * scale);
  const input = tf.tidy(() => tf.image.resizeBilinear(tf.cast(tf.slice(
    tf.tensor3d(decoded.data, [decoded.height, decoded.width, 4], 'int32'), [0, 0, 0], [-1, -1, 3]), 'float32'), [H, W]));
  const t0 = performance.now();
  let det = await human.detect(input);
  if (twoPass && !det.face.length) det = await human.detect(input, { face: { detector: { rotation: true } } });
  const ms = Math.round(performance.now() - t0);
  // faceres is the shipped classifier, so its own gender and margin are reported instead of a separate
  // gender.json pass: tuning here now measures the model the extension actually runs.
  const faces = [];
  let female = 0, male = 0, bestFemale = 0, bestMale = 0;
  for (const face of det.face) {
    const [x, y, w, h] = face.box;
    const score = face.boxScore ?? face.score ?? 0;
    if (score < MIN_FACE_SCORE || w < 16 || h < 16) continue;
    const margin = Number(face.genderScore) || 0;
    const probability = 0.5 + margin / 2;
    if (face.gender === 'female' && margin >= FEMALE_MIN_MARGIN) { female++; bestFemale = Math.max(bestFemale, probability); }
    else if (face.gender === 'male' && margin >= MALE_MIN_MARGIN) { male++; bestMale = Math.max(bestMale, probability); }
    faces.push({ box: [x, y, w, h].map(Math.round), score: +score.toFixed(2), gender: face.gender,
      margin: +margin.toFixed(2), probability: +probability.toFixed(2) });
  }
  const classification = female ? 'female_inside' : male ? 'male_inside' : faces.length ? 'uncertain' : 'no_human';
  console.log(label, ms + 'ms', classification, `female=${female}`, `male=${male}`, JSON.stringify(faces));
  tf.dispose(input);
}
