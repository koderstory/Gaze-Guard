/** Animated formats are frames, not a still: they behave like playing video, not like a missing poster. */
export function isAnimatedImage(source: string): boolean {
  const path = source.split(/[?#]/)[0].toLowerCase();
  return /\.(gif|webp|apng|avif)$/.test(path);
}
