import type { ImageClassification } from './messages';

export interface FastScanResult {
  classification: ImageClassification;
  keepBlurred: boolean;
  skinPercent: number;
  elapsedMs: number;
}

const GRID = 12;
const SCAN_SIZE = 96;

/**
 * Pixel-level YCbCr + RGB skin-tone check tuned for fast person pre-screening.
 * Runs on a tiny 96x96 thumbnail in ~1-2ms with zero ML or GPU startup cost.
 */
function isSkinPixel(r: number, g: number, b: number): boolean {
  if (r <= 80 || g <= 35 || b <= 18) return false;
  if (r <= g || r <= b || Math.abs(r - g) <= 12) return false;
  const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
  const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
  if (max - min <= 15) return false;
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return y > 55 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173;
}

/**
 * Ultra-fast (< 50ms) first-pass scan using native createImageBitmap + 96x96 OffscreenCanvas.
 * Separates obvious non-human graphics/slides from likely human thumbnails before any heavy AI filter.
 */
export async function fastScanBlob(blob: Blob): Promise<FastScanResult> {
  const start = performance.now();
  const bitmap = await createImageBitmap(blob, { resizeWidth: SCAN_SIZE, resizeQuality: 'low' });
  try {
    const width = Math.max(1, Math.min(SCAN_SIZE, bitmap.width));
    const height = Math.max(1, Math.min(SCAN_SIZE, Math.round((bitmap.height / Math.max(1, bitmap.width)) * width)));
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);

    const total = width * height;
    const cellSkin = new Uint16Array(GRID * GRID);
    const cellTotal = new Uint16Array(GRID * GRID);
    let skinCount = 0;

    for (let y = 0; y < height; y++) {
      const gy = Math.min(GRID - 1, Math.floor((y * GRID) / height));
      for (let x = 0; x < width; x++) {
        const gx = Math.min(GRID - 1, Math.floor((x * GRID) / width));
        const cellIdx = gy * GRID + gx;
        cellTotal[cellIdx]++;
        const i = (y * width + x) * 4;
        if (data[i + 3] < 128) continue;
        if (isSkinPixel(data[i], data[i + 1], data[i + 2])) {
          skinCount++;
          cellSkin[cellIdx]++;
        }
      }
    }

    // Count spatial grid cells with concentrated skin (>= 25% of cell) to reject scattered warm backgrounds.
    let activeCells = 0;
    let peakCellRatio = 0;
    for (let i = 0; i < GRID * GRID; i++) {
      if (!cellTotal[i]) continue;
      const ratio = cellSkin[i] / cellTotal[i];
      if (ratio > peakCellRatio) peakCellRatio = ratio;
      if (ratio >= 0.25) activeCells++;
    }

    const skinRatio = skinCount / Math.max(1, total);
    const skinPercent = Math.round(skinRatio * 100);
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));

    // Reject obvious non-human graphics, slides, dark scenes, or tiny noise speckles.
    if (skinRatio < 0.02 || activeCells < 2 || peakCellRatio < 0.3) {
      return { classification: 'no_human', keepBlurred: false, skinPercent, elapsedMs };
    }
    if (skinRatio >= 0.1 || activeCells >= 8) {
      return { classification: 'human_likely', keepBlurred: true, skinPercent, elapsedMs };
    }
    return { classification: 'needs_check', keepBlurred: true, skinPercent, elapsedMs };
  } finally {
    bitmap.close();
  }
}
