// @vitest-environment-options {"url": "https://signup.test/"}
import { afterEach, expect, it } from 'vitest';
import { rememberChoices, rememberPreview } from '@/lib/engine/confirmed-matches';
import { applyCorrections, mapFields } from '@/lib/engine/field-mappings';
import { applyFillPlan, type FillEdit } from '@/lib/engine/fill-plan';
import { fillSuggestions, suggestAnswers } from '@/lib/engine/manual-forms';
import { prepareFill } from '@/lib/engine/orchestrator';
import { loadAutoMatches, loadMappings, saveManualMatches } from '@/lib/storage/mapping-store';
import { createEmptyResume } from '@/lib/storage/types';

afterEach(() => { document.body.innerHTML = ''; });

async function fixture() {
  document.body.innerHTML = '<form><input aria-label="公司"><input aria-label="职位"><input aria-label="城市"></form>';
  const plan = await prepareFill(document, createEmptyResume('_', '_'), null);
  const target = mapFields(plan, [], [], location.origin, null).targets.get(0)!;
  const value = 'Studio';
  await saveManualMatches(null, [{
    label: '公司', value, kind: 'text', target: { ...target, site: 'https://original.test', peers: target.peers.slice(0, 1) },
  }], true, true);
  const [rule] = await loadMappings(null);
  const sources = [{ id: rule.sourceId, value, label: '公司', group: 'form' }];
  const page = () => mapFields(plan, sources, [rule], location.origin, null);
  const edit: FillEdit = { id: 0, value, mapping: { sourceId: rule.sourceId, scope: 'site' } };
  return { page, target, edit, rule, input: document.querySelector('input')! };
}

it('keeps an approved source independent when correcting its mapping in preview', async () => {
  const { page, target, edit, rule } = await fixture();
  const fresh = page();
  const changes = applyCorrections(page(), fresh, [edit]);
  const result = await applyFillPlan(fresh.plan, null, [edit]);
  expect(await rememberPreview(fresh, changes, result)).toBe(1);
  const matches = await loadAutoMatches(null, 'https://next.test');
  expect(matches.grants).toEqual(new Set([rule.sourceId]));
  expect(matches.contexts.get(rule.sourceId)).toEqual([target.peers]);
  expect(await loadMappings(null)).toMatchObject([rule, { ...target, scope: 'site' }]);
});

it('does not learn a temporary override from preview', async () => {
  const { page, edit } = await fixture();
  const fresh = page();
  edit.value = 'Different';
  const changes = applyCorrections(page(), fresh, [edit]);
  expect(await rememberPreview(fresh, changes, await applyFillPlan(fresh.plan, null, [edit]))).toBe(0);
  expect(await loadMappings(null)).toHaveLength(1);
  expect((await loadAutoMatches(null, location.origin)).contexts.size).toBe(0);
});

it('drops a choice if a later page handler changes the filled control', async () => {
  const { page, input } = await fixture();
  const mapped = page();
  const { grants } = await loadAutoMatches(null, location.origin);
  const blocked = new WeakSet<Element>();
  const choices = suggestAnswers(mapped, grants, blocked);
  const filled = fillSuggestions(choices, blocked);
  expect(filled).toHaveLength(1);
  input.value = 'Page default';
  await rememberChoices(mapped, choices, filled);
  expect(await loadMappings(null)).toHaveLength(1);
  expect((await loadAutoMatches(null, location.origin)).contexts.size).toBe(0);
});
