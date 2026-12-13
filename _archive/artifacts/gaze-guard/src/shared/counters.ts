/** How many images this page analysed, covered and failed to read. Page-local, never persisted. */
export interface PageCounts {
  scanned: number;
  covered: number;
  failed: number;
}

export function normalizeCounts(value: unknown): PageCounts {
  const data = (value && typeof value === 'object' ? value : {}) as Partial<PageCounts>;
  const count = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
    ? Math.max(0, Math.min(100_000, Math.round(v))) : 0;
  return { scanned: count(data.scanned), covered: count(data.covered), failed: count(data.failed) };
}

/** One line for the popup. An empty page must not look like a working scan. */
export function describeCounts(value: unknown): string {
  const counts = normalizeCounts(value);
  if (!counts.scanned && !counts.covered && !counts.failed) return 'No images analysed on this page yet.';
  return `${counts.scanned} analysed · ${counts.covered} covered · ${counts.failed} unreadable on this page.`;
}
