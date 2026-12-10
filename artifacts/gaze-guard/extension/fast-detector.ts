/// <reference types="chrome" />
import Human from '@vladmandic/human';
import type { Config } from '@vladmandic/human';
import { clampRegion, protectionRegions, type Region } from '../src/shared/geometry';
import { marginForConfidence, type ProtectionSettings } from '../src/shared/settings';
import type { ImageClassification, NormalizedRegion } from './messages';

export interface FastDetectResult {
  classification: ImageClassification;
  keepBlurred: boolean;
  faces: number;
  femaleCount: number;
  maleCount: number;
  /** Body-only mask rectangles normalized to 0-1, each with the head cut out. */
  regions: NormalizedRegion[];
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

/** Backend the live detector settled on, or undefined when models have not loaded. */
export function fastBackend(): string | undefined {
  return instance?.tf.getBackend() ?? undefined;
}
let loading: Promise<void> | undefined;
let queue: Promise<unknown> = Promise.resolve();
// Reused across scans: one canvas instead of one allocation per image.
let canvas: HTMLCanvasElement | undefined;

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
  natural?: { width: number; height: number },
): Promise<FastDetectResult> {
  const task = queue.then(() => runDetect(blob, settings, modelBase, wasmBase, natural));
  queue = task.catch(() => {});
  return task;
}

// Decode straight to the size the model needs instead of decoding a full-resolution original first.
function resizeHint(natural?: { width: number; height: number }): ImageBitmapOptions | undefined {
  if (!natural?.width || !natural.height) return undefined;
  const scale = Math.min(1, MAX_DIM / Math.max(natural.width, natural.height));
  if (scale === 1) return undefined;
  return {
    resizeWidth: Math.max(1, Math.round(natural.width * scale)),
    resizeHeight: Math.max(1, Math.round(natural.height * scale)),
    resizeQuality: 'low',
  };
}

async function runDetect(
  blob: Blob,
  settings: ProtectionSettings,
  modelBase: string,
  wasmBase: string,
  natural?: { width: number; height: number },
): Promise<FastDetectResult> {
  const start = performance.now();
  await preloadFastModels(modelBase, wasmBase);
  if (!instance) throw new Error('Detector unavailable');
  const femaleMargin = marginForConfidence(settings.confidence, FEMALE_MIN_MARGIN);

  const bitmap = await createImageBitmap(blob, resizeHint(natural));
  try {
    // Keep the original aspect ratio: squashing portrait Shorts thumbnails distorts faces.
    const scale = Math.min(1, MAX_DIM / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    canvas ??= document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    // No willReadFrequently: these pixels are only drawn and handed to the model, never read back.
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(bitmap, 0, 0, width, height);

    const backend = instance.tf.getBackend() || 'unknown';
    const upright = await instance.detect(canvas);
    // Profile and strongly rotated faces are missed by the upright pass. Retry once rotated, but only when the
    // upright pass found nothing at all, so ordinary images keep their latency and a clean image stays cheap.
    // tools/eval-fast.mjs mirrors this (TWOPASS=1); marbles and goalkeeper samples stay at zero faces either way.
    const detected = upright.face.length ? upright : await instance.detect(canvas, { face: { detector: { rotation: true } } });
    if (detected.error) throw new Error(String(detected.error));

    if (!detected.face.length) {
      return {
        classification: 'no_human',
        keepBlurred: false,
        faces: 0,
        femaleCount: 0,
        maleCount: 0,
        regions: [],
        backend,
        elapsedMs: Math.max(1, Math.round(performance.now() - start)),
      };
    }

    const heads: Array<{ head: Region; margin: number }> = [];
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
        if (margin >= femaleMargin) {
          femaleCount++;
          heads.push({ head: clampRegion({ x: face.box[0], y: face.box[1], width: w, height: h }, width, height), margin });
        }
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
      regions: bodyRegions(heads, femaleMargin, width, height),
      score: Math.round(rawScore * 100),
      backend,
      elapsedMs: Math.max(1, Math.round(performance.now() - start)),
    };
  } finally {
    bitmap.close();
  }
}

/**
 * Body rectangles below each confirmed face, with the head cut back out. This is the same widening the
 * lab uses when no body box can be localised: a rectangle that over-covers rather than leaving skin exposed.
 */
function bodyRegions(heads: Array<{ head: Region; margin: number }>, confidence: number,
  width: number, height: number): NormalizedRegion[] {
  const people = heads.map(({ head, margin }) => {
    const padding = head.width * 1.35;
    const centre = head.x + head.width / 2;
    return { femaleScore: margin, head, body: clampRegion({ x: centre - padding, y: head.y,
      width: padding * 2, height: height - head.y }, width, height) };
  });
  return protectionRegions(people, confidence, width, height)
    .map(r => ({ x: r.x / width, y: r.y / height, width: r.width / width, height: r.height / height }));
}
