import Human from '@vladmandic/human';
import type { Config } from '@vladmandic/human';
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
// Tuned on user-reported YouTube samples (see tools/eval-fast.mjs); females scored margins 0.25-0.92.
const FEMALE_MIN_MARGIN = 0.15;
const MALE_MIN_MARGIN = 0.02;
let instance: Human | undefined;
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
      // faceres (MIT, bundled with Human) gives far better in-the-wild gender estimates than the old 64px grayscale model.
      description: { enabled: true, modelPath: 'faceres.json', minConfidence: 0, skipFrames: 0, skipTime: 0 },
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
  _settings: ProtectionSettings,
  modelBase: string,
  wasmBase: string,
): Promise<FastDetectResult> {
  const start = performance.now();
  await preloadFastModels(modelBase, wasmBase);
  if (!instance) throw new Error('Detector unavailable');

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

    let femaleCount = 0;
    let maleCount = 0;
    let bestFemale = 0;
    let bestMale = 0;
    let validFaces = 0;
    for (const face of detected.face) {
      const [, , w, h] = face.box;
      // Reject weak or tiny detections: round objects (balls, marbles, logos) score low on BlazeFace.
      if ((face.boxScore ?? face.score ?? 0) < MIN_FACE_SCORE || w < 16 || h < 16) continue;
      validFaces++;
      // faceres genderScore is a 0..1 margin from 50/50; convert to a probability for the badge.
      const margin = Number(face.genderScore) || 0;
      const probability = 0.5 + margin / 2;
      if (face.gender === 'female') {
        bestFemale = Math.max(bestFemale, probability);
        if (margin >= FEMALE_MIN_MARGIN) femaleCount++;
      } else if (face.gender === 'male') {
        bestMale = Math.max(bestMale, probability);
        if (margin >= MALE_MIN_MARGIN) maleCount++;
      }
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
