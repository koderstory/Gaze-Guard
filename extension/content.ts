/// <reference types="chrome" />
import { BACKGROUND_PROBE_SELECTOR, MAX_BACKGROUND_PROBES, shouldDiscoverBackground } from '../src/src/shared/backgrounds';
import { isAnimatedImage } from '../src/src/shared/media';
import { backgroundFit, drawnImageBox, firstBackgroundUrl, shouldScanImage } from '../src/src/shared/geometry';
import { DEFAULT_SETTINGS, isProtectedSite, normalizeSettings, resolveSettings } from '../src/src/shared/settings';
import { loadSettings, subscribeSettings } from './storage';
import type { PageCounts } from '../src/src/shared/counters';
import { explainError } from '../src/src/shared/reasons';
import type { ImageReply, NormalizedRegion } from './messages';

// Structural view of the extension APIs this script uses, so the module never depends on the ambient chrome
// declaration being part of whichever program compiles it.
type ExtensionApi = {
  runtime: {
    lastError?: { message?: string };
    sendMessage(message: unknown, callback?: (reply?: ImageReply) => void): Promise<unknown>;
    getURL(path: string): string;
    onMessage: { addListener(listener: (message: unknown) => void): void };
  };
};
const chrome = (globalThis as { chrome: ExtensionApi }).chrome;

let settings = DEFAULT_SETTINGS;
let active = true;
let generation = 0;
const queued = new Set<HTMLElement>();
let running = 0;
const MAX_CONCURRENT = 6;
const results = new Map<string, ImageReply>();
const inFlight = new Map<string, Promise<ImageReply>>();
const flags = new WeakMap<HTMLElement, HTMLSpanElement>();
const masks = new WeakMap<HTMLElement, HTMLDivElement>();
const states = new Map<HTMLElement, { key: string; original: string; priority: string; kind: 'img' | 'background' | 'video'; generation: number; cells?: NormalizedRegion[]; natural?: NaturalSize | null; originalFilter?: string; filterPriority?: string }>();

let counts: PageCounts = { scanned: 0, covered: 0, failed: 0 };
let countsTimer: number | undefined;

/** Feed the popup's per-page tally. Debounced: one thumbnail row would otherwise flood the background. */
function bump(field: keyof PageCounts) {
  counts = { ...counts, [field]: counts[field] + 1 };
  window.clearTimeout(countsTimer);
  countsTimer = window.setTimeout(() => {
    try { void chrome.runtime.sendMessage({ type: 'counters', counts }).catch(() => {}); } catch { /* page is unloading */ }
  }, 400);
}

type FlagState = 'scanning' | 'no_human' | 'human_likely' | 'needs_check' | 'male_inside' | 'female_inside' | 'uncertain' | 'error';

function setFlag(element: HTMLElement, flagState: FlagState, label: string) {
  if (!active || !element.isConnected) return;
  // Badges are diagnostics only; with them off the page shows no detection text at all.
  if (!settings.showBadges) { clearFlag(element); return; }
  const host = element.parentElement;
  if (!host) return;
  let badge = flags.get(element);
  if (!badge || badge.parentElement !== host) {
    badge?.remove();
    badge = document.createElement('span');
    badge.setAttribute('data-gg-flag', '');
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.append(badge);
    flags.set(element, badge);
  }
  badge.setAttribute('data-gg-flag-state', flagState);
  badge.textContent = label;
}

function clearFlag(element: HTMLElement) {
  const badge = flags.get(element);
  if (badge) {
    badge.remove();
    flags.delete(element);
  }
}

function clearMasks(element: HTMLElement) {
  const container = masks.get(element);
  if (container) {
    container.remove();
    masks.delete(element);
  }
}

const reveals = new WeakMap<HTMLElement, HTMLButtonElement>();

/** Unreadable media names its reason and offers a per-image way to show it anyway. */
function markBlocked(element: HTMLElement, reason: string) {
  element.setAttribute('data-gg-blocked', '');
  if (reveals.has(element)) return;
  const host = element.parentElement;
  if (!host) return;
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  const button = document.createElement('button');
  button.setAttribute('data-gg-reveal', '');
  button.type = 'button';
  button.textContent = `Show anyway — ${reason}`;
  button.addEventListener('click', () => {
    element.removeAttribute('data-gg-blocked');
    element.setAttribute('data-gg-revealed', '');
    button.remove();
    reveals.delete(element);
    clearFlag(element);
  });
  host.append(button);
  reveals.set(element, button);
}

