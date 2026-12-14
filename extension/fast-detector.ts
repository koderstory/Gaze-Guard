/// <reference types="chrome" />
import Human from '@vladmandic/human';
import type { BodyResult } from '@vladmandic/human';
import { clampRegion, poseHeadBox, protectionRegions, type PosePoint, type Region } from './shared/geometry';
import { FEMALE_MIN_MARGIN, MALE_MIN_MARGIN, MIN_FACE_SCORE } from './shared/detection-thresholds';
import { fastModelConfig } from './shared/model-config';
import { marginForConfidence, type ProtectionSettings } from './shared/settings';
import type { ImageClassification, NormalizedRegion } from './messages';
import { startYunet, yunetFaces, yunetReady, type YunetFace } from './yunet';
import { asFaceresRuntime, decideGender, faceGender, faceresReady, startFaceres, type FaceGender } from './faceres';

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
    // YuNet is the face detector; Human stays for faceres gender on the crop. If the ONNX runtime cannot start,
    // detection falls back to the Human detector rather than failing.
    try {
      await withTimeout(startYunet(chrome.runtime.getURL('models/yunet.onnx'), chrome.runtime.getURL('ort/')),
        20000, 'yunet load');
    } catch { /* keep the Human detector */ }
    try {
      // faceres alone, without Human's detector: the classifier is deterministic, the detector is not.
      await withTimeout(startFaceres(asFaceresRuntime(instance.tf as object),
        chrome.runtime.getURL('models/faceres.json')), 15000, 'faceres load');
    } catch { /* fall back to Human for gender */ }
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

// A face needs roughly 30 px to be seen, and a 384 px pass over a wide banner leaves about 10. Wide images are
// therefore decoded large enough for a horizontal tile pass, which is what recovers small people in hero shots.
const WIDE_ASPECT = 1.8;
// Tiles run larger than the whole-image pass: a face in a hero banner needs the extra pixels.
const TILE_DIM = MAX_DIM;
const MAX_TILES = 3;

function tileCount(width: number, height: number): number {
  if (!width || !height || width < 900) return 0;
  const aspect = width / height;
  if (aspect < WIDE_ASPECT) return 0;
  // Enough tiles that each one is roughly portrait: a 3350 px panorama split three ways is still 1117 px wide,
  // which leaves a face at 20 px and defeats the purpose.
  // Every extra tile is another full inference in a serialised queue, so three is the latency ceiling.
  return Math.min(MAX_TILES, Math.max(2, Math.round(aspect * 1.5)));
}

