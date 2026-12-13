import jpeg from 'jpeg-js';
import { readFile } from 'node:fs/promises';
import { poseHeadBox } from '../src/shared/geometry.ts';

// Mirrors the extension's second stage for GG-01: when the face stage finds nothing, MoveNet locates bodies,
// each pose head area is cropped and classified on its own, and a body is only covered when that head is
// classifiable as female-appearing. Headless crops stay visible by the approved scope.
// Usage: node --import tsx tools/eval-pose.mjs <modelBaseUrl> <label>=<file.jpg> ...
globalThis.window = { document: {}, location: { search: '' } };
globalThis.document = globalThis.window.document;
const { default: Human } = await import('../node_modules/@vladmandic/human/dist/human.esm.js');

const [base, ...cases] = process.argv.slice(2);
const human = new Human({
  backend: 'cpu', modelBasePath: base, cacheModels: false, cacheSensitivity: 0, debug: false, async: false,
  warmup: 'none', filter: { enabled: false, return: false },
  face: { enabled: true, detector: { modelPath: 'blazeface.json', maxDetected: 12, minConfidence: 0.6, minSize: 16,
    rotation: false, return: false, skipFrames: 0, skipTime: 0 },
  mesh: { enabled: false }, iris: { enabled: false }, attention: { enabled: false },
  description: { enabled: true, modelPath: 'faceres.json', minConfidence: 0, skipFrames: 0, skipTime: 0 },
  emotion: { enabled: false }, antispoof: { enabled: false }, liveness: { enabled: false }, gear: { enabled: false } },
  body: { enabled: true, modelPath: 'movenet-multipose.json', maxDetected: 6, minConfidence: 0.3 },
  hand: { enabled: false }, object: { enabled: false }, gesture: { enabled: false }, segmentation: { enabled: false },
});
await human.init();
await human.load();
const { tf } = human;
const HEAD_CROP = 160;

for (const item of cases) {
  const [label, file] = item.split('=');
  const decoded = jpeg.decode(await readFile(file));
  const scale = Math.min(1, 384 / Math.max(decoded.width, decoded.height));
  const W = Math.round(decoded.width * scale), H = Math.round(decoded.height * scale);
  const input = tf.tidy(() => tf.image.resizeBilinear(tf.cast(tf.slice(
    tf.tensor3d(decoded.data, [decoded.height, decoded.width, 4], 'int32'), [0, 0, 0], [-1, -1, 3]), 'float32'), [H, W]));
  const t0 = performance.now();
  const faceStage = await human.detect(input);
  const faceMs = Math.round(performance.now() - t0);
  const meaningful = (faceStage.face ?? []).filter(face => (face.boxScore ?? face.score ?? 0) >= 0.6);
  const report = { faces: meaningful.length, faceMs, bodies: 0, heads: 0, female: 0, male: 0, bodyMs: 0, cropMs: 0 };
  if (!meaningful.length) {
    const bodyStart = performance.now();
    const posed = await human.detect(input, { face: { enabled: false }, body: { enabled: true } });
    report.bodyMs = Math.round(performance.now() - bodyStart);
    const cropStart = performance.now();
    report.bodies = (posed.body ?? []).length;
    for (const body of posed.body ?? []) {
      const points = (body.keypoints ?? []).map(keypoint => ({
        part: keypoint.part, x: keypoint.positionRaw[0], y: keypoint.positionRaw[1], score: keypoint.score,
      }));
      const head = poseHeadBox(points, W, H);
      if (!head) continue;
      report.heads++;
      const crop = tf.tidy(() => tf.image.cropAndResize(
        tf.expandDims(tf.div(input, 255), 0),
        [[head.y / H, head.x / W, (head.y + head.height) / H, (head.x + head.width) / W]], [0], [HEAD_CROP, HEAD_CROP]));
      const found = await human.detect(tf.squeeze(crop, [0]));
      report.cropMs = Math.round(performance.now() - cropStart);
      for (const face of found.face ?? []) {
        if ((face.boxScore ?? face.score ?? 0) < 0.6) continue;
        if (face.gender === 'female') report.female++;
        else if (face.gender === 'male') report.male++;
      }
      tf.dispose(crop);
    }
  }
  console.log(label, `${Math.round(performance.now() - t0)}ms`, JSON.stringify(report));
  tf.dispose(input);
}
