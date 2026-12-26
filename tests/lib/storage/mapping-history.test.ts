import { expect, it, vi } from 'vitest';
import {
  addMappingLabels, applyHistoryChange, applyMappingRepair, batchMappings, canUndoMappingRepair,
  combineMappings, historyKey, loadMappingHistory, loadMappings, mappingKey, mergeUnassignedMappings,
  replaceMapping, undoMappingRepair, updateMappings, type MatchingRule,
} from '@/lib/storage/mapping-store';
import { createResume, deleteResume, exportResume, importResume } from '@/lib/storage/resume-store';

const a: MatchingRule = {
  site: 'https://shop.test', field: 'label:ac', peers: ['meta:ab'], sourceId: 'basic.name', scope: 'site',
};
const b: MatchingRule = { ...a, site: 'https://store.test', label: 'Recipient' };

async function readJournal(id: string) {
  const key = historyKey(id);
  return (await chrome.storage.local.get<Record<string, { pool: MatchingRule[] }>>(key))[key];
}

it('records one ordered version per real mutation, including caption upgrades and empty states', async () => {
  const extra = { ...a, value: 'private answer' };
  await updateMappings(null, [extra], []);
  await updateMappings(null, [a], []);
  await addMappingLabels(null, [{ ...a, label: 'Name' }]);
  const [named] = await loadMappings(null);
  await replaceMapping(null, named, named);
  const edited = { ...named, sourceId: 'basic.email' };
  await replaceMapping(null, named, edited);
  await batchMappings(null, [edited], [0], 'disable');
  await batchMappings(null, await loadMappings(null), [0], 'enable');
  await updateMappings(null, [edited], []);
  await updateMappings(null, [], await loadMappings(null));
  await mergeUnassignedMappings([b]);
  await mergeUnassignedMappings([b]);
  await batchMappings(null, [b], [0], 'delete');
  const history = await loadMappingHistory(null);
  expect(history.map(v => v.action)).toEqual([
    'initial', 'remember', 'label', 'edit', 'disable', 'enable', 'forget', 'import', 'delete',
  ]);
  expect(history.map(v => v.rules)).toEqual([
    [], [a], [named], [edited], [{ ...edited, enabled: false }], [{ ...edited, enabled: true }], [], [b], [],
  ]);
  expect(JSON.stringify(await chrome.storage.local.get(historyKey(null)))).not.toContain('private answer');
  expect(await applyHistoryChange(null, history[8], history[8], 'undo')).toBe(true);
  expect(await loadMappings(null)).toEqual([b]);
  const undone = (await loadMappingHistory(null)).at(-1)!;
  expect(undone).toMatchObject({ version: 9, action: 'undo', targetVersion: 8 });
  expect(await applyHistoryChange(null, undone, history[0], 'restore')).toBe(true);
  expect(await loadMappings(null)).toEqual([]);
  expect((await loadMappingHistory(null)).at(-1)).toMatchObject({ version: 10, action: 'restore', targetVersion: 0 });
});

it('persists a selective restore as one undoable version after checking both snapshots', async () => {
  await updateMappings('a', [a, b], []);
  await batchMappings('a', [a, b], [0, 1], 'disable');
  const [, target, head] = await loadMappingHistory('a');
  expect(await applyHistoryChange('a', head, target, 'partial')).toBe(false);
  expect(await applyHistoryChange('a', head, target, 'partial', [0, 0])).toBe(false);
  expect(await applyHistoryChange('a', head, target, 'partial', [2])).toBe(false);
  expect(await applyHistoryChange('a', head, { ...target, rules: [b, a] }, 'partial', [0])).toBe(false);
  expect(await applyHistoryChange('a', head, target, 'restore', [0])).toBe(false);
  expect(await loadMappingHistory('a')).toHaveLength(3);

  const selected = [1];
  const saving = applyHistoryChange('a', head, target, 'partial', selected);
  selected.push(0);
  expect(await saving).toBe(true);
  expect(await loadMappings('a')).toEqual([{ ...a, enabled: false }, b]);
  expect(await applyHistoryChange('a', head, target, 'partial', [0])).toBe(false);
  const partial = (await loadMappingHistory('a')).at(-1)!;
  expect(partial).toMatchObject({ version: 3, action: 'partial', targetVersion: 1 });
  expect(await applyHistoryChange('a', partial, partial, 'undo')).toBe(true);
  expect(await loadMappings('a')).toEqual(head.rules);
});

