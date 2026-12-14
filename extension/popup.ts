/// <reference types="chrome" />
import { DEFAULT_SETTINGS, isProtectedSite, normalizeSettings, normalizeHostname, parseSettingsExport, serializeSettings, setSiteStyle, toggleSite, type ProtectionSettings } from './shared/settings';
import { loadSettings, saveSettings } from './storage';
import { describeCounts } from './shared/counters';
import { describeHealth } from './shared/health';
let settings: ProtectionSettings = DEFAULT_SETTINGS;
let siteHost: string | null = null;
let activeTabId: number | undefined;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = (text: string) => { $('feedback').textContent = text; };
async function persist() {
  settings = normalizeSettings(settings);
  await saveSettings(settings);
  render(); status('Settings saved on this device.');
}
function render() {
  for (const key of ['enabled', 'hideWhileScanning', 'blockOnError', 'showBadges', 'coverPlayingVideo'] as const) $<HTMLInputElement>(key).checked = settings[key];
  $<HTMLSelectElement>('style').value = settings.style;
  $<HTMLSelectElement>('mode').value = settings.mode;
  $<HTMLInputElement>('blurStrength').value = String(settings.blurStrength);
  $<HTMLInputElement>('confidence').value = String(Math.round(settings.confidence * 100));
  $('blurLabel').textContent = `${settings.blurStrength}px`;
  $('confidenceLabel').textContent = `${Math.round(settings.confidence * 100)}%`;
  $('state').textContent = settings.enabled ? 'Enabled on permitted websites' : 'Paused — images are visible';
  const sites = $('sites'); sites.replaceChildren();
  $('sitesTitle').textContent = settings.mode === 'listed' ? 'Protected sites' : 'Website exceptions';
  $('siteHint').textContent = settings.mode === 'listed'
    ? 'Only these sites and their subdomains are protected. Everything else is left alone.'
    : 'These sites and their subdomains are skipped. Everything else stays protected.';
  for (const hostname of siteList()) {
    const row = document.createElement('li');
    const name = document.createElement('span'); name.textContent = hostname;
    const remove = document.createElement('button'); remove.textContent = 'Remove'; remove.setAttribute('aria-label', `Remove ${hostname}`);
    remove.onclick = () => { settings = toggleSite(settings, hostname); void persist(); };
    row.append(name, remove); sites.append(row);
  }
  renderSite();
  renderHealth();
}

/** The list the current mode reads from: exceptions protect everything else, a list protects only itself. */
const siteList = () => settings.mode === 'listed' ? settings.includedSites : settings.excludedSites;
for (const key of ['enabled', 'hideWhileScanning', 'blockOnError', 'showBadges', 'coverPlayingVideo'] as const)
  $<HTMLInputElement>(key).onchange = event => { settings[key] = (event.target as HTMLInputElement).checked; void persist(); };
$<HTMLSelectElement>('style').onchange = event => { settings.style = (event.target as HTMLSelectElement).value === 'solid' ? 'solid' : 'blur'; void persist(); };
$<HTMLSelectElement>('mode').onchange = event => { settings.mode = (event.target as HTMLSelectElement).value === 'listed' ? 'listed' : 'all'; void persist(); };
for (const key of ['blurStrength', 'confidence'] as const) {
  $<HTMLInputElement>(key).oninput = event => {
    const value = Number((event.target as HTMLInputElement).value);
    $(key === 'confidence' ? 'confidenceLabel' : 'blurLabel').textContent = key === 'confidence' ? `${value}%` : `${value}px`;
  };
  $<HTMLInputElement>(key).onchange = event => {
    settings[key] = Number((event.target as HTMLInputElement).value) / (key === 'confidence' ? 100 : 1);
    void persist();
  };
}
$('siteForm').onsubmit = event => {
  event.preventDefault();
  const input = $<HTMLInputElement>('site');
  const hostname = normalizeHostname(input.value.trim());
  if (!hostname) { status('Enter a valid hostname such as example.com.'); return; }
  if (!siteList().includes(hostname)) settings = toggleSite(settings, hostname);
  input.value = ''; void persist();
};
$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([serializeSettings(settings)], { type: 'application/json' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'gaze-guard-settings.json'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000); status('Settings exported.');
};
$<HTMLInputElement>('import').onchange = async event => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    if (file.size > 100_000) throw new Error();
    const imported = parseSettingsExport(await file.text());
    await saveSettings(imported);
    settings = imported; render(); status('Imported and saved settings.');
  } catch { status('That file is not a valid Haya Lens settings export.'); }
  input.value = '';
};
void loadSettings().then(value => { settings = value; render(); });

/** Session storage holds what the offscreen detector last reported about itself. */
const session = (globalThis as { chrome?: {
  storage: { session?: { get(key: string): Promise<Record<string, unknown>> } };
} }).chrome?.storage.session;

function renderHealth() {
  $('health').textContent = describeHealth(undefined);
  void session?.get('detectorHealth')
    .then(data => { $('health').textContent = describeHealth(data.detectorHealth); })
    .catch(() => {});
}

/** Typed tab access, so this file does not depend on the global chrome declaration being loaded. */
const tabs = (globalThis as { chrome?: {
  tabs: {
    query(info: { active: boolean; currentWindow: boolean }): Promise<Array<{ id?: number; url?: string }>>;
    sendMessage(tabId: number, message: { type: string }): Promise<unknown>;
  };
} }).chrome?.tabs;

/** The active tab's id and hostname; the hostname is null on pages that cannot be protected. */
async function loadSite() {
  try {
    const [tab] = await tabs?.query({ active: true, currentWindow: true }) ?? [];
    activeTabId = tab?.id;
    const url = new URL(tab?.url ?? '');
    siteHost = url.protocol === 'http:' || url.protocol === 'https:' ? normalizeHostname(url.hostname) : null;
  } catch { siteHost = null; }
  renderSite();
  renderCounts();
}

function renderCounts() {
  if (activeTabId === undefined) { $('pageCounts').textContent = ''; return; }
  const key = `counters:${activeTabId}`;
  void session?.get(key)
    .then(data => { $('pageCounts').textContent = describeCounts(data[key]); })
    .catch(() => {});
}

function renderSite() {
  const section = $('siteSection');
  if (!siteHost) { section.hidden = true; return; }
  section.hidden = false;
  $('siteHost').textContent = siteHost;
  const protectedHere = isProtectedSite(siteHost, settings);
  $('siteState').textContent = protectedHere ? 'Protected here' : 'Left alone here';
  $<HTMLButtonElement>('siteToggle').textContent = protectedHere ? 'Pause on this site' : 'Protect on this site';
  $<HTMLSelectElement>('siteStyle').value = settings.siteOverrides[siteHost]?.style ?? '';
}

$<HTMLSelectElement>('siteStyle').onchange = event => {
  if (!siteHost) return;
  const value = (event.target as HTMLSelectElement).value;
  settings = setSiteStyle(settings, siteHost, value === 'blur' || value === 'solid' ? value : null);
  void persist();
};

$('siteToggle').onclick = () => {
  if (!siteHost) return;
  settings = toggleSite(settings, siteHost);
  void persist();
};
$('cover').onclick = () => {
  if (activeTabId === undefined) { status('This page cannot be covered.'); return; }
  const sent = tabs?.sendMessage(activeTabId, { type: 'cover' });
  void sent?.catch(() => status('This page cannot be covered.'));
  status('Page covered. Click the page or press Escape to dismiss.');
};
$('version').textContent = `v${chrome.runtime.getManifest().version}`;
void loadSite();
