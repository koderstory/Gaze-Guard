export type SiteMode = 'all' | 'listed';
export type SiteStyleOverride = { style?: 'blur' | 'solid'; blurStrength?: number; confidence?: number };

export interface ProtectionSettings {
  enabled: boolean;
  blurStrength: number;
  confidence: number;
  style: 'blur' | 'solid';
  hideWhileScanning: boolean;
  blockOnError: boolean;
  showBadges: boolean;
  /** Default off: playing video stays outside the shipped scope unless the user asks for it. */
  coverPlayingVideo: boolean;
  /** 'all' protects every site except the exceptions; 'listed' protects only the included sites. */
  mode: SiteMode;
  includedSites: string[];
  excludedSites: string[];
  siteOverrides: Record<string, SiteStyleOverride>;
}

export const DEFAULT_SETTINGS: ProtectionSettings = {
  enabled: true,
  blurStrength: 32,
  confidence: 0.65,
  style: 'blur',
  hideWhileScanning: true,
  blockOnError: true,
  showBadges: true,
  coverPlayingVideo: false,
  mode: 'all',
  includedSites: [],
  excludedSites: [],
  siteOverrides: {},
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
    coverPlayingVideo: bool(data.coverPlayingVideo, false),
    mode: data.mode === 'listed' ? 'listed' : 'all',
    includedSites: normalizeHostnames(data.includedSites),
    excludedSites: normalizeHostnames(data.excludedSites),
    siteOverrides: normalizeOverrides(data.siteOverrides),
  };
}

function normalizeHostnames(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((x): x is string => typeof x === 'string')
      .map(normalizeHostname).filter((x): x is string => !!x))].slice(0, 200)
    : [];
}

function normalizeOverrides(value: unknown): Record<string, SiteStyleOverride> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const overrides: Record<string, SiteStyleOverride> = {};
  for (const [rawHost, raw] of Object.entries(value as Record<string, unknown>).slice(0, 200)) {
    const host = normalizeHostname(rawHost);
    if (!host || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const data = raw as Record<string, unknown>;
    const override: SiteStyleOverride = {};
    if (data.style === 'blur' || data.style === 'solid') override.style = data.style;
    if (typeof data.blurStrength === 'number' && Number.isFinite(data.blurStrength))
      override.blurStrength = Math.max(12, Math.min(64, data.blurStrength));
    if (typeof data.confidence === 'number' && Number.isFinite(data.confidence))
      override.confidence = Math.max(.5, Math.min(.95, data.confidence));
    if (Object.keys(override).length) overrides[host] = override;
  }
  return overrides;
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

function matchesSite(hostname: string, sites: string[]): boolean {
  return sites.some(site => hostname === site || hostname.endsWith(`.${site}`));
}

export function isExcluded(hostname: string, settings: ProtectionSettings): boolean {
  return matchesSite(hostname, settings.excludedSites);
}

/** Whether this hostname is protected, taking the site mode into account. */
export function isProtectedSite(hostname: string, settings: ProtectionSettings): boolean {
  return settings.mode === 'listed'
    ? matchesSite(hostname, settings.includedSites)
    : !matchesSite(hostname, settings.excludedSites);
}

/** Settings that apply to this page: the most specific matching override replaces the global values. */
export function resolveSettings(hostname: string, settings: ProtectionSettings): ProtectionSettings {
  const site = Object.keys(settings.siteOverrides)
    .filter(site => hostname === site || hostname.endsWith(`.${site}`))
    .sort((a, b) => b.length - a.length)[0];
  const override = site ? settings.siteOverrides[site] : undefined;
  return override ? { ...settings, ...override } : settings;
}

/**
 * Settings to apply for a profile. A synced value wins; a local-only value from before settings synced is
 * migrated up once instead of being replaced by defaults on the first run after an update.
 */
export function resolveStoredSettings(synced: unknown, local: unknown):
  { settings: ProtectionSettings; migrate: boolean } {
  if (synced !== undefined && synced !== null) return { settings: normalizeSettings(synced), migrate: false };
  return { settings: normalizeSettings(local), migrate: local !== undefined && local !== null };
}

function toggleHostname(list: string[], site: string): string[] {
  return list.includes(site) ? list.filter(entry => entry !== site) : [...new Set([...list, site])].sort();
}

/** Add or remove one site from whichever list the current mode reads from. */
export function toggleSite(settings: ProtectionSettings, hostname: string): ProtectionSettings {
  const site = normalizeHostname(hostname);
  if (!site) return settings;
  return settings.mode === 'listed'
    ? { ...settings, includedSites: toggleHostname(settings.includedSites, site) }
    : { ...settings, excludedSites: toggleHostname(settings.excludedSites, site) };
}

/**
 * Add or remove one site from the exception list and return a new settings object. An inherited parent rule
 * is left alone: a subdomain is still excluded by it, so the host would not become protected either way.
 */
export function toggleExcludedSite(settings: ProtectionSettings, hostname: string): ProtectionSettings {
  const site = normalizeHostname(hostname);
  if (!site) return settings;
  return { ...settings, excludedSites: toggleHostname(settings.excludedSites, site) };
}

/** Set, replace or clear the cover style for one site. `null` restores the global style. */
export function setSiteStyle(settings: ProtectionSettings, hostname: string,
  style: 'blur' | 'solid' | null): ProtectionSettings {
  const host = normalizeHostname(hostname);
  if (!host) return settings;
  const siteOverrides = { ...settings.siteOverrides };
  const override = { ...(siteOverrides[host] ?? {}) };
  if (style) override.style = style;
  else delete override.style;
  if (Object.keys(override).length) siteOverrides[host] = override;
  else delete siteOverrides[host];
  return { ...settings, siteOverrides };
}

/**
 * Confidence is a 0.5-0.95 probability, but the fast detector's faceres model reports a margin from 50/50.
 * Scale the setting onto the calibrated margin so the default reproduces today's threshold and raising it
 * actually tightens detection instead of being ignored.
 */
export function marginForConfidence(confidence: number, tunedMargin: number): number {
  return tunedMargin * (confidence / DEFAULT_SETTINGS.confidence);
}