it('rejects stale, forged and no-op requests, even when a later edit reverted to identical rules', async () => {
  await updateMappings('a', [a], []);
  const [initial, first] = await loadMappingHistory('a');
  await updateMappings('a', [b], []);
  await replaceMapping('a', b, null);
  const head = (await loadMappingHistory('a')).at(-1)!;
  const write = vi.spyOn(chrome.storage.local, 'set');
  try {
    expect(await applyHistoryChange('a', first, initial, 'restore')).toBe(false);
    expect(await applyHistoryChange('a', head, first, 'restore')).toBe(false);
    expect(await applyHistoryChange('a', head, initial, 'undo')).toBe(false);
    expect(await applyHistoryChange('a', head, { ...first, rules: [b] }, 'undo')).toBe(false);
    expect(await applyHistoryChange('a', { ...head, time: 0 }, first, 'undo')).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(await Promise.all([
      applyHistoryChange('a', head, head, 'undo'), applyHistoryChange('a', head, initial, 'restore'),
    ])).toEqual([true, false]);
    expect(write).toHaveBeenCalledTimes(1);
    expect(await loadMappings('a')).toEqual([a, b]);
  } finally {
    write.mockRestore();
  }
});

it('restores a complete merged snapshot or undoes a past merge without losing later unrelated changes', async () => {
  await updateMappings('a', [b, a, b], []);
  const merged = [combineMappings([b, a])];
  await applyMappingRepair('a', [b, a, b], merged, 'merge');
  const other = { ...b, field: 'meta:c' };
  await updateMappings('a', [other], []);
  const [, , merge, head] = await loadMappingHistory('a');
  expect(merge.action).toBe('merge');
  expect(await applyHistoryChange('a', head, merge, 'undo')).toBe(true);
  expect(await loadMappings('a')).toEqual([b, a, b, other]);
  const latest = (await loadMappingHistory('a')).at(-1)!;
  expect(await applyHistoryChange('a', latest, merge, 'restore')).toBe(true);
  expect(await loadMappings('a')).toEqual(merged);
  expect(await canUndoMappingRepair('a')).toBe(false);
});

it('migrates only legacy repairs whose postimage matches, retaining old duplicate rows', async () => {
  const before = [a, a, b];
  const after = [combineMappings(before)];
  const key = mappingKey('a');
  await chrome.storage.local.set({ [key]: [b], ['formpilot:repairUndo:' + key]: { before, after } });
  expect(await loadMappingHistory('a')).toHaveLength(1);
  await chrome.storage.local.set({ [key]: after });
  expect(await canUndoMappingRepair('a')).toBe(true);
  expect(await undoMappingRepair('a')).toBe(true);
  expect(await loadMappingHistory('a')).toMatchObject([
    { version: 0, time: 0, action: 'initial', rules: before },
    { version: 1, time: 0, action: 'repair', rules: after },
    { version: 2, action: 'undo', targetVersion: 1, rules: before },
  ]);
});

it('rejects broken journal references and stale live data without overwriting either', async () => {
  await updateMappings('a', [a], []);
  const [initial, head] = await loadMappingHistory('a');
  const key = historyKey('a');
  const journal = await readJournal('a');
  await chrome.storage.local.set({ [mappingKey('a')]: [b] });
  expect(await applyHistoryChange('a', head, initial, 'restore')).toBe(false);
  expect(await loadMappings('a')).toEqual([b]);
  await chrome.storage.local.set({ [mappingKey('a')]: [a], [key]: { ...journal, pool: [] } });
  expect(await applyHistoryChange('a', head, initial, 'restore')).toBe(false);
  expect(await loadMappingHistory('a')).toMatchObject([{ action: 'initial', rules: [a] }]);
});

