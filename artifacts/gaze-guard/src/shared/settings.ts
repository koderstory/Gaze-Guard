export interface ProtectionSettings {
  enabled: boolean;
  blurStrength: number;
  confidence: number;
  style: 'blur' | 'solid';
  hideWhileScanning: boolean;
  blockOnError: boolean;
  showBadges: boolean;
  excludedSites: string[];
}

export const DEFAULT_SETTINGS: ProtectionSettings = {
  enabled: true,
  blurStrength: 32,
  confidence: 0.65,
  style: 'blur',
  hideWhileScanning: true,
  blockOnError: true,
  showBadges: true,
  excludedSites: [],
};

export function normalizeHostname(input: string): string | null {
  try {
    const url = new URL(input.includes('://') ? input : `https://${input}`);
    const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
    return hostname && !url.username && !url.password && !hostname.includes('*') ? hostname : null;
  } catch {
    return null;
  }
}

export function normalizeSettings(value: unknown): ProtectionSettings {
  const data = value && typeof value === 'object' ? value as Partial<ProtectionSettings> : {};
  const number = (v: unknown, fallback: number, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
  const bool = (v: unknown, fallback: boolean) => typeof v === 'boolean' ? v : fallback;
  return {
    enabled: bool(data.enabled, true),
    blurStrength: number(data.blurStrength, 32, 12, 64),
    confidence: number(data.confidence, .65, .5, .95),
    style: data.style === 'solid' ? 'solid' : 'blur',
    hideWhileScanning: bool(data.hideWhileScanning, true),
    blockOnError: bool(data.blockOnError, true),
    showBadges: bool(data.showBadges, true),
    excludedSites: Array.isArray(data.excludedSites)
      ? [...new Set(data.excludedSites.filter((x): x is string => typeof x === 'string')
        .map(normalizeHostname).filter((x): x is string => !!x))].slice(0, 200)
      : [],
  };
}

export function serializeSettings(settings: unknown): string {
  return JSON.stringify(normalizeSettings(settings), null, 2);
}

export function parseSettingsExport(text: string): ProtectionSettings {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Settings export must be an object.');
  }

  const data = value as Record<string, unknown>;
  // Only the fields that existed in the first release are required. Later additions fall back to their
  // defaults, so an export written by an older build still imports instead of being rejected.
  const complete =
    typeof data.enabled === 'boolean' &&
    typeof data.blurStrength === 'number' &&
    Number.isFinite(data.blurStrength) &&
    typeof data.confidence === 'number' &&
    Number.isFinite(data.confidence) &&
    (data.style === 'blur' || data.style === 'solid') &&
    typeof data.hideWhileScanning === 'boolean' &&
    typeof data.blockOnError === 'boolean' &&
    Array.isArray(data.excludedSites) &&
    data.excludedSites.every((site) => typeof site === 'string');

  if (!complete) throw new Error('Settings export is incomplete or invalid.');
  return normalizeSettings(data);
}

export function isExcluded(hostname: string, settings: ProtectionSettings): boolean {
  return settings.excludedSites.some(site => hostname === site || hostname.endsWith(`.${site}`));
}

/**
 * Add or remove one site from the exception list and return a new settings object. An inherited parent rule
 * is left alone: a subdomain is still excluded by it, so the host would not become protected either way.
 */
export function toggleExcludedSite(settings: ProtectionSettings, hostname: string): ProtectionSettings {
  const site = normalizeHostname(hostname);
  if (!site) return settings;
  const excludedSites = settings.excludedSites.includes(site)
    ? settings.excludedSites.filter(entry => entry !== site)
    : [...new Set([...settings.excludedSites, site])].sort();
  return { ...settings, excludedSites };
}

/**
 * Confidence is a 0.5-0.95 probability, but the fast detector's faceres model reports a margin from 50/50.
 * Scale the setting onto the calibrated margin so the default reproduces today's threshold and raising it
 * actually tightens detection instead of being ignored.
 */
export function marginForConfidence(confidence: number, tunedMargin: number): number {
  return tunedMargin * (confidence / DEFAULT_SETTINGS.confidence);
}
