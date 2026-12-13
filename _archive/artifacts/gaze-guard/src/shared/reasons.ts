/**
 * Why an image could not be read, in words a user can act on. A blank or unknown reason still explains
 * itself, because "Error" alone reads like a rendering bug rather than a broken image source.
 */
export function explainError(error: string | undefined): string {
  const text = (error ?? '').toLowerCase();
  if (text.includes('size limit') || text.includes('exceeds')) return 'too large to scan';
  if (text.includes('local-network')) return 'it is on your local network';
  if (text.includes('unsupported image address')) return 'its address is not an image';
  if (text.includes('queue')) return 'the scan queue is full';
  if (text.includes('timed out') || text.includes('timeout')) return 'the scan timed out';
  if (text.includes('unavailable')) return 'the detector is unavailable';
  if (text.includes('fetch') || text.includes('network') || text.includes('http')) return 'the image server refused the request';
  return 'the image could not be read';
}
