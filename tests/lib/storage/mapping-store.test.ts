import { expect, it, vi } from 'vitest';
import {
  addMappingLabels,
  applyMappingRepair,
  batchMappings,
  canUndoMappingRepair,
  clearMappings,
  combineMappings,
  ruleTargets,
  undoMappingRepair,
  loadMappings,
  mappingKey,
  mergeUnassignedMappings,
  parseMappings,
  replaceMapping,
  updateMappings,
  type MatchingRule,
} from '@/lib/storage/mapping-store';

const legacy: MatchingRule = {
  site: 'https://events.test:8080',
  field: 'label:abcd',
  peers: ['label:2', 'meta:18a'],
  sourceId: 'basic.email',
  scope: 'site',
};
const named: MatchingRule = { ...legacy, field: 'meta:c', label: '收件人', sourceId: 'custom.联系人' };

it('supports unlabeled rules and keeps only mapping metadata from a backup', () => {
  expect(parseMappings(undefined)).toEqual([]);
  expect(parseMappings([legacy, { ...named, value: 'private', path: 'other' }])).toEqual([legacy, named]);
  const ids = [
    'basic.email:legacy:profile:email-0', 'basic.phone:work', 'basic.socialLinks.github',
    'education[7].honors', 'work[12].title', 'projects[0].techStack', 'skills.tools',
    'jobPreference.industries', 'custom.invoice title', 'form.23e5',
  ];
  for (const sourceId of ids) {
    const rule = { ...named, sourceId, scope: 'similar' };
    expect(parseMappings([rule])).toEqual([rule]);
  }
});

it('rejects malformed or ambiguous backups instead of partially accepting them', () => {
  for (const bad of [
    { site: 'javascript:alert(1)' }, { site: 'https://user:pass@other.test' }, { site: 'https://events.test/path' },
    { field: 'unknown' }, { field: 'label:123456789' }, { peers: ['meta:d', 'meta:d'] },
    { peers: ['label:1', named.field] }, { peers: ['meta:d', 'label:1'] }, { peers: [1] },
    { peers: Array.from({ length: 65 }, (_, i) => 'label:' + i.toString(16)).sort() },
    { scope: 'once' }, { label: ' ' }, { label: 'a'.repeat(121) }, { label: '验证码' },
    { enabled: 'false' }, { enabled: null }, { enabled: 1 },
    { sourceId: 'basic.avatar' }, { sourceId: 'work[].title' }, { sourceId: 'work[1].__proto__' },
    { sourceId: 'custom.Password' }, { sourceId: 'custom.验证码' }, { sourceId: 'form.' },
  ]) {
    expect(parseMappings([legacy, { ...named, ...bad }])).toBeNull();
  }
  expect(parseMappings(null)).toBeNull();
  expect(parseMappings([legacy, { ...legacy, sourceId: 'basic.name' }])).toBeNull();
  expect(parseMappings(Array.from({ length: 251 }, (_, i) => ({ ...named, site: 'https://s' + i + '.test' })))).toBeNull();
});

it('updates only selected copies in storage order, even for identical local rules', async () => {
  const initial = [legacy, named, legacy];
  await updateMappings('a', initial, []);
  await updateMappings(null, [legacy], []);
  const write = vi.spyOn(chrome.storage.local, 'set');
  try {
    expect(await batchMappings('a', initial, [2, 1], 'enable')).toBe(true);
    expect(write).not.toHaveBeenCalled();
    expect(await batchMappings('a', initial, [2, 1], 'disable')).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    const disabled = await loadMappings('a');
    expect(disabled).toEqual([legacy, { ...named, enabled: false }, { ...legacy, enabled: false }]);
    expect(await batchMappings('a', disabled, [2, 1], 'enable')).toBe(true);
    expect(write).toHaveBeenCalledTimes(2);
    const active = await loadMappings('a');
    expect(active).toEqual([legacy, { ...named, enabled: true }, { ...legacy, enabled: true }]);
    expect(await batchMappings('a', active, [2, 0], 'delete')).toBe(true);
    expect(await loadMappings('a')).toEqual([active[1]]);
    expect(await batchMappings('a', [active[1]], [0], 'delete')).toBe(true);
    expect(await chrome.storage.local.get(mappingKey('a'))).toEqual({});
    expect(await loadMappings(null)).toEqual([legacy]);
  } finally {
    write.mockRestore();
  }
});

it('rejects the entire operation on stale or invalid selections, including queued deletes', async () => {
  const rows = [legacy, named];
  await updateMappings(null, rows, []);
  for (const indices of [[], [0, 2], [0, 0], [-1], [0.5]]) {
    expect(await batchMappings(null, rows, indices, 'delete')).toBe(false);
  }
  for (const snapshot of [[legacy], [named, legacy], [legacy, { ...named, label: 'Other' }]]) {
    expect(await batchMappings(null, snapshot, [0], 'delete')).toBe(false);
  }
  expect(await Promise.all([
    batchMappings(null, rows, [0], 'disable'),
    batchMappings(null, rows, [0, 1], 'delete'),
  ])).toEqual([true, false]);
  expect(await loadMappings(null)).toEqual([{ ...legacy, enabled: false }, named]);
});

