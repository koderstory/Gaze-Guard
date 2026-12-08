export interface ProtectionSettings {
  enabled: boolean;
  blurStrength: number;
  confidence: number;
  style: 'blur' | 'solid';
  hideWhileScanning: boolean;
  blockOnError: boolean;
  excludedSites: string[];
}

export const DEFAULT_SETTINGS: ProtectionSettings = {
  enabled: true,
  blurStrength: 32,
  confidence: 0.58,
  style: 'blur',
  hideWhileScanning: true,
  blockOnError: true,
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
    confidence: number(data.confidence, .58, .5, .95),
    style: data.style === 'solid' ? 'solid' : 'blur',
    hideWhileScanning: bool(data.hideWhileScanning, true),
    blockOnError: bool(data.blockOnError, true),
    excludedSites: Array.isArray(data.excludedSites)
      ? [...new Set(data.excludedSites.filter((x): x is string => typeof x === 'string')
        .map(normalizeHostname).filter((x): x is string => !!x))].slice(0, 200)
      : [],
  };
}

export function isExcluded(hostname: string, settings: ProtectionSettings): boolean {
  return settings.excludedSites.some(site => hostname === site || hostname.endsWith(`.${site}`));
}