// Decode straight to the size the model needs instead of decoding a full-resolution original first.
function resizeHint(natural?: { width: number; height: number }, budget = MAX_DIM): ImageBitmapOptions | undefined {
  if (!natural?.width || !natural.height) return undefined;
  const scale = Math.min(1, budget / Math.max(natural.width, natural.height));
  if (scale === 1) return undefined;
  return {
    resizeWidth: Math.max(1, Math.round(natural.width * scale)),
    resizeHeight: Math.max(1, Math.round(natural.height * scale)),
    resizeQuality: 'high',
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

  // Always decode near the natural size. Decoding straight to 384 px at low quality lost the faces this detector
  // is graded on, and whether the async natural-size probe had resolved decided the verdict: same image, two
  // answers. 4096 px bounds the bitmap at ~64 MB.
  const bitmap = await createImageBitmap(blob, resizeHint(natural, 4096));
  try {
    // Keep the original aspect ratio: squashing portrait Shorts thumbnails distorts faces.
    const scale = Math.min(1, MAX_DIM / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    canvas ??= document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    // TensorFlow.js reads this canvas back with getImageData on every detect() call, so keep it CPU-backed.
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(bitmap, 0, 0, width, height);

    const backend = instance.tf.getBackend() || 'unknown';
    if (yunetReady()) {
      const yunet = await yunetScoredFaces(bitmap, width, height);
      if (yunet.length) return summary(yunet, width, height, femaleMargin, backend, start);
    }
    const upright = await instance.detect(canvas);
    // Profile and strongly rotated faces are missed by the upright pass. Retry once rotated, but only when the
    // upright pass found nothing at all, so ordinary images keep their latency and a clean image stays cheap.
    // tools/eval-fast.mjs mirrors this (TWOPASS=1); marbles and goalkeeper samples stay at zero faces either way.
    const detected = upright.face.length ? upright : await instance.detect(canvas, { face: { detector: { rotation: true } } });
    if (detected.error) throw new Error(String(detected.error));

    // Small people in wide photos: each tile gets the full 384 px, so a face keeps enough pixels to be seen.
    // A weak whole-image detection ("something roundish") must not block the tile pass, so gate on usable faces.
    const usable = detected.face.some(face => isUsable(face.boxScore ?? face.score ?? 0, face.box[2], face.box[3]));
    const faces: ScoredFace[] = usable || performance.now() - start >= SECOND_STAGE_BUDGET_MS
      ? detected.face
      : await classifyWideTiles(bitmap, tileCount(bitmap.width, bitmap.height), femaleMargin, width, height);

    if (!faces.length && performance.now() - start < SECOND_STAGE_BUDGET_MS) {
      // Second stage: no face means a back view, an occluded head or a torso-only crop. MoveNet finds the body,
      // the pose head area is cropped and classified at full crop resolution, so no threshold is lowered.
      // Skipped when the first pass was already slow: the content script gives up at 10 s and a cover that
      // arrives after that is worse than none.
      const posed = await instance.detect(canvas, { face: { enabled: false }, body: { enabled: true } });
      if (posed.error) throw new Error(String(posed.error));
      const posedResult = await classifyPosedHeads(posed.body ?? [], canvas, width, height, femaleMargin);
      if (!posedResult.validFaces) {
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
      const posedClassification = classifyCounts(posedResult.femaleCount, posedResult.maleCount, posedResult.validFaces);
      return {
        classification: posedClassification,
        keepBlurred: posedResult.femaleCount > 0,
        faces: posedResult.validFaces,
        femaleCount: posedResult.femaleCount,
        maleCount: posedResult.maleCount,
        regions: bodyRegions(posedResult.heads, femaleMargin, width, height),
        score: Math.round(bestScore(posedClassification, posedResult.bestFemale, posedResult.bestMale) * 100),
        backend,
        elapsedMs: Math.max(1, Math.round(performance.now() - start)),
      };
    }

    return summary(faces, width, height, femaleMargin, backend, start);
  } finally {
    bitmap.close();
  }
}

/** Weak or tiny detections are noise: round objects (balls, marbles, logos) score low on BlazeFace. */
function isUsable(score: number, width: number, height: number): boolean {
  return score >= MIN_FACE_SCORE && width >= 16 && height >= 16;
}

function classifyCounts(femaleCount: number, maleCount: number, validFaces: number): ImageClassification {
  if (femaleCount > 0) return 'female_inside';
  if (maleCount > 0) return 'male_inside';
  return validFaces > 0 ? 'uncertain' : 'no_human';
}

function bestScore(classification: ImageClassification, bestFemale: number, bestMale: number): number {
  if (classification === 'female_inside') return bestFemale;
  if (classification === 'male_inside') return bestMale;
  return Math.max(bestFemale, bestMale);
}

type ScoredFace = { box: [number, number, number, number]; score?: number; boxScore?: number;
  gender?: string; genderScore?: number;
  /** Tile faces already passed the score and size gate in tile pixels; the grid-space box is smaller. */
  verified?: boolean };

/**
 * Run the face stage over horizontal tiles of a wide image and map the boxes back into the analysis grid.
 * Stops at the first tile that yields a usable face: the badge only needs one woman, and scans are timed.
 */
async function classifyWideTiles(
  bitmap: ImageBitmap,
  tiles: number,
  femaleMargin: number,
  width: number,
  height: number,
): Promise<ScoredFace[]> {
  if (!tiles) return [];
  const tileWidth = bitmap.width / tiles;
  const scale = Math.min(1, TILE_DIM / Math.max(tileWidth, bitmap.height));
  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = Math.max(1, Math.round(tileWidth * scale));
  tileCanvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = tileCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas unavailable');
  const found: ScoredFace[] = [];
  const deadline = performance.now() + SECOND_STAGE_BUDGET_MS;
  for (let i = 0; i < tiles; i++) {
    if (performance.now() > deadline) break;
    ctx.drawImage(bitmap, i * tileWidth, 0, tileWidth, bitmap.height,
      0, 0, tileCanvas.width, tileCanvas.height);
    const result = await instance!.detect(tileCanvas);
    if (result.error) throw new Error(String(result.error));
    const usable = (result.face ?? []).filter(face =>
      isUsable(face.boxScore ?? face.score ?? 0, face.box[2], face.box[3]));
    for (const face of usable) {
      // Tile canvas pixels -> analysis grid pixels, so the region maths downstream is unchanged.
      const mx = width / bitmap.width / scale, my = height / bitmap.height / scale;
      const mapX = (x: number) => (i * tileWidth + x / scale) * (width / bitmap.width);
      const mapY = (y: number) => y / scale * (height / bitmap.height);
      found.push({
        box: [mapX(face.box[0]), mapY(face.box[1]), face.box[2] * mx, face.box[3] * my],
        boxScore: face.boxScore, score: face.score, gender: face.gender, genderScore: face.genderScore,
        verified: true,
      });
    }
    if (found.some(face => face.gender === 'female' && (Number(face.genderScore) || 0) >= femaleMargin)) break;
  }
  return found;
}

// Leave room for one more pass inside the content script's 10 s budget.
const SECOND_STAGE_BUDGET_MS = 4_000;
const MAX_POSE_BODIES = 3;
const HEAD_CROP = 160;
let headCanvas: HTMLCanvasElement | undefined;

/** Crop a pose head area and classify that crop, which is where the extra resolution comes from. */
async function classifyPosedHeads(
  bodies: BodyResult[],
  source: HTMLCanvasElement,
  width: number,
  height: number,
  femaleMargin: number,
) {
  const heads: Array<{ head: Region; margin: number }> = [];
  let femaleCount = 0, maleCount = 0, bestFemale = 0, bestMale = 0, validFaces = 0, seen = 0;
  for (const body of bodies) {
    if (seen >= MAX_POSE_BODIES) break;
    const points: PosePoint[] = (body.keypoints ?? []).map(keypoint => ({
      // position is already in canvas pixels; poseHeadBox expects 0-1 and multiplied the box out of frame.
      part: keypoint.part, x: keypoint.positionRaw[0], y: keypoint.positionRaw[1], score: keypoint.score,
    }));
    const head = poseHeadBox(points, width, height);
    // Headless or cropped at the neck: no appearance estimate, so the approved scope leaves it visible.
    if (!head) continue;
    seen++;
    headCanvas ??= document.createElement('canvas');
    headCanvas.width = HEAD_CROP;
    headCanvas.height = HEAD_CROP;
    const ctx = headCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(source, head.x, head.y, head.width, head.height, 0, 0, HEAD_CROP, HEAD_CROP);
    const result = await instance!.detect(headCanvas);
    for (const face of result.face ?? []) {
      const [, , w, h] = face.box;
      if ((face.boxScore ?? face.score ?? 0) < MIN_FACE_SCORE || w < 16 || h < 16) continue;
      validFaces++;
      const margin = Number(face.genderScore) || 0;
      const probability = 0.5 + margin / 2;
      if (face.gender === 'female') {
        bestFemale = Math.max(bestFemale, probability);
        if (margin >= femaleMargin) { femaleCount++; heads.push({ head, margin }); break; }
      } else if (face.gender === 'male') {
        bestMale = Math.max(bestMale, probability);
        if (margin >= MALE_MIN_MARGIN) maleCount++;
      }
    }
  }
  return { heads, femaleCount, maleCount, bestFemale, bestMale, validFaces };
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

/** Turn scored faces into the response shape, with one protection region per covered woman. */
function summary(
  faces: ScoredFace[],
  width: number,
  height: number,
  femaleMargin: number,
  backend: string,
  start: number,
): FastDetectResult {
  const heads: Array<{ head: Region; margin: number }> = [];
  let femaleCount = 0;
  let maleCount = 0;
  let bestFemale = 0;
  let bestMale = 0;
  let validFaces = 0;
  for (const face of faces) {
    const [, , w, h] = face.box;
    // Reject weak or tiny detections: round objects (balls, marbles, logos) score low on BlazeFace.
    if (!face.verified && ((face.boxScore ?? face.score ?? 0) < MIN_FACE_SCORE || w < 16 || h < 16)) continue;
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

  const classification = classifyCounts(femaleCount, maleCount, validFaces);
  const rawScore = bestScore(classification, bestFemale, bestMale);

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
}

const FACE_CROP = 224;

/** Human-based gender for one crop, used only when faceres could not be loaded. */
async function humanGender(crop: HTMLCanvasElement): Promise<FaceGender | null> {
  const result = await instance!.detect(crop);
  const best = (result.face ?? [])
    .filter(item => (item.boxScore ?? item.score ?? 0) >= MIN_FACE_SCORE)
    .sort((a, b) => (b.boxScore ?? b.score ?? 0) - (a.boxScore ?? a.score ?? 0))[0];
  if (!best || (best.gender !== 'female' && best.gender !== 'male')) return null;
  const margin = Number(best.genderScore) || 0;
  const probability = best.gender === 'female' ? 0.5 - margin / 2 : 0.5 + margin / 2;
  return { gender: best.gender, margin, probability };
}
let faceCanvas: HTMLCanvasElement | undefined;

/** Framings faceres is asked about the same face. Sunglasses, headscarves and low angles flip a single crop. */
const FACE_ZOOMS = [1.1, 1.6, 2.4];

/**
 * Female-first over the framings: the single most female-leaning crop decides, so one sympathetic framing is
 * enough to cover and a face only reads male when every framing leans that way.
 */
async function voteGender(bitmap: ImageBitmap, face: YunetFace): Promise<FaceGender | null> {
  faceCanvas ??= document.createElement('canvas');
  faceCanvas.width = FACE_CROP;
  faceCanvas.height = FACE_CROP;
  const ctx = faceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const centreX = face.x + face.width / 2;
  const centreY = face.y + face.height / 2;
  const votes: FaceGender[] = [];
  for (const zoom of FACE_ZOOMS) {
    const side = Math.max(face.width, face.height) * zoom;
    const sx = Math.max(0, Math.round(centreX - side / 2));
    const sy = Math.max(0, Math.round(centreY - side / 2));
    const sw = Math.min(bitmap.width - sx, Math.round(side));
    const sh = Math.min(bitmap.height - sy, Math.round(side));
    if (sw < 8 || sh < 8) continue;
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, FACE_CROP, FACE_CROP);
    // faceres unavailable: fall back to Human on the same crop rather than reporting no gender at all.
    const vote = faceresReady() ? await faceGender(faceCanvas) : await humanGender(faceCanvas);
    if (vote) votes.push(vote);
  }
  return decideGender(votes);
}

/** Score YuNet boxes that are already in bitmap pixels. */
async function scoreFaces(bitmap: ImageBitmap, faces: YunetFace[], width: number, height: number): Promise<ScoredFace[]> {
  const scaleX = width / bitmap.width, scaleY = height / bitmap.height;
  const scored: ScoredFace[] = [];
  for (const face of faces) {
    // YuNet returns specks on busy textures (measured 7x9 and 8x9 px in a crowded photo). Verified faces skip the
    // grid-space size gate, so they are gated here in natural pixels instead; a real face is far larger.
    if (face.width < MIN_FACE_PIXELS || face.height < MIN_FACE_PIXELS) continue;
    const gender = await voteGender(bitmap, face);
    scored.push({
      // verified: YuNet already applied the score gate in natural pixels, so the grid-space size check is moot.
      box: [face.x * scaleX, face.y * scaleY, face.width * scaleX, face.height * scaleY],
      verified: true,
      boxScore: face.score,
      gender: gender?.gender,
      genderScore: gender?.margin,
    });
  }
  return scored;
}

/** Below this a YuNet box is texture noise, not a face. Measured: noise lands at 7-9 px, real faces at 60+. */
const MIN_FACE_PIXELS = 24;

/**
 * Nothing at full size means the faces are small — people crouched on a court, a distant crowd. Each quadrant
 * is graded at the full model resolution instead of being squeezed into one pass.
 */
async function gridFaces(bitmap: ImageBitmap): Promise<YunetFace[]> {
  const columns = 2, rows = 2;
  const cellWidth = Math.floor(bitmap.width / columns), cellHeight = Math.floor(bitmap.height / rows);
  const faces: YunetFace[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = column * cellWidth, y = row * cellHeight;
      // Overlap the seams so a face on a boundary is whole in one of the cells.
      const w = Math.min(cellWidth + 16, bitmap.width - x), h = Math.min(cellHeight + 16, bitmap.height - y);
      if (w < 32 || h < 32) continue;
      const cell = await createImageBitmap(bitmap, x, y, w, h);
      try {
        for (const face of await yunetFaces(cell)) faces.push({ ...face, x: face.x + x, y: face.y + y });
      } finally {
        cell.close();
      }
    }
  }
  return faces;
}

async function yunetScoredFaces(bitmap: ImageBitmap, width: number, height: number): Promise<ScoredFace[]> {
  const detected = await yunetFaces(bitmap);
  // Gate before deciding to retry: a pass that only found specks counts as finding nothing, otherwise the
  // quadrant pass never runs and the real faces stay unseen. Short or square photos never reach the wide tiles.
  const usable = detected.filter(face => face.width >= MIN_FACE_PIXELS && face.height >= MIN_FACE_PIXELS);
  const faces = usable.length || bitmap.width < 640 ? usable : await gridFaces(bitmap);
  return scoreFaces(bitmap, faces, width, height);
}