it('leaves both snapshots retryable after an atomic history write fails', async () => {
  await updateMappings('a', [a], []);
  const [initial, head] = await loadMappingHistory('a');
  const write = vi.spyOn(chrome.storage.local, 'set').mockRejectedValueOnce(new Error('quota'));
  try {
    await expect(applyHistoryChange('a', head, initial, 'restore')).rejects.toThrow('quota');
    expect(await loadMappings('a')).toEqual([a]);
    expect(await loadMappingHistory('a')).toEqual([initial, head]);
    expect(await applyHistoryChange('a', head, initial, 'restore')).toBe(true);
  } finally {
    write.mockRestore();
  }
});

it('retains 50 changes and a restorable baseline, interning repeated rules and preserving serials', async () => {
  await updateMappings('a', [a, b], []);
  for (let i = 0; i < 55; i++) {
    await batchMappings('a', await loadMappings('a'), [0], i % 2 ? 'enable' : 'disable');
  }
  const history = await loadMappingHistory('a');
  expect(history).toHaveLength(51);
  expect(history[0]).toMatchObject({ version: 6, time: 0, action: 'initial', rules: [{ enabled: false }, b] });
  expect(history.at(-1)!.version).toBe(56);
  expect((await readJournal('a')).pool).toHaveLength(3);
  await batchMappings('a', await loadMappings('a'), [1], 'delete');
  const latest = await loadMappingHistory('a');
  expect(await applyHistoryChange('a', latest.at(-1)!, latest[0], 'restore')).toBe(true);
  expect((await loadMappingHistory('a')).at(-1)).toMatchObject({ version: 58, targetVersion: 7, rules: latest[0].rules });
});

it('prunes large histories by size while retaining a reversible last change', async () => {
  const peers = Array.from({ length: 64 }, (_, i) => 'meta:' + (0xff000000 + i).toString(16));
  const many = Array.from({ length: 200 }, (_, i) => ({ ...a, peers, site: 'https://s' + i + '.test' }));
  for (const label of ['Name', 'Full name', 'Contact']) {
    await updateMappings('a', many.map(rule => ({ ...rule, label })), []);
  }
  const history = await loadMappingHistory('a');
  expect(history).toHaveLength(2);
  expect(history[0].version).toBe(2);
  expect(history[1].version).toBe(3);
  expect(await applyHistoryChange('a', history[1], history[1], 'undo')).toBe(true);
  expect(await loadMappings('a')).toEqual(history[0].rules);
});

it('starts imported profiles with independent history and clears only the deleted profile', async () => {
  const original = (await createResume('Original')).meta.id;
  await updateMappings(original, [a, b], []);
  await replaceMapping(original, b, null);
  const exported = await exportResume(original);
  expect(exported).not.toContain(b.site);
  const copy = (await importResume(exported)).meta.id;
  expect(await loadMappingHistory(copy)).toMatchObject([{ rules: [] }, { action: 'import', rules: [a] }]);
  await deleteResume(original);
  expect(await chrome.storage.local.get(historyKey(original))).toEqual({});
  expect(await loadMappingHistory(copy)).toHaveLength(2);
});

it('reports a committed undo even if removing its empty compatibility key fails', async () => {
  await updateMappings(null, [a], []);
  const [, head] = await loadMappingHistory(null);
  const remove = vi.spyOn(chrome.storage.local, 'remove').mockRejectedValueOnce(new Error('cleanup'));
  try {
    expect(await applyHistoryChange(null, head, head, 'undo')).toBe(true);
    expect(await loadMappings(null)).toEqual([]);
    expect((await loadMappingHistory(null)).at(-1)).toMatchObject({ action: 'undo', rules: [] });
  } finally {
    remove.mockRestore();
  }
});
