/// <reference types="chrome" />
import { DEFAULT_SETTINGS, isProtectedSite, normalizeSettings } from '../src/shared/settings';
import type { ImageRequest, ImageReply } from './messages';

let creating: Promise<void> | undefined;
// Badge writes are per-tab; re-issuing them for every image cost two IPC round trips per thumbnail.
const badged = new Set<number>();
async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] });
  if (contexts.length) return;
  if (!creating) creating = chrome.offscreen.createDocument({
    url: 'offscreen.html', reasons: [chrome.offscreen.Reason.BLOBS, chrome.offscreen.Reason.WORKERS],
    justification: 'Decode image blobs and run locally bundled appearance and body detection without blocking websites.',
  }).finally(() => { creating = undefined; });
  await creating;
}

chrome.runtime.onInstalled.addListener(async details => {
  const current = await chrome.storage.local.get('settings');
  if (!current.settings) await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
  if (details.reason === 'install') await chrome.runtime.openOptionsPage();
});

function sendToOffscreen(payload: ImageRequest & { target: 'offscreen' }): Promise<ImageReply> {
  return new Promise<ImageReply>(resolve => {
    chrome.runtime.sendMessage(payload, (reply: ImageReply | undefined) => {
      const err = chrome.runtime.lastError;
      if (err || !reply) {
        resolve({ ok: false, error: err?.message?.slice(0, 64) || 'Offscreen detector unavailable' });
        return;
      }
      resolve(reply);
    });
  });
}

chrome.runtime.onMessage.addListener((message: ImageRequest & { target?: string }, sender, respond) => {
  if (message.target === 'offscreen' || message.type !== 'analyze') return false;
  if (sender.id !== chrome.runtime.id || !sender.tab || !sender.url) {
    respond({ ok: false, error: 'Image requests must come from a protected web page.' }); return false;
  }
  const tabId = sender.tab.id;
  void (async (): Promise<ImageReply> => {
    const settings = normalizeSettings((await chrome.storage.local.get('settings')).settings);
    if (!settings.enabled || !isProtectedSite(new URL(sender.url!).hostname, settings)) return { ok: true, protected: false };
    if (typeof message.source !== 'string' || message.source.length > 6_000_000) throw new Error('Image exceeds the local analysis size limit.');
    if (!/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(message.source)) {
      const url = new URL(message.source);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Unsupported image address.');
      // This is an image-only broker, never a general page-access or credential proxy.
      const host = url.hostname.toLowerCase();
      if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.localhost') || host.includes(':')
        || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('['))
        throw new Error('Local-network image addresses are not fetched.');
    }
    await ensureOffscreen();
    const reply = await sendToOffscreen({
      target: 'offscreen', type: 'analyze', source: message.source, settings,
    });
    if (reply.ok && reply.protected && tabId !== undefined && !badged.has(tabId)) {
      badged.add(tabId);
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#37745f' });
      await chrome.action.setBadgeText({ tabId, text: 'ON' });
    }
    return reply;
  })().then(respond).catch(err => respond({ ok: false, error: err instanceof Error ? err.message.slice(0, 64) : 'Analysis failed' }));
  return true;
});
