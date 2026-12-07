import { DEFAULT_SETTINGS, isExcluded, normalizeSettings, type ProtectionSettings } from '../src/shared/settings';
import type { ImageReply } from './messages';

let settings = DEFAULT_SETTINGS;
let active = true;
let generation = 0;
let queued = new Set<HTMLElement>();
let running = 0;
const MAX_CONCURRENT = 2;
const results = new Map<string, ImageReply>();
const states = new Map<HTMLElement, { key: string; original: string; priority: string; kind: 'img' | 'background' | 'video'; generation: number; replacement?: string; originalFilter?: string; filterPriority?: string }>();

function setRootState() {
  active = settings.enabled && !isExcluded(location.hostname, settings);
  document.documentElement?.toggleAttribute('data-gg-disabled', !active);
  document.documentElement?.toggleAttribute('data-gg-no-pending', !settings.hideWhileScanning);
}
const style = document.createElement('style');
style.textContent = 'html[data-gg-no-pending] img:not([data-gg-blocked]),html[data-gg-no-pending] video[poster]{visibility:visible!important}';
function attachStyle() { if (document.documentElement && !style.isConnected) document.documentElement.append(style); setRootState(); }

function restore(element: HTMLElement) {
  const state = states.get(element);
  if (state) {
    const property = state.kind === 'img' ? 'content' : state.kind === 'video' ? '--gg-unused' : 'background-image';
    if (state.original) element.style.setProperty(property, state.original, state.priority);
    else element.style.removeProperty(property);
    if (state.kind === 'video') {
      (element as HTMLVideoElement).poster = state.original;
      if (state.originalFilter) element.style.setProperty('filter', state.originalFilter, state.filterPriority);
      else element.style.removeProperty('filter');
    }
  }
  for (const attr of ['data-gg-ready', 'data-gg-blocked', 'data-gg-background-pending', 'data-gg-video-ready']) element.removeAttribute(attr);
  states.delete(element);
}

function getSource(element: HTMLElement): { source: string; kind: 'img' | 'background' | 'video' } | null {
  if (element instanceof HTMLImageElement) {
    if (!element.complete || !element.naturalWidth) return null;
    return { source: element.currentSrc || element.src, kind: 'img' };
  }
  if (element instanceof HTMLVideoElement) {
    const saved = states.get(element);
    // No playing video filtering: release visibility when playback starts.
    if (!element.paused || element.currentTime > 0 || !element.poster) {
      element.setAttribute('data-gg-video-ready', ''); return null;
    }
    return { source: saved?.original || element.poster, kind: 'video' };
  }
  const saved = states.get(element);
  if (saved?.kind === 'background') return { source: saved.key, kind: 'background' };
  const bg = getComputedStyle(element).backgroundImage;
  const match = /^url\(["']?(.*?)["']?\)$/.exec(bg);
  return match?.[1] ? { source: match[1], kind: 'background' } : null;
}

function enqueue(element: HTMLElement) {
  if (!active || !element.isConnected || element === style) return;
  const source = getSource(element);
  if (!source) return;
  const state = states.get(element);
  if (state?.key === source.source && state.generation === generation) return;
  if (state) restore(element);
  const rect = element.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  // Leave icons covered until inspected, but prioritize only viewport-adjacent media.
  observer.observe(element);
  if (rect.bottom >= -300 && rect.top <= innerHeight + 600) {
    queued.add(element);
    if (source.kind === 'background' && settings.hideWhileScanning) element.setAttribute('data-gg-background-pending', '');
    pump();
  }
}
const observer = new IntersectionObserver(entries => {
  for (const entry of entries) if (entry.isIntersecting && active) { queued.add(entry.target as HTMLElement); }
  pump();
}, { rootMargin: '500px' });

function pump() {
  while (running < MAX_CONCURRENT && queued.size && active) {
    const element = queued.values().next().value!;
    queued.delete(element);
    const source = getSource(element);
    if (!source || !element.isConnected) continue;
    const previous = states.get(element);
    if (previous?.key === source.source && previous.generation === generation) continue;
    const property = source.kind === 'img' ? 'content' : 'background-image';
    const state: NonNullable<ReturnType<typeof states.get>> = {
      key: source.source, kind: source.kind, generation,
      original: source.kind === 'video' ? (element as HTMLVideoElement).poster : element.style.getPropertyValue(property),
      priority: element.style.getPropertyPriority(property),
      originalFilter: element.style.getPropertyValue('filter'),
      filterPriority: element.style.getPropertyPriority('filter'),
    };
    states.set(element, state);
    if (source.kind === 'img') element.removeAttribute('data-gg-ready');
    if (source.kind === 'background' && settings.hideWhileScanning) element.setAttribute('data-gg-background-pending', '');
    running++;
    void analyze(source.source).then(reply => {
      if (states.get(element) !== state || state.generation !== generation || !active) return;
      if (element instanceof HTMLVideoElement && (!element.paused || element.currentTime > 0)) {
        element.setAttribute('data-gg-video-ready', '');
        return; // Thumbnail processing must never conceal a now-playing video.
      }
      // Ignore results for replaced src/srcset resources.
      if (element instanceof HTMLImageElement && (element.currentSrc || element.src) !== state.key) {
        restore(element); enqueue(element); return;
      }
      if (reply.ok && reply.protected && reply.dataUrl) {
        if (source.kind === 'img') element.style.setProperty('content', `url("${reply.dataUrl}")`, 'important');
        if (source.kind === 'background') element.style.setProperty('background-image', `url("${reply.dataUrl}")`, 'important');
        if (source.kind === 'video') {
          state.replacement = reply.dataUrl;
          (element as HTMLVideoElement).poster = reply.dataUrl;
        }
      } else if (!reply.ok && settings.blockOnError) {
        if (source.kind === 'img') element.setAttribute('data-gg-blocked', '');
        if (source.kind === 'background') element.style.setProperty('background-image', 'linear-gradient(#243d36,#243d36)', 'important');
        if (source.kind === 'video') element.style.setProperty('filter', 'brightness(0)', 'important');
      }
      if (source.kind === 'img') element.setAttribute('data-gg-ready', '');
      if (source.kind === 'video') element.setAttribute('data-gg-video-ready', '');
      element.removeAttribute('data-gg-background-pending');
    }).finally(() => { running--; pump(); });
  }
}

async function analyze(source: string): Promise<ImageReply> {
  const cached = results.get(source);
  if (cached) return cached;
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'analyze', source }) as ImageReply;
    if (!reply) throw new Error('Detector unavailable.');
    if (results.size >= 80) results.delete(results.keys().next().value!);
    // Only short-lived per-page memory, never Chrome storage / browsing history.
    results.set(source, reply);
    return reply;
  } catch { return { ok: false, error: 'Local detector unavailable.' }; }
}

