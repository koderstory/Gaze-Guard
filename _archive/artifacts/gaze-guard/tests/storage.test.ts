import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts';
import { loadSettings, saveSettings, subscribeSettings } from '../extension/storage.ts';

type State = { stored: Record<string, unknown>; fail?: boolean; writes: Record<string, unknown>[] };
type Listener = (changes: Record<string, { newValue?: unknown }>, area: string) => void;

function area(state: State) {
  return {
    get: async (key: string) => ({ [key]: state.stored[key] }),
    set: async (items: Record<string, unknown>) => {
      if (state.fail) throw new Error('sync unavailable');
      state.writes.push(items);
      Object.assign(state.stored, items);
    },
  };
}

let listener: Listener | undefined;

function install(local: State, sync?: State) {
  listener = undefined;
  (globalThis as { chrome?: unknown }).chrome = {
    storage: {
      local: area(local),
      sync: sync ? area(sync) : undefined,
      onChanged: { addListener: (next: Listener) => { listener = next; } },
    },
  };
}

const fresh = (stored: Record<string, unknown> = {}, fail = false): State => ({ stored, writes: [], fail });
const solid = { ...DEFAULT_SETTINGS, style: 'solid' as const };

test('synced settings win over a stale local copy', async () => {
  install(fresh({ settings: { ...DEFAULT_SETTINGS, blurStrength: 20 } }), fresh({ settings: solid }));
  assert.equal((await loadSettings()).style, 'solid');
});

test('a local-only value is migrated up to sync once instead of reverting to defaults', async () => {
  const sync = fresh();
  install(fresh({ settings: solid }), sync);
  assert.equal((await loadSettings()).style, 'solid');
  assert.deepEqual(sync.writes, [{ settings: solid }]);
  assert.deepEqual(sync.stored.settings, solid);
});

test('a profile with nothing stored gets defaults and writes nothing', async () => {
  const local = fresh();
  const sync = fresh();
  install(local, sync);
  assert.deepEqual(await loadSettings(), DEFAULT_SETTINGS);
  assert.deepEqual([...local.writes, ...sync.writes], []);
});

test('saving prefers sync and falls back to local when sync fails', async () => {
  const local = fresh();
  const sync = fresh({}, true);
  install(local, sync);
  await saveSettings(solid);
  assert.equal((local.stored.settings as { style?: string } | undefined)?.style, 'solid');

  const reachable = fresh();
  install(fresh(), reachable);
  await saveSettings(solid);
  assert.deepEqual(reachable.writes, [{ settings: solid }]);
});

test('changes from either area reach the subscriber, other keys do not', () => {
  install(fresh());
  const seen: unknown[] = [];
  subscribeSettings(value => seen.push(value));
  assert.ok(listener);
  listener({ settings: { newValue: solid } }, 'sync');
  listener({ settings: { newValue: solid } }, 'local');
  listener({ other: { newValue: 1 } }, 'sync');
  listener({ settings: { newValue: solid } }, 'session');
  assert.deepEqual(seen, [solid, solid]);
});