const FULL: NormalizedRegion[] = [{ x: 0, y: 0, width: 1, height: 1 }];
type NaturalSize = { width: number; height: number };

/** Natural size of a CSS background or video poster; probed once per URL so regions can be mapped onto it. */
const naturals = new Map<string, Promise<NaturalSize | null>>();
function naturalSize(url: string): Promise<NaturalSize | null> {
  let probe = naturals.get(url);
  if (!probe) {
    probe = new Promise<NaturalSize | null>(resolve => {
      const image = new Image();
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => resolve(null);
      image.src = url;
    });
    naturals.set(url, probe);
  }
  return probe;
}

/** object-fit/position and background-size/position decide where the drawn image sits inside the box. */
function drawnBox(element: HTMLElement, natural?: NaturalSize | null) {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const replaces = element instanceof HTMLImageElement || element instanceof HTMLVideoElement;
  let native: NaturalSize;
  if (element instanceof HTMLImageElement) native = { width: element.naturalWidth, height: element.naturalHeight };
  else if (element instanceof HTMLVideoElement && element.videoWidth) native = { width: element.videoWidth, height: element.videoHeight };
  else native = natural ?? { width: rect.width, height: rect.height };
  const fit = replaces ? style.objectFit : backgroundFit(style.backgroundSize || '');
  const position = replaces ? style.objectPosition : style.backgroundPosition || '50% 50%';
  return { ...drawnImageBox({ width: rect.width, height: rect.height }, native, fit, position), rect };
}

/** Cover each rectangle and never the head, so it stays sharp. Returns false if geometry is unusable. */
function applyMasks(element: HTMLElement, regions: NormalizedRegion[], natural?: NaturalSize | null): boolean {
  const host = element.parentElement;
  if (!host || !active || !element.isConnected) return false;
  const box = drawnBox(element, natural);
  if (!(box.width > 0 && box.height > 0)) return false;
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  let container = masks.get(element);
  if (!container) {
    container = document.createElement('div');
    container.setAttribute('data-gg-mask', '');
    masks.set(element, container);
  }
  if (container.parentElement !== host) host.append(container);
  const hostRect = host.getBoundingClientRect();
  Object.assign(container.style, {
    left: `${box.rect.left - hostRect.left - host.clientLeft + host.scrollLeft}px`,
    top: `${box.rect.top - hostRect.top - host.clientTop + host.scrollTop}px`,
    width: `${box.rect.width}px`,
    height: `${box.rect.height}px`,
  });
  container.replaceChildren(...regions.map(region => {
    const cell = document.createElement('i');
    cell.style.left = `${box.left + region.x * box.width}px`;
    cell.style.top = `${box.top + region.y * box.height}px`;
    cell.style.width = `${region.width * box.width}px`;
    cell.style.height = `${region.height * box.height}px`;
    return cell;
  }));
  return true;
}

function formatReplyFlag(reply: ImageReply): { state: FlagState; label: string } {
  if (!reply.ok) {
    return { state: 'error', label: `Error: ${reply.error || 'Failed'}` };
  }
  const pct = typeof reply.score === 'number' && reply.score > 0 ? ` ${reply.score}%` : '';
  const ms = typeof reply.elapsedMs === 'number'
    ? (reply.elapsedMs === 0 ? ' · cached' : ` · ${reply.elapsedMs}ms`)
    : '';
  const engine = reply.backend ? ` (${reply.backend})` : '';
  switch (reply.classification) {
    case 'no_human': return { state: 'no_human', label: `No human${ms}${engine}` };
    case 'male_inside': return { state: 'male_inside', label: `Male inside${pct}${ms}${engine}` };
    case 'female_inside': return { state: 'female_inside', label: `Female inside${pct}${ms}${engine}` };
    case 'uncertain': return { state: 'uncertain', label: `Uncertain${pct}${ms}${engine}` };
    default: return reply.protected
      ? { state: 'female_inside', label: `Female inside${pct}${ms}${engine}` }
      : { state: 'no_human', label: `No human${ms}${engine}` };
  }
}

