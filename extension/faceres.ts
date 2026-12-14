/// <reference types="chrome" />
import { FEMALE_LEANING_MAX_PROBABILITY, FEMALE_MIN_MARGIN } from '../src/src/shared/detection-thresholds';

/**
 * faceres used directly, without Human's detector in front of it. Human only exposes gender through its own
 * detector, and that detector returns nothing in a share of offscreen sessions — which silently turned covered
 * women into "Uncertain". The classifier itself is deterministic, so it is called here against the box YuNet
 * already found.
 *
 * Mirrors Human's own decoding (human.esm.js): resize to the model input, divide by 255, one output holds a
 * single probability where <= 0.5 is female, and the confidence is 2 * |p - 0.5|.
 */

type Tensor = {
  shape: number[];
  data(): Promise<Float32Array | Int32Array>;
  dispose(): void;
};
type GraphModel = {
  inputs: Array<{ shape: number[] }>;
  execute(input: unknown): Tensor[];
  dispose(): void;
};
export interface Tf {
  loadGraphModel(url: string): Promise<GraphModel>;
  browser: { fromPixels(source: HTMLCanvasElement): Tensor };
  // Functional ops: the tfjs build inside Human has no chained tensor methods.
  cast(tensor: Tensor, type: string): Tensor;
  div(tensor: Tensor, value: number): Tensor;
  tidy<T>(fn: () => T): T;
  expandDims(tensor: Tensor, axis: number): Tensor;
}

let model: GraphModel | undefined;
let tfl: Tf | undefined;
let loading: Promise<void> | undefined;

/** The tfjs namespace as Human exposes it; the structural cast lives here so callers stay typed. */
export function asFaceresRuntime(tf: unknown): Tf {
  return tf as Tf;
}

export function faceresReady(): boolean {
  return Boolean(model && tfl);
}

export function startFaceres(tf: Tf, modelUrl: string): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    tfl = tf;
    model = await tf.loadGraphModel(modelUrl);
  })().catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}

export interface FaceGender {
  gender: 'female' | 'male';
  /** 0..0.99 margin from 50/50, the same units Human reports. */
  margin: number;
  /** Raw model output for this crop: <= 0.5 female, >= 0.5 male. Callers may weigh it instead of the verdict. */
  probability: number;
}

/** Classify one face crop. The canvas is drawn at the model's input size by the caller. */
export async function faceGender(canvas: HTMLCanvasElement): Promise<FaceGender | null> {
  const active = model;
  const tf = tfl;
  if (!active || !tf) return null;
  const outputs = tf.tidy(() => {
    // Raw 0-255 pixels: measured against this model, dividing by 255 collapses the output to a constant 0.627
    // (i.e. "male, 63%") for every face. Human's own wrapper scales differently from what the export expects.
    const pixels = tf.cast(tf.browser.fromPixels(canvas), 'float32');
    return active.execute(tf.expandDims(pixels, 0)) as Tensor[];
  });
  try {
    const genderTensor = outputs.find(tensor => tensor.shape[1] === 1);
    if (!genderTensor) return null;
    const values = await genderTensor.data();
    const probability = Number(values[0]);
    if (!Number.isFinite(probability)) return null;
    return genderFromProbability(probability);
  } finally {
    for (const tensor of outputs) tensor.dispose();
  }
}

/**
 * Female-first over the crops of one face: the most female-leaning crop decides, so a face reads male only when
 * every crop leans that way. Covering a borderline man is the cheaper mistake than leaving a woman visible.
 */
export function decideGender(votes: FaceGender[]): FaceGender | null {
  if (!votes.length) return null;
  const mostFemale = votes.reduce((low, vote) => (vote.probability < low.probability ? vote : low));
  const mostMale = votes.reduce((high, vote) => (vote.probability > high.probability ? vote : high));
  if (mostFemale.probability <= FEMALE_LEANING_MAX_PROBABILITY) {
    // Reaching the female bar means covering, which also means honouring the cover gate's minimum margin.
    const margin = Math.max(FEMALE_MIN_MARGIN, (0.5 - mostFemale.probability) * 2);
    return { gender: 'female', margin, probability: mostFemale.probability };
  }
  return { gender: 'male', margin: (mostMale.probability - 0.5) * 2, probability: mostMale.probability };
}

/** Human's mapping: <= 0.5 female, margin = 2 * |p - 0.5| capped at 0.99. */
export function genderFromProbability(probability: number): FaceGender {
  const margin = Math.min(0.99, Math.trunc(200 * Math.abs(probability - 0.5)) / 100);
  return { gender: probability <= 0.5 ? 'female' : 'male', margin, probability };
}
