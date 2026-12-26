import { expect, it, vi } from 'vitest';
import {
  applyHistoryChange, batchMappings, exportMappingData, historyKey, loadMappingHistory, loadMappings,
  mappingKey, mergeUnassignedMappings, parseMappingHistory, saveVersionMeta, updateMappings, type MatchingRule,
} from '@/lib/storage/mapping-store';

const a: MatchingRule = {
  site: 'https://a.test', field: 'label:ff', peers: [], scope: 'site', sourceId: 'basic.name',
};
const b = { ...a, site: 'https://b.test' };
const blank = { note: '', tags: [], favorite: false, pinned: false };
const pin = { note: '  Important  ', tags: [' One ', 'one', 'Two'], favorite: true, pinned: true };

it('annotates an existing pre-history profile in place and rejects stale updates', async () => {
  await chrome.storage.local.set({ [mappingKey('a')]: [a] });
  const [old] = await loadMappingHistory('a');
  expect(await saveVersionMeta('a', old, pin)).toBe(true);
  expect(await saveVersionMeta('a', old, blank)).toBe(false);
  const [updated] = await loadMappingHistory('a');
  expect(updated).toEqual({ ...old, ...pin, note: 'Important', tags: ['One', 'Two'] });
  expect(await loadMappings('a')).toEqual([a]);
  expect(await saveVersionMeta('a', updated, blank)).toBe(true);
  expect(await loadMappingHistory('a')).toEqual([old]);
  expect(await exportMappingData('a')).toEqual({ fieldMappings: [a] });
});

it('keeps adjacent pins beyond 50 changes, clears ordinary favorites, and restores archived versions', async () => {
  await updateMappings('a', [a], []);
  await updateMappings('a', [b], []);
  const [, one, two] = await loadMappingHistory('a');
  await saveVersionMeta('a', one, pin);
  await saveVersionMeta('a', two, pin);
  for (let i = 0; i < 55; i++) {
    await batchMappings('a', await loadMappings('a'), [0], i % 2 ? 'enable' : 'disable');
    if (!i) await saveVersionMeta('a', (await loadMappingHistory('a')).at(-1)!, { ...blank, favorite: true });
  }
  const versions = await loadMappingHistory('a');
  expect(versions).toHaveLength(53);
  expect(versions.slice(0, 3)).toMatchObject([
    { ...one, pinned: true, archived: true }, { ...two, pinned: true, archived: true },
    { action: 'initial', version: 7 },
  ]);
  const head = versions.at(-1)!;
  expect(await applyHistoryChange('a', head, versions[0], 'restore')).toBe(true);
  expect(await loadMappings('a')).toEqual([a]);
  await saveVersionMeta('a', versions[0], blank);
  await updateMappings('a', [b], []);
  expect((await loadMappingHistory('a')).map(v => v.version)).not.toContain(1);
});

it('preserves a pin even if 512 KiB would prune its snapshot', async () => {
  const peers = Array.from({ length: 64 }, (_, i) => 'meta:' + (0xff000000 + i).toString(16));
  const many = Array.from({ length: 200 }, (_, i) => ({ ...a, peers, site: 'https://s' + i + '.test' }));
  await updateMappings('a', many, []);
  const first = (await loadMappingHistory('a')).at(-1)!;
  await saveVersionMeta('a', first, pin);
  for (const label of ['Name', 'Contact', 'Recipient']) {
    await updateMappings('a', many.map(rule => ({ ...rule, label })), []);
  }
  const versions = await loadMappingHistory('a');
  expect(versions.map(v => v.version)).toEqual([1, 3, 4]);
  expect(versions[0]).toMatchObject({ ...first, archived: true, pinned: true });
});

it('refuses malformed annotations or detached exports and preserves pins on failed writes', async () => {
  await updateMappings(null, [a], []);
  const version = (await loadMappingHistory(null)).at(-1)!;
  for (const props of [{ tags: Array(11).fill('x') }, { tags: ['x'.repeat(25)] }, { note: 'x'.repeat(1001) }]) {
    expect(await saveVersionMeta(null, version, { ...pin, ...props })).toBe(false);
  }
  await saveVersionMeta(null, version, pin);
  const snapshot = await exportMappingData(null);
  expect(parseMappingHistory(snapshot.mappingHistory, [b])).toBeNull();
  const valid = parseMappingHistory(snapshot.mappingHistory, [a])!;
  snapshot.mappingHistory!.versions[1].tags = ['x'.repeat(25)];
  expect(parseMappingHistory(snapshot.mappingHistory, [a])).toBeNull();
  const failing = vi.spyOn(chrome.storage.local, 'set').mockRejectedValueOnce(new Error('quota'));
  try {
    await expect(saveVersionMeta(null, valid[1], blank)).rejects.toThrow('quota');
    expect(await loadMappingHistory(null)).toEqual(valid);
  } finally {
    failing.mockRestore();
  }
});

it('merges imported snapshots only once without losing local matches', async () => {
  await updateMappings('a', [a], []);
  await saveVersionMeta('a', (await loadMappingHistory('a'))[1], pin);
  const history = await loadMappingHistory('a');
  await updateMappings(null, [b], []);
  await mergeUnassignedMappings([a], history);
  const saved = await chrome.storage.local.get(historyKey(null));
  await mergeUnassignedMappings([a], history);
  expect(await chrome.storage.local.get(historyKey(null))).toEqual(saved);
  expect(await loadMappings(null)).toEqual([a, b]);
  expect((await loadMappingHistory(null))[0]).toMatchObject({ pinned: true, archived: true, rules: [a] });
});

it('keeps notes on different imported baselines that share an ID through later edits', async () => {
  await updateMappings(null, [a], []);
  const baseline = (await loadMappingHistory(null))[0];
  const first = { ...baseline, note: 'First', rules: [a] };
  const second = { ...baseline, note: 'Second', rules: [b] };
  await mergeUnassignedMappings([a], [first]);
  await mergeUnassignedMappings([b], [second]);
  await batchMappings(null, await loadMappings(null), [0], 'disable');
  const versions = await loadMappingHistory(null);
  expect(versions.filter(v => v.archived).map(v => v.note)).toEqual(['Second', 'First']);
  expect(new Set(versions.map(v => v.id)).size).toBe(versions.length);
  expect(versions.at(-1)!.action).toBe('disable');
});