function setRootState() {
  active = settings.enabled && isProtectedSite(location.hostname, settings);
  const root = document.documentElement;
  root?.toggleAttribute('data-gg-disabled', !active);
  root?.toggleAttribute('data-gg-no-pending', !settings.hideWhileScanning);
  root?.toggleAttribute('data-gg-solid', settings.style === 'solid');
  // Written only when it changes: this element is inside the observed mutation subtree.
  const blur = `${settings.blurStrength}px`;
  if (root && root.style.getPropertyValue('--gg-blur') !== blur) root.style.setProperty('--gg-blur', blur);
}
const style = document.createElement('style');
style.textContent = 'html[data-gg-no-pending] img:not([data-gg-blocked]),html[data-gg-no-pending] video[poster]{filter:none}';
function attachStyle() { if (document.documentElement && !style.isConnected) document.documentElement.append(style); setRootState(); }

function restore(element: HTMLElement) {
  const state = states.get(element);
  if (state) {
    const property = state.kind === 'img' ? 'content'
      : (state.kind === 'video' ? '--gg-unused' : 'background-image');
    if (state.original) element.style.setProperty(property, state.original, state.priority);
    else element.style.removeProperty(property);
    if (state.kind === 'video') {
      (element as HTMLVideoElement).poster = state.original;
      if (state.originalFilter) element.style.setProperty('filter', state.originalFilter, state.filterPriority);
      else element.style.removeProperty('filter');
    }
  }
  for (const attr of ['data-gg-ready', 'data-gg-blocked', 'data-gg-flagged-blur', 'data-gg-masked', 'data-gg-background-pending', 'data-gg-video-ready', 'data-gg-video-cover', 'data-gg-animated-cover']) element.removeAttribute(attr);
  reveals.get(element)?.remove();
  reveals.delete(element);
  clearMasks(element);
  clearFlag(element);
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
  // Multiple layers and unquoted or quoted urls both come through; the topmost image layer wins.
  const source = firstBackgroundUrl(getComputedStyle(element).backgroundImage);
  return source ? { source, kind: 'background' } : null;
}

