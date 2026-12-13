import { fastDetectBlob, preloadFastModels } from '../../extension/fast-detector';
import type { ImageClassification } from '../../extension/messages';
import type { Region } from './geometry';
import { normalizeSettings, type ProtectionSettings } from './settings';

// The lab must judge an image exactly as the extension does, so it calls the extension detector instead of
// keeping a second pipeline with its own models and thresholds. Only the renderer below is lab-only.
export type { ImageClassification };

export interface AnalysisResult {
  width: number;
  height: number;
  people: number;
  protectedPeople: number;
  uncertainPeople: number;
  classification: ImageClassification;
  backend: string;
  elapsedMs: number;
  regions: Region[];
  warnings: string[];
}

const MAX_UPLOAD_DIM = 1024;

function naturalSize(source: HTMLImageElement | HTMLCanvasElement): { width: number; height: number } {
  return {
    width: source instanceof HTMLImageElement ? source.naturalWidth : source.width,
    height: source instanceof HTMLImageElement ? source.naturalHeight : source.height,
  };
}

function toBlob(source: HTMLImageElement | HTMLCanvasElement, natural: { width: number; height: number }): Promise<Blob> {
  const scale = Math.min(1, MAX_UPLOAD_DIM / Math.max(natural.width, natural.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(natural.width * scale));
  canvas.height = Math.max(1, Math.round(natural.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This image cannot be drawn.');
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('This image has no readable pixels.'))), 'image/png');
  });
}

export function preloadModels(modelBase: string): Promise<void> {
  return preloadFastModels(modelBase, `${modelBase.replace(/models\/?$/, '')}wasm/`);
}

export async function detectImage(source: HTMLImageElement | HTMLCanvasElement, settings: ProtectionSettings,
  modelBase: string, progress: (message: string) => void = () => {}): Promise<AnalysisResult> {
  const natural = naturalSize(source);
  if (!natural.width || !natural.height) throw new Error('This image has no readable pixels.');
  progress('Loading private, on-device detection models…');
  await preloadModels(modelBase);
  progress('Models ready. Detecting people…');
  const blob = await toBlob(source, natural);
  const result = await fastDetectBlob(blob, normalizeSettings(settings), modelBase,
    `${modelBase.replace(/models\/?$/, '')}wasm/`, natural);
  const covered = result.femaleCount;
  const male = result.maleCount;
  return {
    width: natural.width,
    height: natural.height,
    people: result.faces,
    protectedPeople: covered,
    uncertainPeople: Math.max(0, result.faces - covered - male),
    classification: result.classification,
    backend: result.backend,
    elapsedMs: result.elapsedMs,
    // Normalized body rectangles to source pixels; the renderer scales them with the image.
    regions: result.regions.map(region => ({
      x: region.x * natural.width,
      y: region.y * natural.height,
      width: region.width * natural.width,
      height: region.height * natural.height,
    })),
    warnings: [],
  };
}

export function renderProtectedImage(source: HTMLImageElement | HTMLCanvasElement, result: AnalysisResult,
  settings: ProtectionSettings): HTMLCanvasElement {
  const output = document.createElement('canvas');
  const scale = Math.min(1, 1280 / Math.max(result.width, result.height));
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
