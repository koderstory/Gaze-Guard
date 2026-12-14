/// <reference types="chrome" />
// Must be the first import: it adjusts canvas contexts before Human creates its own.
import './canvas-readback';
import { fastBackend, fastDetectBlob, preloadFastModels } from './fast-detector';
import { normalizeSettings } from './shared/settings';
import type { DetectorHealth } from './shared/health';
import type { ImageRequest, ImageReply } from './messages';

const MAX_BYTES = 12 * 1024 * 1024;
const MODEL_BASE = chrome.runtime.getURL('models/');
const WASM_BASE = chrome.runtime.getURL('wasm/');
const cache = new Map<string, ImageReply>();
let pending = 0;

// Warm up WASM SIMD + BlazeFace + faceres immediately when offscreen starts, and publish the outcome so
// the options popup can say why images stay covered when the models cannot load.
// Offscreen documents only get chrome.runtime here (no storage API object in Chrome 159), so health goes through
// the background. A missing API must never abort this script: the message listener below would never register
// and every image would fail with "Receiving end does not exist".
// The background service worker may still be waking up when this document starts, so an early report can be
// dropped. Retry a few times; the popup reads the latest value.
let health: DetectorHealth = { state: 'loading' };
let healthSent = 0;
const reportHealth = (next: DetectorHealth, attempt = 0) => {
  health = next;
  try {
    void chrome.runtime.sendMessage({ type: 'health', health: next }).then(() => { healthSent = Date.now(); }).catch(() => {
      // The service worker may still be waking; a later analyse message re-sends this anyway.
      if (attempt < 3) setTimeout(() => reportHealth(next, attempt + 1), 1200 * (attempt + 1));
    });
  } catch { /* detection matters more */ }
};
reportHealth({ state: 'loading' });
void preloadFastModels(MODEL_BASE, WASM_BASE)
  .then(() => reportHealth({ state: 'ready', backend: fastBackend() ?? 'unknown' }))
  .catch(error => reportHealth({ state: 'unavailable',
    error: error instanceof Error ? error.message.slice(0, 64) : 'models did not load' }));

function isSafeRemoteUrl(rawUrl: string): boolean {
  if (rawUrl.startsWith('data:')) return true;
  try {
    const url = new URL(rawUrl);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.localhost') || host.includes(':')
      || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')) return false;
    return true;
  } catch {
    return false;
  }
}

const DATA_IMAGE = /^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/=]+)$/;

async function imageBlob(source: string): Promise<Blob> {
  // Inline page images are already in memory; decoding them here avoids a fetch the extension CSP blocks.
  const inline = DATA_IMAGE.exec(source);
  if (inline) {
    const bytes = Uint8Array.from(atob(inline[2]), char => char.charCodeAt(0));
    if (bytes.byteLength > MAX_BYTES) throw new Error('Image too large');
    return new Blob([bytes], { type: `image/${inline[1]}` });
  }
  const response = await fetch(source, { credentials: 'omit', redirect: 'follow',
    signal: AbortSignal.timeout(8000), cache: 'force-cache', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (response.url && !isSafeRemoteUrl(response.url)) throw new Error('Blocked redirect');
  const type = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(type))
    throw new Error('Unsupported format');
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('Image too large');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Unreadable response');
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); throw new Error('Image too large'); }
    chunks.push(value as Uint8Array<ArrayBuffer>);
  }
  return new Blob(chunks, { type });
}

async function process(message: ImageRequest): Promise<ImageReply> {
  const cached = cache.get(message.source);
  if (cached) return { ...cached, elapsedMs: 0 };
  const started = performance.now();
  const blob = await imageBlob(message.source);
  const settings = normalizeSettings(message.settings);
  const scan = await fastDetectBlob(blob, settings, MODEL_BASE, WASM_BASE,
    message.width && message.height ? { width: message.width, height: message.height } : undefined);
  const totalMs = Math.max(1, Math.round(performance.now() - started));
  const reply: ImageReply = {
    ok: true,
    protected: scan.keepBlurred,
    keepBlurred: scan.keepBlurred,
    classification: scan.classification,
    score: scan.score,
    count: scan.femaleCount,
    regions: scan.regions,
    elapsedMs: totalMs,
    backend: scan.backend,
  };
  if (cache.size >= 300) cache.delete(cache.keys().next().value!);
  cache.set(message.source, reply);
  return reply;
}

chrome.runtime.onMessage.addListener((message: ImageRequest & { target?: string }, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message.target !== 'offscreen' || message.type !== 'analyze') return;
  // A dropped first report would otherwise leave the popup saying "loading" for the life of the profile.
  if (Date.now() - healthSent > 3_000) reportHealth(health);
  if (pending >= 80) { respond({ ok: false, error: 'Queue full' }); return; }
  pending++;
  void process(message)
    .then(respond)
    .catch(err => respond({ ok: false, error: err instanceof Error ? err.message.slice(0, 48) : 'Scan failed' }))
    .finally(() => { pending--; });
  return true;
});