function isSkippableSource(source: string): boolean {
  if (!source || source.startsWith('data:image/svg') || source.startsWith('blob:')) return true;
  return /\.svg(?:$|[?#])/i.test(source);
}

function markReady(element: HTMLElement, kind: 'img' | 'background' | 'video') {
  if (kind === 'img') element.setAttribute('data-gg-ready', '');
  if (kind === 'video') element.setAttribute('data-gg-video-ready', '');
  element.removeAttribute('data-gg-background-pending');
}

function isOnScreen(rect: DOMRect): boolean {
  return rect.width > 0 && rect.height > 0
    && rect.bottom > 0 && rect.top < window.innerHeight
    && rect.right > 0 && rect.left < window.innerWidth;
}

function enqueue(element: HTMLElement) {
  if (!active || !element.isConnected || element === style) return;
  // Revealed by hand: leave it alone until the page reloads.
  if (element.hasAttribute('data-gg-revealed')) return;
  if (element instanceof HTMLImageElement) {
    // Always observe images so late-layout or lazy-loaded thumbnails (e.g. YouTube) are never missed.
    observer.observe(element);
    if (!element.complete) return;
    if (!element.naturalWidth || !element.naturalHeight) {
      markReady(element, 'img');
      return;
    }
  }
  const source = getSource(element);
  if (!source) return;
  // Animated formats have no single frame to judge, so the opt-in covers them outright.
  if (settings.coverPlayingVideo && isAnimatedImage(source.source)) {
    element.setAttribute('data-gg-animated-cover', '');
    element.setAttribute('data-gg-ready', '');
    return;
  }
  if (isSkippableSource(source.source)) {
    markReady(element, source.kind);
    return;
  }
  const rect = element.getBoundingClientRect();
  const natural = element instanceof HTMLImageElement ? element : undefined;
  // Skip UI icons and tracking pixels so they appear instantly; photo-shaped thumbnails from 56 px still scan.
  if (!shouldScanImage({ renderedWidth: rect.width, renderedHeight: rect.height,
    naturalWidth: natural?.naturalWidth, naturalHeight: natural?.naturalHeight })) {
    markReady(element, source.kind);
    return;
  }
  const state = states.get(element);
  if (state?.key === source.source && state.generation === generation) return;
  if (state) restore(element);
  observer.observe(element);
  // Strictly lazy: only queue images currently visible on screen.
  if (isOnScreen(rect)) {
    queued.add(element);
    if (source.kind === 'background' && settings.hideWhileScanning) element.setAttribute('data-gg-background-pending', '');
    pump();
  }
}
const observer = new IntersectionObserver(entries => {
  for (const entry of entries) {
    const el = entry.target as HTMLElement;
    if (!entry.isIntersecting || !active) {
      // Drop off-screen images from the waiting queue so scrolling stays fast.
      queued.delete(el);
      continue;
    }
    const source = getSource(el);
    if (!source) continue;
    const rect = el.getBoundingClientRect();
    const natural = el instanceof HTMLImageElement ? el : undefined;
    if (isSkippableSource(source.source) || !shouldScanImage({ renderedWidth: rect.width,
      renderedHeight: rect.height, naturalWidth: natural?.naturalWidth, naturalHeight: natural?.naturalHeight })) {
      markReady(el, source.kind);
      continue;
    }
    queued.add(el);
  }
  pump();
}, { rootMargin: '0px', threshold: 0.01 });

function pump() {
  while (running < MAX_CONCURRENT && queued.size && active) {
    const element = queued.values().next().value!;
    queued.delete(element);
    const source = getSource(element);
    if (!source || !element.isConnected) continue;
    if (!isOnScreen(element.getBoundingClientRect())) continue;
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
    setFlag(element, 'scanning', 'Scanning…');
    running++;
    void analyze(source.source, element instanceof HTMLImageElement
      ? { width: element.naturalWidth, height: element.naturalHeight } : undefined).then(async reply => {
      if (states.get(element) !== state || state.generation !== generation || !active) return;
      if (element instanceof HTMLVideoElement && (!element.paused || element.currentTime > 0)) {
        element.setAttribute('data-gg-video-ready', '');
        clearFlag(element);
        return; // Thumbnail processing must never conceal a now-playing video.
      }
      // Ignore results for replaced src/srcset resources.
      if (element instanceof HTMLImageElement && (element.currentSrc || element.src) !== state.key) {
        restore(element); enqueue(element); return;
      }
      if (reply.ok && reply.keepBlurred) {
        // Blur: mask the body rectangles and leave the head sharp. Solid: fill those rectangles opaquely, or the
        // whole element when no body box exists, which is the lab's solid style. Anything else that cannot be
        // masked falls back to covering the whole element rather than being left uncovered.
        // Backgrounds and posters get the same body boxes, mapped onto their drawn box instead of the element's.
        let cells: NormalizedRegion[] | null = null;
        if (reply.regions?.length) cells = reply.regions;
        else if (settings.style === 'solid') cells = FULL;
        const natural = element instanceof HTMLImageElement ? undefined : await naturalSize(source.source);
        const masked = cells ? applyMasks(element, cells, natural) : false;
        if (masked && cells) {
          state.cells = cells;
          state.natural = natural;
          element.setAttribute('data-gg-masked', '');
        } else {
          element.setAttribute('data-gg-flagged-blur', '');
        }
      } else if (!reply.ok && settings.blockOnError) {
        if (source.kind === 'img') markBlocked(element, explainError(reply.error));
        if (source.kind === 'background') element.style.setProperty('background-image', 'linear-gradient(#243d36,#243d36)', 'important');
        if (source.kind === 'video') element.style.setProperty('filter', 'brightness(0)', 'important');
      }
      const flag = formatReplyFlag(reply);
      setFlag(element, flag.state, flag.label);
      bump('scanned');
      if (reply.ok && reply.keepBlurred) bump('covered');
      if (!reply.ok) bump('failed');
      if (source.kind === 'img') element.setAttribute('data-gg-ready', '');
      if (source.kind === 'video') element.setAttribute('data-gg-video-ready', '');
      element.removeAttribute('data-gg-background-pending');
    }).finally(() => { running--; pump(); });
  }
}

function sendMessageSafe(payload: { type: 'analyze'; source: string; width?: number; height?: number }): Promise<ImageReply> {
  return new Promise<ImageReply>(resolve => {
    const timer = window.setTimeout(() => resolve({ ok: false, error: 'Scan timed out' }), 10000);
    try {
      chrome.runtime.sendMessage(payload, (reply: ImageReply | undefined) => {
        window.clearTimeout(timer);
        // Always read chrome.runtime.lastError so Chrome never logs "Unchecked runtime.lastError".
        const err = chrome.runtime.lastError;
        if (err || !reply) {
          resolve({ ok: false, error: 'Detector unavailable.' });
          return;
        }
        resolve(reply);
      });
    } catch {
      window.clearTimeout(timer);
      resolve({ ok: false, error: 'Local detector unavailable.' });
    }
  });
}

async function analyze(source: string, natural?: { width: number; height: number }): Promise<ImageReply> {
  const cached = results.get(source);
  if (cached) return cached;
  const existing = inFlight.get(source);
  if (existing) return existing;
  const request = (async (): Promise<ImageReply> => {
    try {
      const reply = await sendMessageSafe({ type: 'analyze', source, width: natural?.width, height: natural?.height });
      if (results.size >= 120) results.delete(results.keys().next().value!);
      // Only short-lived per-page memory, never Chrome storage / browsing history.
      results.set(source, reply);
      return reply;
    } catch { return { ok: false, error: 'Local detector unavailable.' }; }
    finally { inFlight.delete(source); }
  })();
  inFlight.set(source, request);
  return request;
}

/**
 * Class-painted thumbnails are invisible to attribute selectors, so probe a bounded, on-screen sample of
 * ordinary elements. Style reads are the cost, hence the cap and the on-screen gate.
 */
function discoverBackgrounds(root: ParentNode) {
  let probes = 0;
  for (const element of root.querySelectorAll<HTMLElement>(BACKGROUND_PROBE_SELECTOR)) {
    if (probes >= MAX_BACKGROUND_PROBES) return;
    if (element.hasAttribute('data-gg-ready') || states.has(element)) continue;
    const rect = element.getBoundingClientRect();
    if (!isOnScreen(rect)) continue;
    probes++;
    if (!shouldDiscoverBackground(rect, getComputedStyle(element).backgroundImage, element.childElementCount)) continue;
    enqueue(element);
  }
}

function scan(root: ParentNode) {
  if (!active) return;
  if (root instanceof HTMLElement) enqueue(root);
  for (const el of root.querySelectorAll<HTMLElement>('img,video[poster],[style*="background"]')) {
    if (el instanceof HTMLImageElement || el instanceof HTMLVideoElement || el.childElementCount < 4) enqueue(el);
  }
  discoverBackgrounds(root);
  scanShadows(root);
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
        if (old) old.original = element.poster;
        restore(element);
      }
      enqueue(element);
    }
  }
  // Drop removed media and its source from page-local memory.
  for (const [element, state] of states) if (!element.isConnected) {
    clearFlag(element); states.delete(element); observer.unobserve(element); results.delete(state.key); queued.delete(element);
  }
});
mutations.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'srcset', 'style', 'poster'] });