it('keeps an edited rule disabled until re-enabled or explicitly rematched in preview', async () => {
  const disabled = { ...legacy, enabled: false };
  await updateMappings('a', [disabled], []);
  expect(await replaceMapping('a', legacy, null)).toBe(false);
  expect(await replaceMapping('a', disabled, { ...legacy, sourceId: 'basic.name' })).toBe(true);
  expect(await loadMappings('a')).toEqual([{ ...disabled, sourceId: 'basic.name' }]);
  await updateMappings('a', [legacy], []);
  expect(await loadMappings('a')).toEqual([legacy]);
});

it('serializes edits, refuses stale deletes or changed targets and removes the last key', async () => {
  await updateMappings('a', [legacy, named], []);
  const next: MatchingRule = { ...legacy, scope: 'similar', sourceId: 'basic.name' };
  expect(await Promise.all([
    replaceMapping('a', legacy, next),
    replaceMapping('a', legacy, null),
  ])).toEqual([true, false]);
  expect(await replaceMapping('a', next, named)).toBe(false);
  expect(await replaceMapping('a', next, { ...next, sourceId: 'basic.avatar' })).toBe(false);
  expect(await replaceMapping('b', next, null)).toBe(false);
  expect(await loadMappings('a')).toEqual([next, named]);
  expect(await replaceMapping('a', named, null)).toBe(true);
  expect(await replaceMapping('a', next, null)).toBe(true);
  expect(await chrome.storage.local.get(mappingKey('a'))).toEqual({});
});

it('merges unassigned rules without overwriting local matches or evicting them at the limit', async () => {
  await updateMappings(null, [legacy], []);
  const incoming = Array.from({ length: 250 }, (_, i) => ({ ...named, site: 'https://s' + i + '.test' }));
  await mergeUnassignedMappings([{ ...legacy, sourceId: 'basic.name' }, named]);
  expect(await loadMappings(null)).toEqual([named, legacy]);
  await mergeUnassignedMappings(incoming);
  await mergeUnassignedMappings(incoming);
  expect(await loadMappings(null)).toEqual([...incoming.slice(2), named, legacy]);
});

it('edits the chosen local copy and rejects a stale position', async () => {
  const copy = { ...legacy, label: 'Invoice' };
  await updateMappings('a', [legacy, copy], []);
  const edited = { ...copy, sourceId: 'basic.name' };
  expect(await replaceMapping('a', copy, edited, 1)).toBe(true);
  expect(await loadMappings('a')).toEqual([legacy, edited]);
  expect(await replaceMapping('a', copy, null, 1)).toBe(false);
});

const second: MatchingRule = { ...legacy, site: 'https://other.test', scope: 'similar', label: 'Email' };
const third: MatchingRule = { ...legacy, site: 'https://third.test' };

it('validates the whole merged group and counts targets across all groups', () => {
  const group = combineMappings([legacy, second]);
  const alternate = group.alternates![0];
  expect(alternate).not.toHaveProperty('sourceId');
  expect(alternate).not.toHaveProperty('enabled');
  expect(parseMappings([group])).toEqual([group]);
  expect(parseMappings([group, second])).toBeNull();
  expect(parseMappings([second, group])).toBeNull();
  expect(parseMappings([{ ...group, alternates: [] }])).toEqual([legacy]);
  for (const bad of [
    { field: 'meta:9' }, { peers: ['bad'] }, { site: 'bad' }, { scope: 'bad' },
    { site: group.site }, { label: '验证码' }, { enabled: true },
    { sourceId: 'basic.name' }, { alternates: [alternate] },
  ]) {
    expect(parseMappings([{ ...group, alternates: [{ ...alternate, ...bad }] }])).toBeNull();
  }
  const many = Array.from({ length: 249 }, (_, i) => ({ ...legacy, site: 'https://s' + i + '.test' }));
  expect(parseMappings([combineMappings([legacy, ...many])])).toHaveLength(1);
  expect(parseMappings([group, ...many])).toBeNull();
});

it('flattens merged targets and preserves original scopes, including broader exact copies', async () => {
  const group = combineMappings([legacy, combineMappings([second, third]), { ...legacy, scope: 'similar' }]);
  expect(ruleTargets(group).map(t => t.scope)).toEqual(['similar', 'similar', 'site']);
  await updateMappings('a', [group], []);
  const next = { ...group, sourceId: 'basic.name' };
  expect(await replaceMapping('a', group, next)).toBe(true);
  expect(await loadMappings('a')).toEqual([next]);
  expect(await replaceMapping('a', next, { ...next, scope: 'site' })).toBe(true);
  expect(ruleTargets((await loadMappings('a'))[0]).map(t => t.scope)).toEqual(['site', 'site', 'site']);
});

