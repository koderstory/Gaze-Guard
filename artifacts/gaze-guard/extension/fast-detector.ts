import Human from '@vladmandic/human';
import type { Config, GraphModel, Tensor } from '@vladmandic/human';
import { clampRegion, type Region } from '../src/shared/geometry';
import type { ProtectionSettings } from '../src/shared/settings';
import type { ImageClassification } from './messages';

export interface FastDetectResult {
  classification: ImageClassification;
  keepBlurred: boolean;
  faces: number;
  femaleCount: number;
  maleCount: number;
  score?: number;
  backend: string;
  elapsedMs: number;
}

const MAX_DIM = 384;
const MIN_FACE_SCORE = 0.6;
let instance: Human | undefined;
let genderModel: GraphModel | undefined;
let loading: Promise<void> | undefined;
let queue: Promise<unknown> = Promise.resolve();

function suppressWebGpuProbe() {
  // Human unconditionally probes navigator.gpu.requestAdapter() during init,
  // which causes Chrome offscreen documents to log "No available adapters.".
  try {
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
      Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true });
    }
  } catch { /* ignore if non-configurable */ }
}

function fastModelConfig(modelBase: string, wasmBase: string, backend: 'wasm' | 'webgl' | 'cpu'): Partial<Config> {
  return {
    backend,
    modelBasePath: modelBase,
    wasmPath: wasmBase,
    wasmPlatformFetch: false,
    cacheModels: false,
    cacheSensitivity: 0,
    debug: false,
    async: false,
    warmup: 'none',
    filter: { enabled: false, return: false },
    face: {
      enabled: true,
      detector: {
        modelPath: 'blazeface.json',
        maxDetected: 12,
        minConfidence: 0.6,
        minSize: 16,
        rotation: false,
        return: false,
        skipFrames: 0,
        skipTime: 0,
      },
      mesh: { enabled: false },
      iris: { enabled: false },
      attention: { enabled: false },
      description: { enabled: false },
      emotion: { enabled: false },
      antispoof: { enabled: false },
      liveness: { enabled: false },
      gear: { enabled: false },
    },
    body: { enabled: false },
    hand: { enabled: false },
    object: { enabled: false },
    gesture: { enabled: false },
    segmentation: { enabled: false },
  };
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    promise.then(
      val => { clearTimeout(timer); resolve(val); },
      err => { clearTimeout(timer); reject(err); },
    );
  });
}

export function preloadFastModels(modelBase: string, wasmBase: string): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    suppressWebGpuProbe();
    // Prefer single-threaded WASM SIMD (fast and reliable in MV3 offscreen docs without worker deadlocks),
    // fall back to WebGL then CPU.
    for (const backend of ['wasm', 'webgl', 'cpu'] as const) {
      try {
        const candidate = new Human(fastModelConfig(modelBase, wasmBase, backend));
        if (backend === 'wasm') {
          // Disable multithreaded WASM before init() so TFJS loads tfjs-backend-wasm-simd.wasm
          // directly instead of trying to spawn a threaded worker script that hangs in offscreen.html.
          candidate.tf.env().set('WASM_HAS_MULTITHREAD_SUPPORT', false);
        }
        await withTimeout(candidate.init(), 4500, `${backend} init`);
        if (candidate.tf.getBackend() === backend) {
          instance = candidate;
          break;
        }
      } catch { /* try next backend */ }
    }
    if (!instance) {
      instance = new Human(fastModelConfig(modelBase, wasmBase, 'cpu'));
      await withTimeout(instance.init(), 4500, 'cpu init');
    }
    await withTimeout(instance.load(), 10000, 'model load');
    genderModel = await withTimeout(instance.tf.loadGraphModel(`${modelBase}gender.json`), 10000, 'gender load');
    if (!genderModel) throw new Error('Gender model failed to load.');
  })().catch(err => {
    loading = undefined;
    throw err;
  });
  return loading;
}

export function fastDetectBlob(
  blob: Blob,
  settings: ProtectionSettings,
  modelBase: string,
  wasmBase: string,
): Promise<FastDetectResult> {
  const task = queue.then(() => runDetect(blob, settings, modelBase, wasmBase));
  queue = task.catch(() => {});
  return task;
}