const shadowRoots = new Set<ShadowRoot>();

/** Page CSS never reaches a shadow tree, so the extension's own mask rules are linked into it. */
function adoptShadowStyles(root: ShadowRoot) {
  if (!root.isConnected || root.querySelector('[data-gg-style]')) return;
  const element = document.createElement('link');
  element.setAttribute('data-gg-style', '');
  element.rel = 'stylesheet';
  element.href = chrome.runtime.getURL('content.css');
  root.append(element);
}

/** Walk open shadow roots on every scan, at the same lazy on-screen gate. Closed roots stay unsupported. */
function scanShadows(root: ParentNode) {
  // A host added by a mutation is itself the scan root, so include it or its shadow tree is never visited.
  const hosts: Element[] = root instanceof Element ? [root, ...root.querySelectorAll('*')] : [...root.querySelectorAll('*')];
  for (const host of hosts) {
    const shadow = host.shadowRoot;
    if (!shadow || shadowRoots.has(shadow)) continue;
    shadowRoots.add(shadow);
    mutations.observe(shadow, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'srcset', 'style', 'poster'] });
    adoptShadowStyles(shadow);
    scan(shadow);
  }
}
document.addEventListener('load', event => {
  if (event.target instanceof HTMLImageElement) enqueue(event.target);
}, true);
document.addEventListener('error', event => {
  if (!(event.target instanceof HTMLImageElement)) return;
  if (settings.blockOnError) event.target.setAttribute('data-gg-blocked', '');
  event.target.setAttribute('data-gg-ready', '');
}, true);
document.addEventListener('play', event => {
  if (!(event.target instanceof HTMLVideoElement)) return;
  if (settings.coverPlayingVideo && isProtectedSite(location.hostname, settings)) {
    // Opt-in: keep the frame covered for as long as it plays instead of releasing the poster mask.
    event.target.setAttribute('data-gg-video-cover', '');
    return;
  }
  const state = states.get(event.target);
  if (state?.originalFilter) event.target.style.setProperty('filter', state.originalFilter, state.filterPriority);
  else event.target.style.removeProperty('filter');
  // Playback must not stay covered by a paused-thumbnail mask.
  clearMasks(event.target);
  event.target.removeAttribute('data-gg-masked');
  event.target.removeAttribute('data-gg-flagged-blur');
  event.target.removeAttribute('data-gg-video-cover');
  event.target.setAttribute('data-gg-video-ready', '');
}, true);
document.addEventListener('pause', event => {
  if (event.target instanceof HTMLVideoElement) event.target.removeAttribute('data-gg-video-cover');
}, true);
let resizeTimer: number | undefined;
function relayoutMasks() {
  for (const [element, state] of states) {
    if (state.cells && element.isConnected) applyMasks(element, state.cells, state.natural);
  }
}
window.addEventListener('resize', () => {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => { relayoutMasks(); scan(document); }, 250);
});
let scrollTimer: number | undefined;
/** Unscanned images in the page and in every shadow tree the scan has adopted: a shadow image never fires a
 * document-level load event, so the sweep has to look inside the roots too. */
