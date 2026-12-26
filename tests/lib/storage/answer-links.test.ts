import { expect, it, vi } from 'vitest';
import { recommendAnswers, recommendedField } from '@/lib/engine/answer-recommendations';
import { listFormEntries, saveFormEntries, updateCandidate } from '@/lib/storage/candidate-store';
import {
  linkAnswers, loadAutoSources, loadMappingHistory, loadMappings, saveManualMatches,
  setSharing, updateMappings, type AnswerLink,
} from '@/lib/storage/mapping-store';

const site = 'https://example.test';
async function fixture(): Promise<AnswerLink[]> {
  await saveFormEntries(['Company', 'Department'].map((label, index) => ({
    selector: 'input', signature: 'abcd' + index, label, index: 0, kind: 'text' as const, value: 'Secret ' + index,
  })), site + '/apply');
  const entries = await listFormEntries();
  return Object.values(entries).map(entry => ({
    signature: entry.signature, candidateId: entry.candidates[0].id, value: entry.candidates[0].value,
    label: entry.label, field: recommendedField(entry.label, entry.kind), site, peers: [],
  }));
}

it('creates independent pinned copies with a single approval and leaves original answers intact', async () => {
  const links = await fixture();
  const before = await listFormEntries();
  const label = 'Employer';
  links[0] = { ...links[0], label, field: recommendedField(label, 'text') };
  const write = vi.spyOn(chrome.storage.local, 'set');
  try {
    expect(await linkAnswers(null, [], links)).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
  } finally {
    write.mockRestore();
  }
  const rules = await loadMappings(null);
  expect(rules).toHaveLength(2);
  expect(rules[0]).toMatchObject({ label, field: links[0].field, scope: 'similar', site });
  expect(await loadAutoSources(null, 'https://another.test')).toEqual(new Set(rules.map(r => r.sourceId)));
  const entries = await listFormEntries();
  expect(entries).toMatchObject(before);
  const key = rules[0].sourceId.slice(5);
  expect(entries[key].linkedSignature).toBe(links[0].signature);
  expect(entries[key].pinnedId).not.toEqual(links[0].candidateId);
  expect(recommendAnswers(entries, rules, {})).toHaveLength(0);
  expect(JSON.stringify(await loadMappingHistory(null))).not.toContain('Secret');
  expect(await setSharing(null, rules, new Map([[rules[0].sourceId, links[0].value]]), false)).toBe(true);
  await saveManualMatches(null, [{ target: rules[0], label, kind: 'text', value: 'Changed' }], true);
  expect((await listFormEntries())[key].linkedSignature).toBe(links[0].signature);
  expect((await listFormEntries())[links[0].signature]).toEqual(before[links[0].signature]);
});

it('rejects stale, redirected, duplicate and unsafe links without partially sharing a batch', async () => {
  const [first, second] = await fixture();
  const before = await listFormEntries();
  for (const invalid of [first, { ...second, label: first.label, field: first.field },
    { ...second, peers: ['label:123'] }, { ...second, site: 'https://unrelated.test' },
    { ...second, label: 'password' }, { ...second, candidateId: 'stale' }, { ...second, value: 'changed' }]) {
    expect(await linkAnswers(null, [], [first, invalid])).toBe(false);
  }
  expect(await listFormEntries()).toEqual(before);
  await updateCandidate(second.signature, second.candidateId, 'New', undefined);
  expect(await linkAnswers(null, [], [first, second])).toBe(false);
  expect(await loadMappings(null)).toEqual([]);
  expect(await loadAutoSources(null, site)).toEqual(new Set());
});

it('does not replace a target hidden inside an existing merged rule', async () => {
  const [link] = await fixture();
  const target = { site, field: link.field, scope: 'site' as const, peers: [] };
  await updateMappings(null, [{ ...target, site: 'https://elsewhere.test', sourceId: 'basic.name', alternates: [target] }], []);
  const rules = await loadMappings(null);
  expect(rules).toHaveLength(1);
  expect(await linkAnswers(null, [], [link])).toBe(false);
  expect(await linkAnswers(null, rules, [link])).toBe(false);
  expect(await loadMappings(null)).toEqual(rules);
});
