/// <reference types="chrome" />
import { isProtectedSite } from '../src/src/shared/settings';
import { loadSettings } from './storage';
import type { ExtensionRequest, ImageRequest, ImageReply } from './messages';

// Structural view of the extension APIs this worker uses, so the module never depends on the ambient chrome
// declaration being part of whichever program compiles it.
type MessageSender = { id?: string; url?: string; tab?: { id?: number } };
type ExtensionApi = {
  runtime: {
    id: string;
    lastError?: { message?: string };
    ContextType: { OFFSCREEN_DOCUMENT: string };
    getContexts(query: { contextTypes: string[] }): Promise<unknown[]>;
    onInstalled: { addListener(listener: (details: { reason: string }) => unknown): void };
    onMessage: { addListener(listener: (message: ExtensionRequest & { target?: string },
      sender: MessageSender, respond: (reply?: ImageReply) => void) => boolean): void };
    openOptionsPage(): Promise<void>;
    sendMessage(payload: unknown, callback: (reply?: ImageReply) => void): void;
  };
  offscreen: {
    Reason: { BLOBS: string; WORKERS: string };
    createDocument(options: { url: string; reasons: string[]; justification: string }): Promise<void>;
  };
  storage: { session: {
    set(items: Record<string, unknown>): Promise<void>;
    get(key: string): Promise<Record<string, { state?: string } | undefined>>;
  } };
  commands: { onCommand: { addListener(listener: (command: string) => void): void } };
  contextMenus: {
    removeAll(callback?: () => void): void;
    create(properties: { id: string; title: string; contexts: string[] }): void;
    onClicked: { addListener(listener: (info: { menuItemId?: string | number; srcUrl?: string },
      tab?: { id?: number }) => void): void };
  };
  tabs: {
    query(query: { active: boolean; currentWindow: boolean }): Promise<Array<{ id?: number }>>;
    sendMessage(tabId: number, message: { type: string; src?: string }): Promise<unknown>;
  };
  action: {
    setBadgeBackgroundColor(options: { tabId: number; color: string }): Promise<void>;
    setBadgeText(options: { tabId: number; text: string }): Promise<void>;
  };
};
const chrome = (globalThis as { chrome: ExtensionApi }).chrome;

let creating: Promise<void> | undefined;
// Badge writes are per-tab; re-issuing them for every image cost two IPC round trips per thumbnail.
const badged = new Set<number>();
async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] });
  // Never leave the popup with nothing to show while a reused document reports its own state.
  const stored = await chrome.storage.session.get('detectorHealth')
    .catch((): Record<string, { state?: string } | undefined> => ({}));
  if (!stored?.detectorHealth) void chrome.storage.session.set({ detectorHealth: { state: 'loading' } }).catch(() => {});
  if (contexts.length) return;
  if (!creating) creating = chrome.offscreen.createDocument({
    url: 'offscreen.html', reasons: [chrome.offscreen.Reason.BLOBS, chrome.offscreen.Reason.WORKERS],
    justification: 'Decode image blobs and run locally bundled appearance and body detection without blocking websites.',
  }).finally(() => { creating = undefined; });
  await creating;
}

chrome.runtime.onInstalled.addListener(async details => {
  // Recreated on every update as well as install, so the id never has to be migrated by hand.
  chrome.contextMenus.removeAll(() => chrome.contextMenus.create({
    id: 'gg-cover-image', title: 'Gaze Guard: cover this image', contexts: ['image'],
  }));
  if (details.reason === 'install') await chrome.runtime.openOptionsPage();
});

// Escape hatch for an image the detector missed: pin it covered for the life of the page.
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== 'gg-cover-image' || !info.srcUrl || tab?.id === undefined) return;
  void chrome.tabs.sendMessage(tab.id, { type: 'pin-cover', src: info.srcUrl }).catch(() => {});
});

// Keyboard panic cover. The toolbar button in the popup reuses the same content-script command.
chrome.commands.onCommand.addListener(command => {
  if (command !== 'cover-page') return;
  void (async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id !== undefined) await chrome.tabs.sendMessage(tab.id, { type: 'cover' });
  })().catch(() => {});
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

chrome.runtime.onMessage.addListener((message: ExtensionRequest & { target?: string }, sender, respond) => {
  if (message.target === 'offscreen') return false;
  // The offscreen detector cannot reach chrome.storage in current Chrome, so it reports health here.
  if (message.type === 'health') {
    if (sender.id === chrome.runtime.id) void chrome.storage.session.set({ detectorHealth: message.health }).catch(() => {});
    return false;
  }
  if (message.type === 'counters') {
    const tabId = sender.tab?.id;
    if (sender.id === chrome.runtime.id && tabId !== undefined) {
      void chrome.storage.session.set({ [`counters:${tabId}`]: message.counts }).catch(() => {});
    }
    return false;
  }
  if (message.type !== 'analyze') return false;
  if (sender.id !== chrome.runtime.id || !sender.tab || !sender.url) {
    respond({ ok: false, error: 'Image requests must come from a protected web page.' }); return false;
  }
  const tabId = sender.tab.id;
  void (async (): Promise<ImageReply> => {
    const settings = await loadSettings();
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
