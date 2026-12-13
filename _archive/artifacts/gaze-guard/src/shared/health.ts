/** What the offscreen detector last reported about itself. Stored in Chrome session storage. */
export interface DetectorHealth {
  state: 'loading' | 'ready' | 'unavailable';
  backend?: string;
  error?: string;
}

/** Plain-language status for the options popup. Unknown or missing values must not look like success. */
export function describeHealth(value: unknown): string {
  if (!value || typeof value !== 'object') return 'Detector: not started yet';
  const health = value as Partial<DetectorHealth>;
  switch (health.state) {
    case 'ready': return `Detector: ready${health.backend ? ` (${health.backend})` : ''}`;
    case 'loading': return 'Detector: loading models…';
    case 'unavailable': return `Detector: unavailable${health.error ? ` — ${health.error}` : ''}`;
    default: return 'Detector: status unknown';
  }
}
