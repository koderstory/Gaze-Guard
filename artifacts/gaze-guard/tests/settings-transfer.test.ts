import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  isExcluded,
  normalizeSettings,
  parseSettingsExport,
  serializeSettings,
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
