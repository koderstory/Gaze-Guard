import { DEFAULT_SETTINGS, normalizeSettings, resolveStoredSettings, type ProtectionSettings } from '../src/src/shared/settings';

type StorageArea = {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
};
type ChangeListener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;
type ChromeApi = {
  storage: { local: StorageArea; sync?: StorageArea; onChanged: { addListener(listener: ChangeListener): void } };
};

const KEY = 'settings';

// Read through globalThis so this module can be exercised with a stubbed extension API.
const api = () => (globalThis as { chrome?: ChromeApi }).chrome;

/** Chrome syncs settings across profiles when it can; local storage stays the fallback. */
function syncArea(): StorageArea | undefined {
  return api()?.storage.sync;
}

export async function loadSettings(): Promise<ProtectionSettings> {
  const chrome = api();
  if (!chrome) return normalizeSettings(DEFAULT_SETTINGS);
  const sync = syncArea();
  const synced: Record<string, unknown> = sync ? await sync.get(KEY).catch(() => ({})) : {};
  const local: Record<string, unknown> = await chrome.storage.local.get(KEY).catch(() => ({}));
  const { settings, migrate } = resolveStoredSettings(synced[KEY], local[KEY]);
  // An install from before settings synced keeps its settings instead of reverting to defaults once.
  if (migrate && sync) await sync.set({ [KEY]: settings }).catch(() => {});
  return settings;
}

export async function saveSettings(settings: ProtectionSettings): Promise<void> {
  const chrome = api();
  if (!chrome) return;
  const value = normalizeSettings(settings);
  const sync = syncArea();
  if (sync) {
    try { await sync.set({ [KEY]: value }); return; } catch { /* sync unavailable: keep it local */ }
  }
  await chrome.storage.local.set({ [KEY]: value });
}

/** Both areas are watched: sync may be unavailable, and local is the fallback. */
export function subscribeSettings(listener: (value: unknown) => void): void {
  const chrome = api();
  if (!chrome) return;
  chrome.storage.onChanged.addListener((changes, area) => {
    if ((area === 'local' || area === 'sync') && changes[KEY]) listener(changes[KEY].newValue);
  });
}
