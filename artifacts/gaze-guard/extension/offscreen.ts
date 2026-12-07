import { detectImage, preloadModels, renderProtectedImage } from '../src/shared/detector';
import { normalizeSettings } from '../src/shared/settings';
import type { ImageRequest, ImageReply } from './messages';

const MAX_BYTES = 12 * 1024 * 1024;
let pending = 0;

// Warm up local models immediately when the offscreen document starts.
void preloadModels(chrome.runtime.getURL('models/')).catch(() => {});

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

async function imageBlob(source: string): Promise<Blob> {
  const response = await fetch(source, { credentials: 'omit', redirect: 'follow',
    signal: AbortSignal.timeout(12000), cache: 'force-cache', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('The image server refused access.');
  if (response.url && !isSafeRemoteUrl(response.url)) throw new Error('Redirected to an unsupported address.');
  const type = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(type))
    throw new Error('Unsupported or animated image format. Only static JPEG, PNG, WebP and AVIF are supported.');
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('Image too large.');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Image could not be read.');
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); throw new Error('Image too large.'); }
    chunks.push(value as Uint8Array<ArrayBuffer>);
  }
  const blob = new Blob(chunks, { type });
  // Only inspect the header bytes for animation markers instead of decoding the entire file as latin1.
  const headerText = new TextDecoder('latin1').decode(await blob.slice(0, 1024).arrayBuffer());
  if ((type === 'image/webp' && headerText.includes('ANIM')) || (type === 'image/png' && headerText.includes('acTL'))
    || (type === 'image/avif' && headerText.slice(0, 60).includes('avis')))
    throw new Error('Animated images are not supported in this release.');
  return blob;
}

async function process(message: ImageRequest): Promise<ImageReply> {
  // Fetch and decode run concurrently across images; detectImage() serializes only the ML inference step.
  const blob = await imageBlob(message.source);
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (image.naturalWidth * image.naturalHeight > 32_000_000) throw new Error('Image dimensions exceed the analysis limit.');
    const settings = normalizeSettings(message.settings);
    const result = await detectImage(image, settings, chrome.runtime.getURL('models/'));
    if (!result.protectedPeople) {
      return {
        ok: true, protected: false, count: 0,
        classification: result.classification, elapsedMs: result.elapsedMs, backend: result.backend,
      };
    }
    const canvas = renderProtectedImage(image, result, settings);
    const encoded = canvas.toDataURL('image/webp', 0.85);
    const dataUrl = encoded.startsWith('data:image/webp') ? encoded : canvas.toDataURL('image/jpeg', 0.88);
    return {
      ok: true, protected: true, count: result.protectedPeople,
      classification: result.classification, elapsedMs: result.elapsedMs, backend: result.backend, dataUrl,
    };
  } finally { URL.revokeObjectURL(url); }
}

chrome.runtime.onMessage.addListener((message: ImageRequest & { target?: string }, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message.target !== 'offscreen' || message.type !== 'analyze') return;
  if (pending >= 80) { respond({ ok: false, error: 'Queue full' }); return; }
  pending++;
  void process(message)
    .then(respond)
    .catch(err => respond({ ok: false, error: err instanceof Error ? err.message.slice(0, 64) : 'Analysis failed' }))
    .finally(() => { pending--; });
  return true;
});
