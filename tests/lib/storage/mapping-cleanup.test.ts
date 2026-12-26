import { expect, it, vi } from 'vitest';
import {
  applyHistoryBatch, applyHistoryChange, canUndoMappingRepair, exportMappingData, historyKey,
  loadMappingHistory, loadMappings, mappingKey, parseMappingHistory, replaceMapping, saveVersionMeta,
  undoMappingRepair, updateMappings, type HistoryBatch, type MatchingRule,
} from '@/lib/storage/mapping-store';

const a: MatchingRule = {
  site: 'https://events.test', label: 'Contact', field: 'label:ab', peers: [], scope: 'site', sourceId: 'basic.email',
};
const b = { ...a, label: 'Obsolete', field: 'label:cd' };
const c = { ...a, label: 'Recipient', field: 'label:ef' };
const cleanup = { kind: 'cleanup' } as const;

async function seed() {
  await updateMappings(null, [a], []);
  await updateMappings(null, [b], []);
  await replaceMapping(null, b, null);
  await updateMappings(null, [c], []);
  return loadMappingHistory(null);
}

it('updates selected versions in place, folding tag case and preserving notes and live matches', async () => {
  const history = await seed();
  const selected = [history[1].id, history[3].id];
  await saveVersionMeta(null, history[1], { note: 'Keep', tags: ['A'], favorite: false, pinned: false });
  const changes: HistoryBatch[] = [
    { kind: 'tagsAdd', tags: ['a', 'B', 'b'] }, { kind: 'tagsRemove', tags: ['A'] },
    { kind: 'favorite', value: true }, { kind: 'pinned', value: true },
  ];
  for (const change of changes) {
    const rows = await loadMappingHistory(null);
    expect(await applyHistoryBatch(null, rows, selected, change)).toBe(true);
  }
  const result = await loadMappingHistory(null);
  expect(result.map(v => v.version)).toEqual([0, 1, 2, 3, 4]);
  expect(result[1].note).toBe('Keep');
  for (const i of [1, 3]) expect(result[i]).toMatchObject({ tags: ['B'], pinned: true, favorite: true });
  expect(result[2]).toEqual(history[2]);
  expect(await loadMappings(null)).toEqual([a, c]);
  expect(await applyHistoryBatch(null, result, selected, cleanup)).toBe(false);
  expect(await applyHistoryBatch(null, result, selected, { kind: 'pinned', value: false })).toBe(true);
  expect((await loadMappingHistory(null)).some(v => v.pinned)).toBe(false);
});

it('protects pins and current matches, repacks the pool, keeps gaps through backup and future edits', async () => {
  const history = await seed();
  await applyHistoryBatch(null, history, [history[1].id], { kind: 'pinned', value: true });
  const preview = await loadMappingHistory(null);
  expect(await applyHistoryBatch(null, preview, [1, 2, 4].map(i => preview[i].id), cleanup)).toBe(true);
  const rows = await loadMappingHistory(null);
  expect(rows).toEqual([preview[0], preview[1], { ...preview[3], archived: true }, preview[4]]);
  expect(await loadMappings(null)).toEqual([a, c]);
  expect(JSON.stringify(await chrome.storage.local.get(historyKey(null)))).not.toContain('Obsolete');
  const data = await exportMappingData(null);
  expect(parseMappingHistory(data.mappingHistory, [a, c])).toEqual(rows);
  for (const i of [1, 2]) expect(await applyHistoryChange(null, rows[3], rows[i], 'undo')).toBe(false);
  expect(await applyHistoryChange(null, rows[3], rows[3], 'undo')).toBe(true);
  expect(await loadMappings(null)).toEqual([a]);
  const updated = await loadMappingHistory(null);
  expect(updated.at(-1)?.version).toBe(5);
  expect(updated.slice(0, 4)).toEqual(rows);
});

it('keeps individual survivors across consecutive gaps and permits restoring them', async () => {
  const rows = await seed();
  expect(await applyHistoryBatch(null, rows, [0, 2, 3].map(i => rows[i].id), cleanup)).toBe(true);
  const kept = await loadMappingHistory(null);
  expect(kept).toEqual([1, 4].map(i => ({ ...rows[i], archived: true })));
  expect(await applyHistoryChange(null, kept[1], kept[0], 'restore')).toBe(true);
  expect((await loadMappingHistory(null)).slice(0, 2)).toEqual(kept);
  expect(await loadMappings(null)).toEqual([a]);
});

it('removes legacy repair history without changing its current bindings or leaving a quick undo', async () => {
  const key = mappingKey(null);
  const undo = 'formpilot:repairUndo:' + key;
  await chrome.storage.local.set({ [key]: [a], [undo]: { before: [a, b], after: [a] } });
  const rows = await loadMappingHistory(null);
  expect(await canUndoMappingRepair(null)).toBe(true);
  expect(await applyHistoryBatch(null, rows, rows.map(v => v.id), cleanup)).toBe(true);
  expect(await canUndoMappingRepair(null)).toBe(false);
  expect(await undoMappingRepair(null)).toBe(false);
  expect((await chrome.storage.local.get(undo))[undo]).toBeNull();
  expect(await loadMappingHistory(null)).toEqual([{ ...rows[1], archived: true }]);
  expect(await loadMappings(null)).toEqual([a]);
});

it('rejects stale previews, invalid selections and overflowing tags without partial writes', async () => {
  const old = await seed();
  const ids = [old[0].id, old[1].id];
  const tags = Array.from({ length: 10 }, (_, i) => String(i));
  await applyHistoryBatch(null, old, [ids[1]], { kind: 'tagsAdd', tags });
  const rows = await loadMappingHistory(null);
  expect(await applyHistoryBatch(null, old, ids, cleanup)).toBe(false);
  for (const invalid of [[], [ids[0], ids[0]], [ids[0], 'missing']]) {
    expect(await applyHistoryBatch(null, rows, invalid, cleanup)).toBe(false);
  }
  expect(await applyHistoryBatch(null, rows, ids, { kind: 'tagsAdd', tags: ['overflow'] })).toBe(false);
  const spy = vi.spyOn(chrome.storage.local, 'set').mockRejectedValueOnce(new Error('quota'));
  try {
    await expect(applyHistoryBatch(null, rows, ids, cleanup)).rejects.toThrow('quota');
  } finally {
    spy.mockRestore();
  }
  expect(await loadMappingHistory(null)).toEqual(rows);
  await updateMappings(null, [b], []);
  expect(await applyHistoryBatch(null, rows, ids, cleanup)).toBe(false);
});
