import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  isExcluded,
  isProtectedSite,
  normalizeSettings,
  parseSettingsExport,
  resolveSettings,
  serializeSettings,
  setSiteStyle,
  toggleExcludedSite,
} from '../src/shared/settings.ts';

test('companion settings export imports without changing settings or exceptions', () => {
  const settings = normalizeSettings({
    enabled: false,
    blurStrength: 48,
    confidence: 0.82,
    style: 'solid',
    hideWhileScanning: false,
    blockOnError: true,
    excludedSites: ['Example.com', 'https://www.example.org/path'],
  });

  assert.deepEqual(parseSettingsExport(serializeSettings(settings)), settings);
});

test('import normalization clamps valid numeric values and cleans exceptions', () => {
  const settings = {
    enabled: true,
    blurStrength: 120,
    confidence: 0.99,
    style: 'blur',
    hideWhileScanning: true,
    blockOnError: false,
    excludedSites: ['https://EXAMPLE.com/path', 'bad host'],
  };

  assert.deepEqual(parseSettingsExport(JSON.stringify(settings)), {
    ...DEFAULT_SETTINGS,
    blurStrength: 64,
    confidence: 0.95,
    blockOnError: false,
    excludedSites: ['example.com'],
  });
});

test('invalid JSON and incomplete or malformed settings exports are rejected', () => {
  const invalidExports = [
    '{',
    'null',
    '[]',
    JSON.stringify({ enabled: false, excludedSites: [] }),
    JSON.stringify({ ...DEFAULT_SETTINGS, enabled: 'false' }),
    JSON.stringify({ ...DEFAULT_SETTINGS, excludedSites: 'example.com' }),
    JSON.stringify({ ...DEFAULT_SETTINGS, confidence: '0.8' }),
  ];

  for (const content of invalidExports) {
    assert.throws(() => parseSettingsExport(content));
  }
});

test('detection badges are on by default and survive an export round trip', () => {
  assert.equal(DEFAULT_SETTINGS.showBadges, true);
  const settings = normalizeSettings({ ...DEFAULT_SETTINGS, showBadges: false });
  assert.equal(parseSettingsExport(serializeSettings(settings)).showBadges, false);
});

test('an export written before the badge setting existed still imports', () => {
  const { showBadges: _omitted, ...legacy } = DEFAULT_SETTINGS;
  const imported = parseSettingsExport(JSON.stringify(legacy));
  assert.equal(imported.showBadges, true);
  assert.deepEqual(imported, DEFAULT_SETTINGS);
});

test('toggling the current site adds then removes exactly one exception', () => {
  const excluded = toggleExcludedSite(DEFAULT_SETTINGS, 'https://www.example.com/watch?v=1');
  assert.deepEqual(excluded.excludedSites, ['www.example.com']);
  assert.equal(isExcluded('www.example.com', excluded), true);
  assert.deepEqual(toggleExcludedSite(excluded, 'www.example.com').excludedSites, []);
});

test('toggling keeps a malformed hostname from changing anything', () => {
  const settings = { ...DEFAULT_SETTINGS, excludedSites: ['example.org'] };
  assert.equal(toggleExcludedSite(settings, 'not a host'), settings);
  assert.deepEqual(toggleExcludedSite(settings, '').excludedSites, ['example.org']);
});

test('site mode and per-site overrides survive an export round trip', () => {
  const settings = normalizeSettings({
    ...DEFAULT_SETTINGS,
    mode: 'listed',
    includedSites: ['News.example.com', 'https://www.other.org/path'],
    siteOverrides: { 'news.example.com': { style: 'solid', blurStrength: 120, confidence: 0.99 } },
  });
  assert.equal(settings.mode, 'listed');
  assert.deepEqual(settings.includedSites, ['news.example.com', 'www.other.org']);
  assert.deepEqual(settings.siteOverrides, {
    'news.example.com': { style: 'solid', blurStrength: 64, confidence: 0.95 },
  });
  assert.deepEqual(parseSettingsExport(serializeSettings(settings)), settings);
});

test('an export written before site modes existed still imports', () => {
  const { mode: _mode, includedSites: _included, siteOverrides: _overrides, ...legacy } = DEFAULT_SETTINGS;
  assert.deepEqual(parseSettingsExport(JSON.stringify(legacy)), DEFAULT_SETTINGS);
});

test('site mode decides whether a hostname is protected', () => {
  const all = DEFAULT_SETTINGS;
  assert.equal(isProtectedSite('example.com', all), true);
  assert.equal(isProtectedSite('www.example.com', { ...all, excludedSites: ['example.com'] }), false);

  const listed = { ...all, mode: 'listed' as const, includedSites: ['example.com'] };
  assert.equal(isProtectedSite('www.example.com', listed), true);
  assert.equal(isProtectedSite('other.org', listed), false);
  assert.equal(isProtectedSite('other.org', { ...listed, includedSites: [] }), false);
});

test('the most specific per-site override replaces the global values', () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    siteOverrides: {
      'example.com': { style: 'solid' as const },
      'news.example.com': { style: 'blur' as const, blurStrength: 48 },
    },
  };
  assert.equal(resolveSettings('example.com', settings).style, 'solid');
  assert.equal(resolveSettings('news.example.com', settings).blurStrength, 48);
  assert.equal(resolveSettings('news.example.com', settings).style, 'blur');
  assert.equal(resolveSettings('unrelated.org', settings).style, 'blur');
  assert.equal(resolveSettings('unrelated.org', settings), settings);
});

test('per-site style can be set and cleared', () => {
  const solid = setSiteStyle(DEFAULT_SETTINGS, 'example.com', 'solid');
  assert.deepEqual(solid.siteOverrides, { 'example.com': { style: 'solid' } });
  assert.deepEqual(setSiteStyle(solid, 'example.com', null).siteOverrides, {});
  assert.equal(setSiteStyle(DEFAULT_SETTINGS, 'not a host', 'solid'), DEFAULT_SETTINGS);
});

test('playing video and animations stay out of scope unless the user opts in', () => {
  assert.equal(DEFAULT_SETTINGS.coverPlayingVideo, false);
  assert.equal(normalizeSettings({ coverPlayingVideo: true }).coverPlayingVideo, true);
  assert.equal(normalizeSettings({}).coverPlayingVideo, false);
  const loaded = parseSettingsExport(serializeSettings({ ...DEFAULT_SETTINGS, coverPlayingVideo: true }));
  assert.equal(loaded.coverPlayingVideo, true);
});

test('an export written before the video setting existed still imports', () => {
  const legacy = JSON.parse(serializeSettings(DEFAULT_SETTINGS));
  delete legacy.coverPlayingVideo;
  const parsed = parseSettingsExport(JSON.stringify(legacy));
  assert.equal(parsed.coverPlayingVideo, false);
  assert.equal(parsed.blurStrength, DEFAULT_SETTINGS.blurStrength);
});
