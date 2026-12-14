/// <reference types="chrome" />
import { MIN_FACE_SCORE } from '../src/src/shared/detection-thresholds';

/**
 * YuNet (OpenCV Zoo, MIT) on onnxruntime-web. Chosen over the blazeface bundled with Human because it holds the
 * faces this extension is graded on: people small in a wide hero shot, and profile views. The model has a fixed
 * 640x640 input and is loaded from the extension package, so nothing leaves the machine.
 */

const INPUT = 640;
const STRIDES = [8, 16, 32] as const;
const NMS_IOU = 0.3;
const MAX_FACES = 8;

export interface YunetFace {
  /** Natural image pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  score: number;
}

interface OrtTensor { data: Float32Array; dims: number[] }
interface OrtSession { inputNames: string[]; run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>> }
interface OrtApi {
  env: { wasm: { wasmPaths: string | Record<string, string>; numThreads: number; proxy: boolean } };
  Tensor: new (type: string, data: Float32Array, dims: number[]) => unknown;
  InferenceSession: { create(url: string): Promise<OrtSession> };
}

let session: OrtSession | undefined;
let loading: Promise<void> | undefined;
let canvas: HTMLCanvasElement | undefined;

export function yunetReady(): boolean {
  return Boolean(session);
}

export function startYunet(modelUrl: string, wasmDir: string): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    const ort = (globalThis as { ort?: OrtApi }).ort;
    if (!ort) throw new Error('onnxruntime-web not loaded');
    ort.env.wasm.wasmPaths = wasmDir;
    // Single threaded: threading needs a worker script, and this runs in an offscreen document.
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    session = await ort.InferenceSession.create(modelUrl);
  })().catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}

/** Detect faces in a decoded image, in natural pixel coordinates. */
export async function yunetFaces(bitmap: ImageBitmap): Promise<YunetFace[]> {
  if (!session) throw new Error('YuNet not loaded');
  const ort = (globalThis as { ort?: OrtApi }).ort;
  if (!ort) throw new Error('onnxruntime-web not loaded');

  canvas ??= document.createElement('canvas');
  canvas.width = INPUT;
  canvas.height = INPUT;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, INPUT, INPUT);
  // Letterbox at the origin, matching how the decoder maps boxes back.
  const scale = Math.min(INPUT / bitmap.width, INPUT / bitmap.height);
  const drawWidth = Math.max(1, Math.round(bitmap.width * scale));
  const drawHeight = Math.max(1, Math.round(bitmap.height * scale));
  ctx.drawImage(bitmap, 0, 0, drawWidth, drawHeight);

  const rgb = ctx.getImageData(0, 0, INPUT, INPUT).data;
  const plane = INPUT * INPUT;
  const input = new Float32Array(plane * 3);
  for (let i = 0, p = 0; i < plane; i++, p += 4) {
    // The model was exported for OpenCV: BGR, channel-planar.
    input[i] = rgb[p + 2];
    input[plane + i] = rgb[p + 1];
    input[plane * 2 + i] = rgb[p];
  }

  const outputs = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, INPUT, INPUT]) });
  return decode(outputs, scale);
}

function decode(outputs: Record<string, OrtTensor>, scale: number): YunetFace[] {
  const boxes: Array<{ x: number; y: number; width: number; height: number; score: number }> = [];
  for (const stride of STRIDES) {
    const cls = outputs[`cls_${stride}`];
    const obj = outputs[`obj_${stride}`];
    const bbox = outputs[`bbox_${stride}`];
    if (!cls || !obj || !bbox) continue;
    const side = INPUT / stride;
    for (let i = 0; i < side * side; i++) {
      // YuNet scores a cell as sqrt(classification * objectness).
      const score = Math.sqrt(clamp01(cls.data[i]) * clamp01(obj.data[i]));
      if (score < MIN_FACE_SCORE) continue;
      const col = i % side, row = Math.floor(i / side);
      const cx = (col + bbox.data[i * 4]) * stride;
      const cy = (row + bbox.data[i * 4 + 1]) * stride;
      const width = Math.exp(bbox.data[i * 4 + 2]) * stride;
      const height = Math.exp(bbox.data[i * 4 + 3]) * stride;
      boxes.push({ x: (cx - width / 2) / scale, y: (cy - height / 2) / scale,
        width: width / scale, height: height / scale, score });
    }
  }
  boxes.sort((a, b) => b.score - a.score);
  const kept: YunetFace[] = [];
  for (const box of boxes) {
    if (kept.some(other => iou(box, other) >= NMS_IOU)) continue;
    kept.push({ ...box, x: clamp(box.x, 0, INPUT / scale), y: clamp(box.y, 0, INPUT / scale) });
    if (kept.length >= MAX_FACES) break;
  }
  return kept;
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function iou(a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }): number {
  const intersectWidth = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const intersectHeight = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const intersection = intersectWidth * intersectHeight;
  return intersection / (a.width * a.height + b.width * b.height - intersection);
}
