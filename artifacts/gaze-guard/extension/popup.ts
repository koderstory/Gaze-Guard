import { DEFAULT_SETTINGS, isExcluded, normalizeSettings, normalizeHostname, parseSettingsExport, serializeSettings, toggleExcludedSite, type ProtectionSettings } from '../src/shared/settings';
let settings: ProtectionSettings = DEFAULT_SETTINGS;
let siteHost: string | null = null;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = (text: string) => { $('feedback').textContent = text; };
async function persist() {
  settings = normalizeSettings(settings);
  await chrome.storage.local.set({ settings });
  render(); status('Settings saved on this device.');
}
function render() {
  for (const key of ['enabled', 'hideWhileScanning', 'blockOnError', 'showBadges'] as const) $<HTMLInputElement>(key).checked = settings[key];
  $<HTMLSelectElement>('style').value = settings.style;
  $<HTMLInputElement>('blurStrength').value = String(settings.blurStrength);
  $<HTMLInputElement>('confidence').value = String(Math.round(settings.confidence * 100));
  $('blurLabel').textContent = `${settings.blurStrength}px`;
  $('confidenceLabel').textContent = `${Math.round(settings.confidence * 100)}%`;
  $('state').textContent = settings.enabled ? 'Enabled on permitted websites' : 'Paused — images are visible';
  const sites = $('sites'); sites.replaceChildren();
  for (const hostname of settings.excludedSites) {
    const row = document.createElement('li');
    const name = document.createElement('span'); name.textContent = hostname;
    const remove = document.createElement('button'); remove.textContent = 'Remove'; remove.setAttribute('aria-label', `Remove exception for ${hostname}`);
    remove.onclick = () => { settings.excludedSites = settings.excludedSites.filter(site => site !== hostname); void persist(); };
    row.append(name, remove); sites.append(row);
  }
  renderSite();
}
for (const key of ['enabled', 'hideWhileScanning', 'blockOnError', 'showBadges'] as const)
  $<HTMLInputElement>(key).onchange = event => { settings[key] = (event.target as HTMLInputElement).checked; void persist(); };
$<HTMLSelectElement>('style').onchange = event => { settings.style = (event.target as HTMLSelectElement).value === 'solid' ? 'solid' : 'blur'; void persist(); };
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
  if (!settings.excludedSites.includes(hostname)) settings.excludedSites.push(hostname);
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
    await chrome.storage.local.set({ settings: imported });
    settings = imported; render(); status('Imported and saved settings.');
  } catch { status('That file is not a valid Gaze Guard settings export.'); }
  input.value = '';
};
void chrome.storage.local.get('settings').then(data => { settings = normalizeSettings(data.settings); render(); });

/** The active tab's hostname, or null on pages that cannot be protected. */
async function loadSite() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = new URL(tab?.url ?? '');
    siteHost = url.protocol === 'http:' || url.protocol === 'https:' ? normalizeHostname(url.hostname) : null;
  } catch { siteHost = null; }
  renderSite();
}

function renderSite() {
  const section = $('siteSection');
  if (!siteHost) { section.hidden = true; return; }
  section.hidden = false;
  $('siteHost').textContent = siteHost;
  const paused = isExcluded(siteHost, settings);
  $('siteState').textContent = paused ? 'Paused here' : 'Protected here';
  $<HTMLButtonElement>('siteToggle').textContent = paused ? 'Resume protection' : 'Pause on this site';
}

$('siteToggle').onclick = () => {
  if (!siteHost) return;
  settings = toggleExcludedSite(settings, siteHost);
  void persist();
};
void loadSite();
