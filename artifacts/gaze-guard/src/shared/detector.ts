import Human from '@vladmandic/human';
import type { GraphModel, Tensor } from '@vladmandic/human';
import { protectionRegions, clampRegion, type LocatedPerson, type Region } from './geometry';
import type { ProtectionSettings } from './settings';

export interface AnalysisResult {
  width: number;
  height: number;
  people: number;
  protectedPeople: number;
  uncertainPeople: number;
  elapsedMs: number;
  regions: Region[];
  warnings: string[];
}

let instance: Human | undefined;
let genderModel: GraphModel | undefined;
let loading: Promise<void> | undefined;
let assetBase = '';
let queue: Promise<unknown> = Promise.resolve();

async function loadModels(base: string, progress: (message: string) => void): Promise<void> {
  if (loading && base === assetBase) return loading;
  assetBase = base;
  loading = (async () => {
    progress('Loading private, on-device detection models…');
    const config = {
      backend: 'webgl' as const,
      modelBasePath: base,
      cacheModels: false,
      cacheSensitivity: 0,
      debug: false,
      async: false,
      warmup: 'none' as const,
      filter: { enabled: false, return: false },
      face: {
        enabled: true,
        detector: { modelPath: 'blazeface.json', maxDetected: 20, minConfidence: .45, minSize: 16, rotation: false, return: false, skipFrames: 0, skipTime: 0 },
        mesh: { enabled: false }, iris: { enabled: false }, attention: { enabled: false },
        description: { enabled: false }, emotion: { enabled: false },
        antispoof: { enabled: false }, liveness: { enabled: false }, gear: { enabled: false },
      },
      body: { enabled: true, modelPath: 'movenet-multipose.json', maxDetected: 6, minConfidence: .25, skipFrames: 0, skipTime: 0 },
      hand: { enabled: false }, object: { enabled: false },
      gesture: { enabled: false }, segmentation: { enabled: false },
    };
    instance = new Human(config);
    // CPU is deliberately the fallback: no remotely fetched WASM or executable code.
    try { await instance.init(); } catch {
      instance = new Human({ ...config, backend: 'cpu' });
      await instance.init();
    }
    await instance.load();
    genderModel = await instance.tf.loadGraphModel(`${base}gender.json`);
    if (!instance.models.loaded() || !genderModel) throw new Error('The local detection models did not load. Please reload and try again.');
    progress('Models ready. Detecting people…');
  })().catch(error => { loading = undefined; throw error; });
  return loading;
}

export function detectImage(source: HTMLImageElement | HTMLCanvasElement, settings: ProtectionSettings,
  modelBase: string, progress: (message: string) => void = () => {}): Promise<AnalysisResult> {
  // Human has temporal state: serialize still-image requests and disable every skip cache.
  const task = queue.then(() => analyze(source, settings, modelBase, progress));
  queue = task.catch(() => {});
  return task;
}