function* pendingImages(): Generator<HTMLImageElement> {
  yield* document.querySelectorAll<HTMLImageElement>('img:not([data-gg-ready])');
  for (const root of shadowRoots) yield* root.querySelectorAll<HTMLImageElement>('img:not([data-gg-ready])');
}

window.addEventListener('scroll', () => {
  if (!active) return;
  window.clearTimeout(scrollTimer);
  scrollTimer = window.setTimeout(() => {
    for (const img of pendingImages()) {
      if (img.complete && isOnScreen(img.getBoundingClientRect())) enqueue(img);
    }
  }, 120);
}, { passive: true });

async function refresh(next?: unknown) {
  generation++; results.clear(); inFlight.clear(); queued.clear();
  for (const element of states.keys()) restore(element);
  // Resolve per-site overrides here: the stored settings are global, the applied ones are this host's.
  settings = resolveSettings(location.hostname,
    next === undefined ? await loadSettings() : normalizeSettings(next));
  counts = { scanned: 0, covered: 0, failed: 0 };
  attachStyle(); scan(document);
}
subscribeSettings(value => void refresh(value));
void refresh();

/** Panic cover: hide the whole viewport at once when something has already been seen. */
const COVER_MS = 15_000;
function coverPage() {
  document.getElementById('gg-cover')?.remove();
  const cover = document.createElement('div');
  cover.id = 'gg-cover';
  cover.setAttribute('role', 'presentation');
  cover.textContent = 'Gaze Guard cover — click or press Escape to dismiss';
  const dismiss = () => { cover.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
  cover.addEventListener('click', dismiss, { once: true });
  document.addEventListener('keydown', onKey);
  document.documentElement.append(cover);
  window.setTimeout(dismiss, COVER_MS);
}
chrome.runtime.onMessage.addListener(message => {
  const data = message as { type?: string; src?: string } | null;
  if (data?.type === 'cover') coverPage();
  if (data?.type === 'pin-cover' && data.src) pinCover(data.src);
});

/** Images the user pinned covered by hand, matched by URL so a rescan cannot un-cover them. */
const pinned = new Set<string>();
function applyPins() {
  if (!pinned.size) return;
  for (const img of document.querySelectorAll<HTMLImageElement>('img')) {
    if (pinned.has(img.currentSrc || img.src)) img.setAttribute('data-gg-pinned', '');
  }
}
function pinCover(src: string) { pinned.add(src); applyPins(); }
document.addEventListener('DOMContentLoaded', () => { attachStyle(); scan(document); }, { once: true });
// Lightweight safety sweep so late-layout or lazy-loaded images (e.g. YouTube) never stay stuck blurred.
window.setInterval(() => {
  if (!active || document.hidden) return;
  for (const img of pendingImages()) {
    if (img.complete) enqueue(img);
  }
  applyPins();
}, 1200);