async function runDetect(
  blob: Blob,
  settings: ProtectionSettings,
  modelBase: string,
  wasmBase: string,
): Promise<FastDetectResult> {
  const start = performance.now();
  await preloadFastModels(modelBase, wasmBase);
  if (!instance || !genderModel) throw new Error('Detector unavailable');

  const bitmap = await createImageBitmap(blob);
  try {
    // Keep the original aspect ratio: squashing portrait Shorts thumbnails distorts faces.
    const scale = Math.min(1, MAX_DIM / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(bitmap, 0, 0, width, height);

    const backend = instance.tf.getBackend() || 'unknown';
    const detected = await instance.detect(canvas);
    if (detected.error) throw new Error(String(detected.error));

    if (!detected.face.length) {
      return {
        classification: 'no_human',
        keepBlurred: false,
        faces: 0,
        femaleCount: 0,
        maleCount: 0,
        backend,
        elapsedMs: Math.max(1, Math.round(performance.now() - start)),
      };
    }

    const { tf } = instance;
    let femaleCount = 0;
    let maleCount = 0;
    let bestFemale = 0;
    let bestMale = 0;
    let validFaces = 0;
    const pixels = tf.tidy(() => tf.expandDims(tf.div(tf.cast(tf.browser.fromPixels(canvas), 'float32'), 255), 0));
    try {
      for (const face of detected.face) {
        const [x, y, w, h] = face.box;
        // Expand BlazeFace's tight box by ~25% (shifted slightly upward) so gender.json sees
        // hair, forehead, hijab, and chin context instead of just the inner face.
        const padX = w * 0.22;
        const padY = h * 0.25;
        const head: Region = clampRegion(
          { x: x - padX, y: y - padY * 1.15, width: w + padX * 2, height: h + padY * 2 },
          width,
          height,
        );
        // Reject weak or tiny detections: round objects (balls, marbles, logos) score low on BlazeFace.
        if ((face.boxScore ?? face.score ?? 0) < MIN_FACE_SCORE || w < 16 || h < 16) continue;
        validFaces++;
        const input = tf.tidy(() => {
          // Human's slim TFJS build intentionally omits Tensor method chaining.
          const cropped = tf.image.cropAndResize(
            pixels as Parameters<typeof tf.image.cropAndResize>[0],
            [[head.y / height, head.x / width, (head.y + head.height) / height, (head.x + head.width) / width]],
            [0],
            [64, 64],
          );
          const gray = tf.sum(tf.mul(cropped, tf.tensor1d([0.2989, 0.587, 0.114])), 3, true);
          return tf.mul(tf.sub(gray, 0.5), 2);
        });
        let output: Tensor | Tensor[] | undefined;
        try {
          output = genderModel.execute(input) as Tensor | Tensor[];
          const scores = await (Array.isArray(output) ? output[0] : output).data();
          const female = Number(scores[0]);
          const male = Number(scores[1]);
          if (Number.isFinite(female) && Number.isFinite(male)) {
            if (female > bestFemale) bestFemale = female;
            if (male > bestMale) bestMale = male;
            if (female >= settings.confidence) femaleCount++;
            else if (male >= settings.confidence || (1 - female) >= settings.confidence) maleCount++;
          }
        } finally {
          tf.dispose(input);
          if (output) tf.dispose(output);
        }
      }
    } finally {
      tf.dispose(pixels);
    }

    const classification: ImageClassification = femaleCount > 0
      ? 'female_inside'
      : maleCount > 0
        ? 'male_inside'
        : validFaces > 0
          ? 'uncertain'
          : 'no_human';
    const rawScore = classification === 'female_inside'
      ? bestFemale
      : classification === 'male_inside'
        ? bestMale
        : Math.max(bestFemale, bestMale);

    return {
      classification,
      keepBlurred: femaleCount > 0,
      faces: validFaces,
      femaleCount,
      maleCount,
      score: Math.round(rawScore * 100),
      backend,
      elapsedMs: Math.max(1, Math.round(performance.now() - start)),
    };
  } finally {
    bitmap.close();
  }
}