it('forgets and reassigns just one variant and never duplicates a target', async () => {
  const group = combineMappings([legacy, second, third]);
  await updateMappings(null, [group], []);
  await addMappingLabels(null, [{ ...third, label: 'Other' }]);
  const labelled = { ...third, label: 'Other' };
  await updateMappings(null, [], [legacy]);
  expect(await loadMappings(null)).toEqual([combineMappings([second, labelled])]);
  const updated = { ...third, sourceId: 'basic.phone' };
  await updateMappings(null, [updated], []);
  expect(await loadMappings(null)).toEqual([second, updated]);
  await mergeUnassignedMappings([group]);
  expect(await loadMappings(null)).toEqual([legacy, second, updated]);
  await updateMappings('a', [group], []);
  await updateMappings('a', [], [second]);
  expect(await loadMappings('a')).toEqual([combineMappings([legacy, third])]);
  const many = Array.from({ length: 249 }, (_, i) => ({ ...legacy, site: 'https://s' + i + '.test' }));
  await updateMappings('a', many, []);
  expect(await loadMappings('a')).toEqual([third, ...many]);
});

it('commits repair and undo in a single write each, including old identical copies', async () => {
  const original = [legacy, named, second, legacy];
  const merged = [combineMappings([legacy, second]), named];
  await updateMappings('a', original, []);
  const write = vi.spyOn(chrome.storage.local, 'set');
  try {
    expect(await applyMappingRepair('a', original, original)).toBe(false);
    expect(await applyMappingRepair('a', original, [third])).toBe(false);
    expect(await applyMappingRepair('a', original, [legacy, named])).toBe(false);
    expect(await applyMappingRepair('a', original, [second, second])).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(await applyMappingRepair('a', original, merged)).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    expect(await loadMappings('a')).toEqual(merged);
    expect(await canUndoMappingRepair('a')).toBe(true);
    expect(await undoMappingRepair(null)).toBe(false);
    expect(await undoMappingRepair('a')).toBe(true);
    expect(write).toHaveBeenCalledTimes(2);
    expect(await loadMappings('a')).toEqual(original);
    expect(await canUndoMappingRepair('a')).toBe(false);
    expect(await undoMappingRepair('a')).toBe(false);
  } finally {
    write.mockRestore();
  }
});

it('guards both repair and undo against stale alternate metadata and later writes', async () => {
  const original = [legacy, second];
  const repaired = [combineMappings(original)];
  const different = [combineMappings([legacy, { ...second, label: 'Changed' }])];
  await updateMappings('a', original, []);
  expect(await applyMappingRepair('a', original, repaired)).toBe(true);
  expect(await applyMappingRepair('a', different, original)).toBe(false);
  await chrome.storage.local.set({ [mappingKey('a')]: different });
  expect(await canUndoMappingRepair('a')).toBe(false);
  expect(await undoMappingRepair('a')).toBe(false);
  expect(await loadMappings('a')).toEqual(different);
  expect(await applyMappingRepair('a', different, repaired)).toBe(true);
  expect(await batchMappings('a', repaired, [0], 'disable')).toBe(true);
  await chrome.storage.local.set({ [mappingKey('a')]: repaired });
  expect(await undoMappingRepair('a')).toBe(false);
  expect(await applyMappingRepair('a', repaired, different)).toBe(true);
  await clearMappings('a');
  await chrome.storage.local.set({ [mappingKey('a')]: different });
  expect(await undoMappingRepair('a')).toBe(false);
});

it('leaves repair and undo retryable after a failed read or write', async () => {
  const original = [legacy, second];
  const repaired = [combineMappings(original)];
  await updateMappings(null, original, []);
  const read = vi.spyOn(chrome.storage.local, 'get');
  const write = vi.spyOn(chrome.storage.local, 'set');
  try {
    read.mockRejectedValueOnce(new Error('read'));
    await expect(applyMappingRepair(null, original, repaired)).rejects.toThrow('read');
    expect(write).not.toHaveBeenCalled();
    write.mockRejectedValueOnce(new Error('quota'));
    await expect(applyMappingRepair(null, original, repaired)).rejects.toThrow('quota');
    expect(await loadMappings(null)).toEqual(original);
    expect(await canUndoMappingRepair(null)).toBe(false);
    expect(await applyMappingRepair(null, original, repaired)).toBe(true);
    write.mockRejectedValueOnce(new Error('quota'));
    await expect(undoMappingRepair(null)).rejects.toThrow('quota');
    expect(await loadMappings(null)).toEqual(repaired);
    expect(await undoMappingRepair(null)).toBe(true);
    expect(await loadMappings(null)).toEqual(original);
  } finally {
    read.mockRestore();
    write.mockRestore();
  }
});
