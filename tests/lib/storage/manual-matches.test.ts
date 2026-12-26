import { expect, it, vi } from 'vitest';
import {
  batchMappings, changeAnswer, clearMappings, loadAutoMatches, loadAutoSources, loadMappingHistory, loadMappings, loadSharing,
  saveManualMatches, setSharing, updateMappings, type ManualMatch,
} from '@/lib/storage/mapping-store';
import { listFormEntries } from '@/lib/storage/candidate-store';
import { fillMode, loadPolicies, savePolicies } from '@/lib/storage/fill-policy';
import { createResume } from '@/lib/storage/resume-store';
import { runFormPhase } from '@/lib/capture/form-phase';
import type { ScannedItem } from '@/lib/engine/scanner';

const site = 'https://events.test';
const row: ManualMatch = {
  target: { site, field: 'label:a', peers: ['meta:1'] },
  label: 'Guest name', value: 'First secret', kind: 'text',
};

const target = { site: 'https://signup.test', field: row.target.field, peers: ['label:b', 'label:c'] };
const learnedForms = async () => (await loadAutoMatches(null, target.site)).contexts;

it('blocks a cleared field only on this site, preserving the original answer and grant', async () => {
  await saveManualMatches(null, [row], true, true);
  const read = () => Promise.all([listFormEntries(), loadMappings(null), loadSharing(null), loadMappingHistory(null)]);
  const original = await read();
  const expected = [{ site, field: '', mode: 'auto' as const }, { site, field: row.target.field, mode: 'ask' as const }];
  await savePolicies(null, [], expected);
  await saveManualMatches(null, [], false, false, false, [], { expected, rows: [row] });
  const policies = await loadPolicies(null);
  expect(fillMode(policies, site, row.target.field)).toBe('never');
  expect(fillMode(policies, site, 'label:b')).toBe('auto');
  expect(fillMode(policies, target.site, row.target.field)).toBe('auto');
  expect(await read()).toEqual(original);
});

it('commits edits and clears in one write and rejects stale or contradictory reviews', async () => {
  const cleared = { label: 'Office', target: { site, field: 'label:b', peers: [] } };
  const review = (rows = [cleared]) => saveManualMatches(null, [row], true, false, false, [], { expected: [], rows });
  const write = vi.spyOn(chrome.storage.local, 'set');
  try {
    await expect(review([cleared, cleared])).rejects.toThrow();
    await expect(review([{ ...cleared, target: { ...cleared.target, field: row.target.field } }])).rejects.toThrow();
    await expect(review([{ ...cleared, target: { ...cleared.target, site: target.site } }])).rejects.toThrow();
    await expect(review([{ ...cleared, target: { ...cleared.target, field: '' } }])).rejects.toThrow();
    await review();
    await expect(review()).rejects.toThrow('Fill policies changed');
    expect(write).toHaveBeenCalledTimes(1);
    expect(await loadMappings(null)).toHaveLength(1);
    expect(fillMode(await loadPolicies(null), site, cleared.target.field)).toBe('never');
  } finally {
    write.mockRestore();
  }
});

it('retains separate bounded confirmed contexts without storing visited sites, values or making versions', async () => {
  await saveManualMatches(null, [row], true, true);
  const [rule] = await loadMappings(null);
  const history = await loadMappingHistory(null);
  const evidence = { rule, target, value: row.value };
  for (let i = 0; i < 6; i++) {
    const peers = ['label:b', 'label:c' + i];
    await saveManualMatches(null, [], true, false, true, [{ ...evidence, target: { ...target, peers } }]);
  }
  const forms = [5, 4, 3, 2, 1].map(i => ['label:b', 'label:c' + i]);
  await saveManualMatches(null, [], true, false, true, [{ ...evidence, target: { ...target, peers: forms[1] } }]);
  expect(await learnedForms()).toEqual(new Map([[rule.sourceId, forms]]));
  const raw = JSON.stringify(await chrome.storage.local.get('formpilot:manualContexts:'));
  expect(raw).not.toMatch(/secret|https|Guest/);
  expect(await loadMappingHistory(null)).toEqual(history);
  expect((await loadAutoMatches('other', target.site)).contexts.size).toBe(0);
  expect(await changeAnswer(null, [rule], rule.sourceId, row.value, 'Next secret')).toBe(true);
  expect((await learnedForms()).size).toBe(0);
});