function scan(root: ParentNode) {
  if (!active) return;
  if (root instanceof HTMLElement) enqueue(root);
  root.querySelectorAll<HTMLElement>('img,video[poster],[style*="background"],[class]').forEach(el => {
    // Only leaf / shallow candidates, not every descendant of huge application roots.
    if (el instanceof HTMLImageElement || el instanceof HTMLVideoElement || el.childElementCount < 4) enqueue(el);
  });
}
const mutations = new MutationObserver(records => {
  attachStyle();
  for (const record of records) {
    if (record.type === 'childList') for (const node of record.addedNodes) {
      if (node instanceof HTMLElement) scan(node);
    }
    if (record.type === 'attributes' && record.target instanceof HTMLElement) {
      const element = record.target;
      if (element instanceof HTMLImageElement && (record.attributeName === 'src' || record.attributeName === 'srcset')) {
        restore(element);
      }
      if (element instanceof HTMLVideoElement && record.attributeName === 'poster') {
        const old = states.get(element);
        if (old?.replacement === element.poster) continue;
        if (old) old.original = element.poster;
        restore(element);
      }
      if (record.attributeName === 'class' || record.attributeName === 'style') scan(element);
      else enqueue(element);
    }
  }
  // Drop removed media and its source from page-local memory.
  for (const [element, state] of states) if (!element.isConnected) {
    states.delete(element); observer.unobserve(element); results.delete(state.key); queued.delete(element);
  }
});
mutations.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'srcset', 'class', 'style', 'poster'] });
document.addEventListener('load', event => {
  if (event.target instanceof HTMLImageElement) enqueue(event.target);
}, true);
document.addEventListener('error', event => {
  if (!(event.target instanceof HTMLImageElement)) return;
  if (settings.blockOnError) event.target.setAttribute('data-gg-blocked', '');
  event.target.setAttribute('data-gg-ready', '');
}, true);
document.addEventListener('play', event => {
  if (event.target instanceof HTMLVideoElement) {
    const state = states.get(event.target);
    if (state?.originalFilter) event.target.style.setProperty('filter', state.originalFilter, state.filterPriority);
    else event.target.style.removeProperty('filter');
    event.target.setAttribute('data-gg-video-ready', '');
  }
}, true);
window.addEventListener('resize', () => scan(document));

async function refresh(next?: ProtectionSettings) {
  generation++; results.clear(); queued.clear();
  for (const element of states.keys()) restore(element);
  settings = next ?? normalizeSettings((await chrome.storage.local.get('settings')).settings);
  attachStyle(); scan(document);
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) void refresh(normalizeSettings(changes.settings.newValue));
});
void refresh();
document.addEventListener('DOMContentLoaded', () => { attachStyle(); scan(document); }, { once: true });
