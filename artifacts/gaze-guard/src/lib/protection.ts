import { DEFAULT_SETTINGS, normalizeSettings, type ProtectionSettings } from '../shared/settings';
import type { AnalysisResult } from '../shared/detector';
export { DEFAULT_SETTINGS };
export type { ProtectionSettings, AnalysisResult };
const KEY = 'gaze-guard-settings-v1';

export function readSettings(): ProtectionSettings {
  try { return normalizeSettings(JSON.parse(localStorage.getItem(KEY) || 'null')); }
  catch { return { ...DEFAULT_SETTINGS, excludedSites: [] }; }
}
export function saveSettings(settings: ProtectionSettings): void {
  localStorage.setItem(KEY, JSON.stringify(normalizeSettings(settings)));
}
export function downloadSettings(settings: ProtectionSettings): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(normalizeSettings(settings), null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = 'gaze-guard-settings.json'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function analyzeImage(source: HTMLImageElement | HTMLCanvasElement, settings: ProtectionSettings,
  onProgress?: (message: string) => void): Promise<AnalysisResult> {
  const detector = await import('../shared/detector');
  return detector.detectImage(source, normalizeSettings(settings), `${import.meta.env.BASE_URL}models/`, onProgress);
}
// The renderer is kept separate from model initialization; importing it does not start inference.
export { renderProtectedImage } from '../shared/detector';
