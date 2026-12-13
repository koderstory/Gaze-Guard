import { firstBackgroundUrl, shouldScanImage } from './geometry';

/** Elements a stylesheet class can paint a thumbnail onto. Attribute selectors cannot find these. */
export const BACKGROUND_PROBE_SELECTOR =
  'div,span,li,a,section,article,figure,p,h1,h2,h3,td,button';

/** Style reads are the cost of this pass, so a large feed only ever pays for a bounded sample. */
export const MAX_BACKGROUND_PROBES = 250;

/**
 * Whether a class-painted background is worth probing: it must really paint an image, be big enough to be a
 * thumbnail, and not be a layout container that happens to carry a decorative image.
 */
export function shouldDiscoverBackground(
  box: { width: number; height: number }, painted: string, childCount: number,
): boolean {
  if (childCount >= 4) return false;
  if (!firstBackgroundUrl(painted)) return false;
  return shouldScanImage({ renderedWidth: box.width, renderedHeight: box.height });
}