async function analyze(source: HTMLImageElement | HTMLCanvasElement, settings: ProtectionSettings,
  base: string, progress: (message: string) => void): Promise<AnalysisResult> {
  const start = performance.now();
  const originalWidth = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const originalHeight = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  if (!originalWidth || !originalHeight) throw new Error('This image has no readable pixels.');
  await loadModels(base, progress);
  if (!instance || !genderModel) throw new Error('Local detector is unavailable.');
  const scale = Math.min(1, 1024 / Math.max(originalWidth, originalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(originalWidth * scale));
  canvas.height = Math.max(1, Math.round(originalHeight * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Your browser cannot create an image analysis surface.');
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  context.getImageData(0, 0, 1, 1); // Fail clearly for tainted/cross-origin pixels.
  progress('Finding bodies and visible heads…');
  const detected = await instance.detect(canvas);
  if (detected.error) throw new Error(String(detected.error));
  const { tf } = instance;
  const faces: Array<{ head: Region; femaleScore: number | null }> = [];
  progress('Estimating appearance locally…');
  for (const face of detected.face) {
    const [x, y, width, height] = face.box;
    const head = clampRegion({ x, y, width, height }, canvas.width, canvas.height);
    if (head.width < 16 || head.height < 16) { faces.push({ head, femaleScore: null }); continue; }
    const input = tf.tidy(() => {
      const pixels = tf.browser.fromPixels(canvas).toFloat().div(255).expandDims(0);
      const cropped = tf.image.cropAndResize(pixels as Parameters<typeof tf.image.cropAndResize>[0],
        [[head.y / canvas.height, head.x / canvas.width, (head.y + head.height) / canvas.height,
          (head.x + head.width) / canvas.width]], [0], [64, 64]);
      const gray = cropped.mul(tf.tensor1d([.2989, .587, .114])).sum(3, true);
      return gray.sub(.5).mul(2);
    });
    let output: Tensor | Tensor[] | undefined;
    try {
      output = genderModel.execute(input) as Tensor | Tensor[];
      const scores = await (Array.isArray(output) ? output[0] : output).data();
      const female = Number(scores[0]);
      const male = Number(scores[1]);
      faces.push({ head, femaleScore: Number.isFinite(female) && Number.isFinite(male) ? female : null });
    } finally { tf.dispose(input); if (output) tf.dispose(output); }
  }
  const people: LocatedPerson[] = detected.body.map(body => {
    const [x, y, width, height] = body.box;
    const padding = Math.max(10, width * .15);
    return { body: clampRegion({ x: x - padding, y: y - padding, width: width + 2 * padding,
      height: height + 2 * padding }, canvas.width, canvas.height), head: null, femaleScore: null };
  });
  const matched = new Set<number>();
  const warnings: string[] = [];
  for (const face of faces) {
    const cx = face.head.x + face.head.width / 2, cy = face.head.y + face.head.height / 2;
    const candidates = people.map((p, i) => ({ p, i })).filter(({ p, i }) => !matched.has(i)
      && cx >= p.body.x && cx <= p.body.x + p.body.width
      && cy >= p.body.y && cy <= p.body.y + p.body.height * .65)
      .sort((a, b) => Math.abs(cx - (a.p.body.x + a.p.body.width / 2)) - Math.abs(cx - (b.p.body.x + b.p.body.width / 2)));
    if (candidates.length) {
      const { p, i } = candidates[0]; matched.add(i); p.head = face.head; p.femaleScore = face.femaleScore;
    } else {
      // A confidently classified face without a body must not leave a likely body exposed.
      // This intentionally over-covers down to the image edge; never extrapolate gender from clothing.
      const padding = face.head.width * 1.35;
      people.push({ head: face.head, femaleScore: face.femaleScore,
        body: clampRegion({ x: cx - padding, y: face.head.y, width: padding * 2,
          height: canvas.height - face.head.y }, canvas.width, canvas.height) });
      matched.add(people.length - 1);
      if (face.femaleScore !== null && face.femaleScore >= settings.confidence)
        warnings.push('A body could not be localized precisely; a wider region below its head was protected.');
    }
  }
  const protectedPeople = people.filter(p => p.femaleScore !== null && p.femaleScore >= settings.confidence).length;
  const uncertainPeople = people.filter(p => p.femaleScore === null
    || (p.femaleScore < settings.confidence && 1 - p.femaleScore < settings.confidence)).length;
  if (uncertainPeople) warnings.push('Uncertain or faceless people are left visible under your female-appearance-only rule.');
  if (detected.body.length >= 6 || detected.face.length >= 20) warnings.push('This crowded image may exceed the detector’s person limit.');
  const sx = originalWidth / canvas.width, sy = originalHeight / canvas.height;
  return { width: originalWidth, height: originalHeight, people: people.length, protectedPeople,
    uncertainPeople, elapsedMs: Math.round(performance.now() - start),
    regions: protectionRegions(people, settings.confidence, canvas.width, canvas.height)
      .map(r => ({ x: r.x * sx, y: r.y * sy, width: r.width * sx, height: r.height * sy })),
    warnings: [...new Set(warnings)] };
}

export function renderProtectedImage(source: HTMLImageElement | HTMLCanvasElement, result: AnalysisResult,
  settings: ProtectionSettings): HTMLCanvasElement {
  const output = document.createElement('canvas');
  const scale = Math.min(1, 2048 / Math.max(result.width, result.height));
  output.width = Math.max(1, Math.round(result.width * scale));
  output.height = Math.max(1, Math.round(result.height * scale));
  const ctx = output.getContext('2d');
  if (!ctx) throw new Error('Cannot create protected image.');
  ctx.drawImage(source, 0, 0, output.width, output.height);
  if (!settings.enabled || !result.regions.length) return output;
  // Construct one union clipping path. Do not restore heads after blurring other bodies.
  ctx.save();
  ctx.beginPath();
  for (const r of result.regions) ctx.rect(Math.floor(r.x * scale), Math.floor(r.y * scale),
    Math.ceil(r.width * scale) + 1, Math.ceil(r.height * scale) + 1);
  ctx.clip();
  if (settings.style === 'solid') {
    ctx.fillStyle = '#243d36'; ctx.fillRect(0, 0, output.width, output.height);
  } else {
    // A low-resolution mosaic beneath blur prevents fine details leaking on large images.
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.ceil(output.width / settings.blurStrength));
    small.height = Math.max(1, Math.ceil(output.height / settings.blurStrength));
    const sm = small.getContext('2d')!;
    sm.drawImage(source, 0, 0, small.width, small.height);
    ctx.imageSmoothingEnabled = true;
    ctx.filter = `blur(${Math.max(8, settings.blurStrength * .5)}px)`;
    ctx.drawImage(small, -20, -20, output.width + 40, output.height + 40);
    ctx.filter = 'none';
    ctx.fillStyle = 'rgba(36,61,54,.22)'; ctx.fillRect(0, 0, output.width, output.height);
  }
  ctx.restore();
  return output;
}