it('learns only unambiguous matching manual answers and discards evidence on revocation', async () => {
  await saveManualMatches(null, [row], true, true);
  const [source] = await loadMappings(null);
  await saveManualMatches(null, [{ ...row, target, value: 'Other' }], true);
  expect((await learnedForms()).size).toBe(0);
  await saveManualMatches(null, [{ ...row, target }], true);
  expect(await learnedForms()).toEqual(new Map([[source.sourceId, [target.peers]]]));
  const values = new Map([[source.sourceId, row.value]]);
  for (const cross of [false, true]) expect(await setSharing(null, await loadMappings(null), values, cross)).toBe(true);
  expect((await learnedForms()).size).toBe(0);
  await saveManualMatches(null, [{ ...row, target: { ...row.target, site: 'https://second.test' } }], true, true);
  await saveManualMatches(null, [{ ...row, target }], true);
  expect((await learnedForms()).size).toBe(0);
});

it('ignores stale, unsafe or weak evidence and respects current grants and profile deletion', async () => {
  const id = (await createResume('new')).meta.id;
  await saveManualMatches(id, [row], true, true);
  const [rule] = await loadMappings(id);
  const evidence = { rule, target, value: row.value };
  const read = async () => (await loadAutoMatches(id, target.site)).contexts;
  await saveManualMatches(id, [], true, false, true, [
    { ...evidence, rule: { ...rule, peers: [] } },
    { ...evidence, value: 'Other' },
    { ...evidence, target: { ...target, field: 'label:f' } },
    { ...evidence, target: { ...target, peers: ['label:b', 'meta:c'] } },
    { ...evidence, target: { ...target, site: 'http://other.test' } },
  ]);
  expect((await read()).size).toBe(0);
  await saveManualMatches(id, [], true, false, true, [evidence]);
  expect((await read()).size).toBe(1);
  await batchMappings(id, [rule], [0], 'disable');
  expect((await read()).size).toBe(0);
  await clearMappings(id);
  expect(await chrome.storage.local.get('formpilot:manualContexts:' + id)).toEqual({});
});

it('commits the pinned answer, local consent and mapping together, updating only the approved answer', async () => {
  const write = vi.spyOn(chrome.storage.local, 'set');
  try {
    await saveManualMatches(null, [row], true);
    expect(write).toHaveBeenCalledTimes(1);
    const [rule] = await loadMappings(null);
    expect(rule).toMatchObject({ ...row.target, scope: 'site', label: row.label });
    expect(await loadAutoSources(null, site)).toEqual(new Set([rule.sourceId]));
    expect(await loadAutoSources(null, site + '.other')).toEqual(new Set());
    expect(await loadAutoSources('other', site)).toEqual(new Set());
    await saveManualMatches(null, [{ ...row, value: 'Next secret' }], false);
    expect(await loadAutoSources(null, site)).toEqual(new Set());
    const entries = Object.values(await listFormEntries());
    expect(entries).toHaveLength(1);
    expect(entries[0].candidates).toMatchObject([{ value: 'Next secret', id: entries[0].pinnedId, lastUrl: site }]);
    expect(JSON.stringify(await loadMappingHistory(null))).not.toContain('secret');
  } finally {
    write.mockRestore();
  }
});

it('does not grant auto-fill to disabled, redirected, or imported rules', async () => {
  await saveManualMatches(null, [row], true);
  const rules = await loadMappings(null);
  await batchMappings(null, rules, [0], 'disable');
  expect(await loadAutoSources(null, site)).toEqual(new Set());
  await updateMappings(null, [{ ...rules[0], peers: [] }], await loadMappings(null));
  expect(await loadAutoSources(null, site)).toEqual(new Set());
  await updateMappings('imported', rules, []);
  expect(await loadAutoSources('imported', site)).toEqual(new Set());
});

it('requires explicit cross-site consent and revokes it when saving for the original site only', async () => {
  const other = 'https://signup.test';
  await saveManualMatches(null, [row], true, true);
  const [shared] = await loadMappings(null);
  expect(shared.scope).toBe('similar');
  expect(await loadAutoSources(null, site)).toEqual(new Set([shared.sourceId]));
  expect(await loadAutoSources(null, other)).toEqual(new Set([shared.sourceId]));
  await updateMappings('imported', [shared], []);
  expect(await loadAutoSources('imported', other)).toEqual(new Set());
  await saveManualMatches(null, [{ ...row, value: 'New answer' }], true);
  expect(await loadAutoSources(null, other)).toEqual(new Set());
  expect(await loadAutoSources(null, site)).toEqual(new Set([shared.sourceId]));
  expect(Object.values(await listFormEntries())).toHaveLength(1);
  await saveManualMatches(null, [row], false, true);
  expect((await loadMappings(null))[0].scope).toBe('site');
  expect(await loadAutoSources(null, site)).toEqual(new Set());
  expect(await loadAutoSources(null, other)).toEqual(new Set());
});

