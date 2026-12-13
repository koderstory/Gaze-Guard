export interface Region { x: number; y: number; width: number; height: number }
export interface LocatedPerson { body: Region; head: Region | null; femaleScore: number | null }

export const MIN_SCAN_EDGE = 56;
export const MIN_NATURAL_EDGE = 48;

/**
 * Photo-shaped tiles are admitted from 56 px so chat previews, search results and sidebar
 * recommendations get covered, while square or thin UI chrome still needs a full 72 px.
 */
export function shouldScanImage(size: {
  renderedWidth: number; renderedHeight: number; naturalWidth?: number; naturalHeight?: number;
}): boolean {
  const { renderedWidth: width, renderedHeight: height } = size;
  if (!(width > 0) || !(height > 0)) return false;
  const shortest = Math.min(width, height);
  const longest = Math.max(width, height);
  const floor = longest / shortest <= 2 && shortest >= MIN_SCAN_EDGE ? MIN_SCAN_EDGE : 72;
  if (longest < floor) return false;
  const naturalWidth = size.naturalWidth || width;
  const naturalHeight = size.naturalHeight || height;
  return Math.min(naturalWidth, naturalHeight) >= MIN_NATURAL_EDGE;
}

export function clampRegion(r: Region, width: number, height: number): Region {
  const x = Math.max(0, Math.min(width, r.x));
  const y = Math.max(0, Math.min(height, r.y));
  return { x, y, width: Math.max(0, Math.min(width, r.x + r.width) - x),
    height: Math.max(0, Math.min(height, r.y + r.height) - y) };
}

/** Subtract only this person's head, never punch a hole through other body masks. */
export function subtractHead(body: Region, head: Region | null): Region[] {
  if (!head) return [body];
  const left = Math.max(body.x, head.x), top = Math.max(body.y, head.y);
  const right = Math.min(body.x + body.width, head.x + head.width);
  const bottom = Math.min(body.y + body.height, head.y + head.height);
  if (right <= left || bottom <= top) return [body];
  return [
    { x: body.x, y: body.y, width: body.width, height: top - body.y },
    { x: body.x, y: bottom, width: body.width, height: body.y + body.height - bottom },
    { x: body.x, y: top, width: left - body.x, height: bottom - top },
    { x: right, y: top, width: body.x + body.width - right, height: bottom - top },
  ].filter(r => r.width > 0 && r.height > 0);
}

export function protectionRegions(people: LocatedPerson[], confidence: number, width: number, height: number): Region[] {
  return people.filter(p => p.femaleScore !== null && p.femaleScore >= confidence)
    .flatMap(p => subtractHead(clampRegion(p.body, width, height),
      p.head ? clampRegion(p.head, width, height) : null))
    .filter(r => r.width > 0 && r.height > 0);
}

/** Split a computed `background-image` value on top-level commas, so data URLs stay intact. */
function backgroundLayers(value: string): string[] {
  const layers: string[] = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (const character of value) {
    if (quote) { if (character === quote) quote = ''; }
    else if (character === '"' || character === "'") quote = character;
    else if (character === '(') depth++;
    else if (character === ')') depth--;
    else if (character === ',' && depth === 0) { layers.push(current); current = ''; continue; }
    current += character;
  }
  layers.push(current);
  return layers;
}

/** Topmost image layer of a computed `background-image`, or null when the value paints no image. */
export function firstBackgroundUrl(value: string): string | null {
  for (const layer of backgroundLayers(value)) {
    const match = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(layer);
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

/** `background-size` mapped onto the same three shapes `drawnImageBox` understands. */
export function backgroundFit(size: string): string {
  if (size.includes('cover')) return 'cover';
  if (size.includes('contain')) return 'contain';
  return 'fill';
}

export interface PosePoint { part?: string; x: number; y: number; score?: number }

/** MoveNet head keypoints, matched by name when the detector supplies one, else by MoveNet's fixed order. */
const HEAD_PARTS = ['nose', 'leftEye', 'rightEye', 'leftEar', 'rightEar'];
const HEAD_KEYPOINTS = [0, 1, 2, 3, 4];
const MIN_KEYPOINT_SCORE = 0.3;

/**
 * Head box from pose keypoints, in pixels, or null when no head point is visible. A headless or cropped-at-neck
 * image has no appearance estimate, so the approved scope keeps it visible instead of covering blind.
 */
export function poseHeadBox(points: PosePoint[], width: number, height: number): Region | null {
  // Named keypoints are authoritative; the positional fallback only applies to bare MoveNet order input.
  const head = points.some(point => point.part)
    ? points.filter(point => point.part && HEAD_PARTS.includes(point.part))
    : HEAD_KEYPOINTS.map(index => points[index]).filter(Boolean);
  const seen = head
    .filter((point): point is PosePoint => (point.score ?? 1) >= MIN_KEYPOINT_SCORE)
    .map(point => ({ x: point.x * width, y: point.y * height }));
  if (!seen.length) return null;
  const xs = seen.map(point => point.x);
  const ys = seen.map(point => point.y);
  const left = Math.min(...xs), right = Math.max(...xs);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  // Nose, eyes and ears sit inside the head, so pad outward and square the box to keep the whole face in frame.
  const side = Math.max(right - left, bottom - top, 8) * 2.4;
  const centerX = (left + right) / 2, centerY = (top + bottom) / 2;
  return clampRegion({ x: centerX - side / 2, y: centerY - side / 2, width: side, height: side }, width, height);
}

/** Resolve `object-position` to the fraction of free space taken before the image on each axis. */
export function objectPosition(value: string): [number, number] {
  const keywords: Record<string, number> = { center: .5, top: 0, bottom: 1, left: 0, right: 1 };
  const axis = (token: string | undefined) => {
    const percent = /^(-?[\d.]+)%$/.exec(token ?? '');
    return percent ? Number(percent[1]) / 100 : keywords[token ?? 'center'] ?? .5;
  };
  const [first, second] = value.trim().split(/\s+/);
  return [axis(first), axis(second)];
}

/**
 * Where the drawn image sits inside its element box. Masks are positioned against this, so getting it wrong
 * would paint the body rectangle somewhere else and leave the body visible.
 */
export function drawnImageBox(box: { width: number; height: number },
  natural: { width: number; height: number }, fit: string, position: string) {
  const ratio = natural.width / Math.max(1, natural.height);
  let width = box.width;
  let height = box.height;
  if (fit === 'none') {
    width = natural.width;
    height = natural.height;
  } else if (fit !== 'fill' && box.width > 0 && box.height > 0) {
    const fits = fit === 'cover' ? ratio > box.width / box.height : ratio < box.width / box.height;
    if (fits) width = box.height * ratio;
    else height = box.width / ratio;
    if (fit === 'scale-down') {
      width = Math.min(width, natural.width);
      height = Math.min(height, natural.height);
    }
  }
  const [x, y] = objectPosition(position);
  return { left: (box.width - width) * x, top: (box.height - height) * y, width, height };
}
