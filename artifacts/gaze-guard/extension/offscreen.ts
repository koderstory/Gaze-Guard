import { fastScanBlob } from './fast-scan';
import type { ImageRequest, ImageReply } from './messages';

const MAX_BYTES = 12 * 1024 * 1024;
let pending = 0;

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
  const started = performance.now();
  const blob = await imageBlob(message.source);
  const scan = await fastScanBlob(blob);
  const totalMs = Math.max(1, Math.round(performance.now() - started));
  return {
    ok: true,
    protected: scan.keepBlurred,
    keepBlurred: scan.keepBlurred,
    classification: scan.classification,
    skinPercent: scan.skinPercent,
    elapsedMs: totalMs,
    backend: 'fast-scan',
  };
}

chrome.runtime.onMessage.addListener((message: ImageRequest & { target?: string }, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message.target !== 'offscreen' || message.type !== 'analyze') return;
  if (pending >= 80) { respond({ ok: false, error: 'Queue full' }); return; }
  pending++;
  void process(message)
    .then(respond)
    .catch(err => respond({ ok: false, error: err instanceof Error ? err.message.slice(0, 48) : 'Scan failed' }))
    .finally(() => { pending--; });
  return true;
});