it('never broadens a legacy grant by editing scope and rejects redirected cross-site grants', async () => {
  const other = 'https://signup.test';
  await saveManualMatches(null, [row], true);
  const [local] = await loadMappings(null);
  await updateMappings(null, [{ ...local, scope: 'similar' }], [local]);
  expect(await loadAutoSources(null, other)).toEqual(new Set());
  await saveManualMatches(null, [row], true, true);
  const [shared] = await loadMappings(null);
  await batchMappings(null, [shared], [0], 'disable');
  expect(await loadAutoSources(null, other)).toEqual(new Set());
  await updateMappings(null, [{ ...shared, peers: [] }], await loadMappings(null));
  expect(await loadAutoSources(null, other)).toEqual(new Set());
});

it('never leaks a manual answer through the generic label fallback', async () => {
  await saveManualMatches(null, [row], true);
  document.body.innerHTML = '<label>Guest name<input></label>';
  const element = document.querySelector('input')!;
  const item: ScannedItem = {
    element, label: row.label, inputType: 'text', status: 'unrecognized', resumePath: '', confidence: 0, source: 'heuristic',
  };
  expect((await runFormPhase(document, [item], await listFormEntries(), {}, 'other.test')).filled).toBe(0);
  expect(element.value).toBe('');
});

it('rejects a switched profile and invalid batches without partial storage writes', async () => {
  await expect(saveManualMatches('other', [row], true)).rejects.toThrow();
  await expect(saveManualMatches(null, [row, { ...row, label: 'password', target: { ...row.target, field: 'meta:b' } }], true)).rejects.toThrow();
  expect(await listFormEntries()).toEqual({});
  expect(await loadMappings(null)).toEqual([]);
});

it('changes a whole selection together while preserving disabled and previous ask-only settings', async () => {
  const other = 'https://other.test';
  await saveManualMatches(null, [row], true);
  await saveManualMatches(null, [{ ...row, target: { ...row.target, field: 'label:b' } }], false);
  await batchMappings(null, await loadMappings(null), [0], 'disable');
  const before = await loadMappings(null);
  const values = new Map(before.map(r => [r.sourceId, row.value]));
  const count = (await loadMappingHistory(null)).length;
  expect(await setSharing(null, before, values, true)).toBe(true);
  expect(await loadSharing(null)).toEqual(new Set(values.keys()));
  expect(await loadAutoSources(null, other)).toEqual(new Set([before[1].sourceId]));
  expect((await loadMappingHistory(null)).length).toBe(count + 1);
  expect(await setSharing(null, before, values, false)).toBe(false);
  expect(await setSharing(null, await loadMappings(null), values, false)).toBe(true);
  expect(await loadSharing(null)).toEqual(new Set());
  expect(await loadAutoSources(null, site)).toEqual(new Set());
  expect((await loadMappings(null))[0].enabled).toBe(false);
});

it('rejects the whole batch after an answer changed and never puts its value in history', async () => {
  await saveManualMatches(null, [row, { ...row, target: { ...row.target, field: 'label:c' } }], true);
  const rules = await loadMappings(null);
  const id = rules[1].sourceId;
  expect(await changeAnswer(null, rules, id, row.value, 'New secret')).toBe(true);
  expect(await changeAnswer(null, rules, id, row.value, 'Stale')).toBe(false);
  expect(await setSharing(null, rules, new Map(rules.map(r => [r.sourceId, row.value])), true)).toBe(false);
  expect(await loadSharing(null)).toEqual(new Set());
  expect((await listFormEntries())[id.slice(5)].candidates[0].value).toBe('New secret');
  expect(JSON.stringify(await loadMappingHistory(null))).not.toContain('secret');
});

it('edits select captions, retains site permissions and rejects sources shared by multiple rules', async () => {
  await saveManualMatches(null, [{ ...row, kind: 'select', value: '1', displayValue: 'Onsite' }], true);
  const rules = await loadMappings(null);
  const id = rules[0].sourceId;
  expect(await changeAnswer(null, rules, id, 'Onsite', 'Online')).toBe(true);
  expect((await listFormEntries())[id.slice(5)].candidates[0]).toMatchObject({ displayValue: 'Online', value: '1' });
  expect(await loadAutoSources(null, site)).toEqual(new Set([id]));
  await updateMappings(null, [{ ...rules[0], field: 'label:2' }], []);
  const shared = await loadMappings(null);
  expect(await changeAnswer(null, shared, id, 'Online', 'Unknown')).toBe(false);
  expect(await setSharing(null, shared, new Map([[id, 'Online']]), true)).toBe(false);
});

it('does not change answers also used by another profile', async () => {
  await saveManualMatches(null, [row], true);
  const rules = await loadMappings(null);
  const profile = await createResume('another');
  await updateMappings(profile.meta.id, rules, []);
  expect(await changeAnswer(null, rules, rules[0].sourceId, row.value, 'Changed')).toBe(false);
  expect(Object.values(await listFormEntries())[0].candidates[0].value).toBe(row.value);
});
