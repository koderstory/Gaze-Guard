import { detectImage, renderProtectedImage } from '../src/shared/detector';
import { normalizeSettings } from '../src/shared/settings';
import type { ImageRequest, ImageReply } from './messages';

const MAX_BYTES = 12 * 1024 * 1024;
let tasks: Promise<unknown> = Promise.resolve();
let pending = 0;

async function imageBlob(source: string): Promise<Blob> {
  const response = await fetch(source, { credentials: 'omit', redirect: 'error',
    signal: AbortSignal.timeout(15000), cache: 'no-store', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('The image server refused access.');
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
  // Do not clear an animated original after checking only its first frame.
  const signature = new TextDecoder('latin1').decode(await blob.arrayBuffer());
  if ((type === 'image/webp' && signature.includes('ANIM')) || (type === 'image/png' && signature.includes('acTL'))
    || (type === 'image/avif' && signature.slice(0, 60).includes('avis')))
    throw new Error('Animated images are not supported in this release.');
  return blob;
}

async function process(message: ImageRequest): Promise<ImageReply> {
  const blob = await imageBlob(message.source);
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (image.naturalWidth * image.naturalHeight > 32_000_000) throw new Error('Image dimensions exceed the analysis limit.');
    const settings = normalizeSettings(message.settings);
    const result = await detectImage(image, settings, chrome.runtime.getURL('models/'));
    if (!result.protectedPeople) return { ok: true, protected: false, count: 0 };
    const canvas = renderProtectedImage(image, result, settings);
    return { ok: true, protected: true, count: result.protectedPeople, dataUrl: canvas.toDataURL('image/png') };
  } finally { URL.revokeObjectURL(url); }
}

chrome.runtime.onMessage.addListener((message: ImageRequest & { target?: string }, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message.target !== 'offscreen' || message.type !== 'analyze') return;
  if (pending >= 80) { respond({ ok: false, error: 'Local analysis queue is full. Reload this page to retry.' }); return; }
  pending++;
  const task = tasks.then(() => process(message));
  tasks = task.catch(() => {});
  task.then(respond).catch(() => respond({ ok: false, error: 'Image analysis failed or this image format is unsupported.' }))
    .finally(() => { pending--; });
  return true;
});
