import jpeg from 'jpeg-js';
import { readFile } from 'node:fs/promises';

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
const gender = await human.tf.loadGraphModel(`${base}gender.json`);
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
  const faces = [];
  for (const face of det.face) {
    const [x, y, w, h] = face.box;
    const out = {};
    for (const [name, pad] of [['tight', 0], ['pad25', 0.25]]) {
      const px = w * pad * 0.88, py = h * pad;
      const x0 = Math.max(0, x - px), y0 = Math.max(0, y - py * 1.15);
      const x1 = Math.min(W, x + w + px), y1 = Math.min(H, y + h + py);
      const crop = tf.tidy(() => {
        const n = tf.expandDims(tf.div(input, 255), 0);
        const r = tf.image.cropAndResize(n, [[y0 / H, x0 / W, y1 / H, x1 / W]], [0], [64, 64]);
        return tf.mul(tf.sub(tf.sum(tf.mul(r, tf.tensor1d([.2989, .587, .114])), 3, true), .5), 2);
      });
      const pred = gender.execute(crop);
      out[name] = +(await pred.data())[0].toFixed(2);
      tf.dispose([crop, pred]);
    }
    faces.push({ faceres: `${face.gender}:${(face.genderScore ?? 0).toFixed(2)}`, score: +face.boxScore.toFixed(2), size: `${Math.round(w)}x${Math.round(h)}`, female: out });
  }
  console.log(label, ms + 'ms', JSON.stringify(faces));
  tf.dispose(input);
}
