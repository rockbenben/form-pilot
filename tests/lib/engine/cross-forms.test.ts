// @vitest-environment-options {"url": "https://destination.test/"}
import { afterEach, expect, it, vi } from 'vitest';
import {
  explainPreview, fillSuggestions, inlineSuggestions, manualValue, previewEvidence, suggestAnswers, switchInlineAnswer,
} from '@/lib/engine/manual-forms';
import { mapFields } from '@/lib/engine/field-mappings';
import { prepareFill } from '@/lib/engine/orchestrator';
import { createEmptyResume } from '@/lib/storage/types';
import type { MatchingRule } from '@/lib/storage/mapping-store';

afterEach(() => { document.body.innerHTML = ''; });

async function fixture() {
  document.body.innerHTML = '<input aria-label="公司"><input aria-label="职位"><input aria-label="城市">';
  const input = document.querySelector('input')!;
  const plan = await prepareFill(document, createEmptyResume('a', 'Personal'), null);
  const target = mapFields(plan, [], [], location.origin, 'a').targets.get(0)!;
  const sources = ['One', 'Two', 'One'].map((value, i) => ({ value, id: 'form.manual:' + i, label: '公司', group: 'form' }));
  const grants = new Set(sources.map(s => s.id));
  const blocked = new WeakSet<Element>();
  const rule = (index: number, patch: Partial<MatchingRule> = {}): MatchingRule =>
    ({ ...target, site: 'https://origin' + index + '.test', sourceId: sources[index].id, scope: 'similar', ...patch });
  const page = (...rules: MatchingRule[]) => mapFields(plan, sources, rules, location.origin, 'a', false);
  const suggest = (...rules: MatchingRule[]) => suggestAnswers(page(...rules), grants, blocked);
  return { input, blocked, rule, grants, target, suggest, page };
}

it('applies destination modes without expanding source grants or bypassing uncertainty', async () => {
  const { target, rule, grants, blocked, page } = await fixture();
  const site = { site: target.site, field: '', mode: 'never' as const };
  const field = { site: target.site, field: target.field, mode: 'auto' as const };
  const single = page(rule(0));
  expect(suggestAnswers(single, grants, blocked, [site])).toEqual([]);
  expect(suggestAnswers(single, grants, blocked, [site, field])).toMatchObject([{ automatic: true }]);
  expect(suggestAnswers(single, grants, blocked, [{ ...field, mode: 'ask' }])).toMatchObject([{ automatic: false }]);
  expect(suggestAnswers(single, new Set(), blocked, [field])).toEqual([]);
  expect(suggestAnswers(page(rule(0), rule(1)), grants, blocked, [field])).toMatchObject([{ automatic: false }]);
});

it('deduplicates shared answers and automatically fills only strong, granted matches', async () => {
  const { input, blocked, rule, grants, suggest } = await fixture();
  expect(suggest(rule(0, { scope: 'site' }), rule(1, { enabled: false }))).toEqual([]);
  grants.delete(rule(1).sourceId);
  const rows = suggest(rule(0), rule(1), rule(2));
  expect(rows).toMatchObject([{ automatic: true, options: [{ value: 'One' }] }]);
  expect(rows[0].options[0].sourceId).toBeUndefined();
  expect(fillSuggestions(rows, blocked)).toMatchObject([{ value: 'One' }]);
  expect(input.value).toBe('One');
});

it('requires review for partial matches or competing values, and does not write a default', async () => {
  const { input, blocked, rule, target, suggest } = await fixture();
  const weak = rule(1, { peers: target.peers.slice(0, 1) });
  expect(suggest(rule(1, { peers: [] }))).toEqual([]);
  expect(suggest(weak)).toMatchObject([{ automatic: false, options: [{ value: 'Two' }] }]);
  const rows = suggest(rule(0), weak);
  expect(rows).toMatchObject([{ automatic: false, options: [{ value: 'One' }, { value: 'Two' }] }]);
  expect(fillSuggestions(rows, blocked)).toEqual([]);
  expect(input.value).toBe('');
  expect(fillSuggestions([{ ...rows[0], options: rows[0].options.slice(1) }], blocked)).toHaveLength(1);
  expect(input.value).toBe('Two');
});

it('local exact preference wins and a disabled or unapproved preference prevents fallback', async () => {
  const { rule, grants, suggest } = await fixture();
  const preference = rule(1, { site: location.origin, scope: 'site' });
  expect(suggest(rule(0), preference)).toMatchObject([{ automatic: true, options: [{ value: 'Two' }] }]);
  expect(suggest(rule(0), { ...preference, enabled: false })).toEqual([]);
  grants.delete(preference.sourceId);
  expect(suggest(rule(0), preference)).toEqual([]);
});

it('protects contents populated by a page during a choice and fields changed to password', async () => {
  const { input, blocked, rule, suggest } = await fixture();
  const rows = suggest(rule(0));
  input.value = 'site';
  expect(fillSuggestions(rows, blocked)).toEqual([]);
  expect(input.value).toBe('site');
  input.value = '';
  input.type = 'password';
  expect(fillSuggestions(rows, new WeakSet())).toEqual([]);
  expect(input.value).toBe('');
});

it('asks before using a linked answer without peers, and honors local blocks and revoked grants', async () => {
  const { page, rule, blocked, target } = await fixture();
  const sourceId = 'form.manual:linked:001';
  const mapped = page(rule(0, { sourceId, peers: [] }));
  mapped.catalog.set(sourceId, { id: sourceId, label: '公司', group: 'form', value: 'Studio' });
  const approved = new Set([sourceId]);
  expect(suggestAnswers(mapped, approved, blocked)).toMatchObject([
    { automatic: false, options: [{ value: 'Studio' }] },
  ]);
  expect(suggestAnswers(mapped, approved, blocked, [{ ...target, mode: 'never' }])).toEqual([]);
  expect(suggestAnswers(mapped, new Set(), blocked)).toEqual([]);
});

it('learns distinct shapes without pooling weak matches or bypassing destination policies', async () => {
  const { target, rule, grants, blocked, page, input } = await fixture();
  const sparse = rule(0, { peers: ['label:unrelated'] });
  const mapped = page(sparse);
  const contexts = new Map([[sparse.sourceId, target.peers.map(peer => [peer, 'label:unrelated'].sort())]]);
  expect(suggestAnswers(mapped, grants, blocked)).toEqual([]);
  expect(suggestAnswers(mapped, grants, blocked, [], contexts)).toMatchObject([
    { automatic: false, options: [{ value: 'One', sourceId: sparse.sourceId }] },
  ]);
  contexts.get(sparse.sourceId)!.push(target.peers);
  expect(suggestAnswers(mapped, grants, blocked, [], contexts)).toMatchObject([{ automatic: true }]);
  expect(suggestAnswers(mapped, grants, blocked, [{ ...target, mode: 'ask' }], contexts)).toMatchObject([{ automatic: false }]);
  expect(suggestAnswers(mapped, grants, blocked, [{ ...target, mode: 'never' }], contexts)).toEqual([]);
  expect(suggestAnswers(mapped, new Set(), blocked, [], contexts)).toEqual([]);
  expect(suggestAnswers(page({ ...sparse, enabled: false }), grants, blocked, [], contexts)).toEqual([]);
  expect(suggestAnswers(page({ ...sparse, scope: 'site' }), grants, blocked, [], contexts)).toEqual([]);
  expect(suggestAnswers(page(sparse, rule(1)), grants, blocked, [], contexts)).toMatchObject([{ automatic: false }]);
  input.value = 'Already entered';
  expect(suggestAnswers(mapped, grants, blocked, [], contexts)).toEqual([]);
});

it('requires strong evidence even on the original site of a label-only answer', async () => {
  const { page, rule, blocked, target } = await fixture();
  const sourceId = 'form.manual:linked:001';
  const mapped = page(rule(0, { site: location.origin, sourceId, peers: [] }));
  mapped.catalog.set(sourceId, { id: sourceId, label: '公司', group: 'form', value: 'Studio' });
  const suggest = (peers: string[]) =>
    suggestAnswers(mapped, new Set([sourceId]), blocked, [], new Map([[sourceId, [peers]]]));
  expect(suggest([target.peers[0], 'label:unknown'].sort())).toMatchObject([{ automatic: false }]);
  expect(suggest([...target.peers, 'label:extra', 'label:more'].sort())).toMatchObject([{ automatic: false }]);
  expect(suggest([...target.peers, 'label:extra'].sort())).toMatchObject([{ automatic: true }]);
});

it('keeps a learned match on insecure destinations in review', async () => {
  const { target, page, rule, grants, blocked } = await fixture();
  const partial = rule(0, { peers: target.peers.slice(0, 1) });
  const mapped = page(partial);
  const contexts = new Map([[partial.sourceId, [target.peers]]]);
  const suggest = () => suggestAnswers(mapped, grants, blocked, [], contexts);
  expect(suggest()).toMatchObject([{ automatic: true }]);
  try {
    vi.stubGlobal('location', { origin: target.site, protocol: 'http:' });
    expect(suggest()).toMatchObject([{ automatic: false }]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('distinguishes confidence from form overlap and from forced review', async () => {
  const { page, rule, grants, target, blocked, input } = await fixture();
  const partial = rule(0, { peers: target.peers.slice(0, 1) });
  const mapped = page(partial);
  const contexts = new Map([[partial.sourceId, [target.peers]]]);
  const policies = [{ ...target, mode: 'ask' as const }];
  const [row] = suggestAnswers(mapped, grants, blocked, policies, contexts);
  expect(row.automatic).toBe(false);
  expect(row.evidence).toEqual({
    level: 'high', reason: 'learned', site: partial.site, overlap: 100, common: 2, ask: true,
  });
  input.value = 'Already filled';
  input.focus();
  const preview = previewEvidence(page(partial), grants, policies, contexts);
  expect(preview.get(0)).toEqual(row.evidence);
  expect(input.value).toBe('Already filled');
  expect(document.activeElement).toBe(input);
  expect(previewEvidence(mapped, grants, [{ ...target, mode: 'never' }], contexts).has(0)).toBe(false);
});

it('explains competing candidates separately and respects the preferred local answer', async () => {
  const { page, suggest, rule, grants, target } = await fixture();
  const partial = rule(1, { peers: target.peers.slice(0, 1) });
  const [row] = suggest(rule(0), partial);
  expect(row.evidence).toEqual({ level: 'low', reason: 'conflict' });
  expect(row.options.map(o => o.evidence)).toMatchObject([
    { level: 'high', reason: 'similar', common: 2, overlap: 100 },
    { level: 'medium', reason: 'similar', common: 1, overlap: 67 },
  ]);
  const local = rule(1, { site: location.origin, scope: 'site' });
  expect(previewEvidence(page(rule(0), local), grants, [], new Map()).get(0))
    .toMatchObject({ reason: 'local', level: 'high', site: location.origin });
});

it('reports the actual source and scanner confidence when no manual suggestion applies', async () => {
  const { page } = await fixture();
  const mapped = page();
  mapped.plan[0].value = 'Name';
  mapped.plan[0].scan = { ...mapped.plan[0].scan, source: 'heuristic', confidence: 0.7 };
  mapped.plan[1].value = 'Role';
  mapped.plan[1].scan = { ...mapped.plan[1].scan, source: 'memory', confidence: 1 };
  const preview = previewEvidence(mapped, new Set(), [], new Map());
  expect(preview.get(0)).toEqual({ level: 'medium', reason: 'profile' });
  expect(preview.get(1)).toEqual({ level: 'high', reason: 'memory' });
  expect(preview.get(2)).toEqual({ level: 'low', reason: 'unknown' });
});

it('previews the learned value with its evidence and leaves weak matches unchecked', async () => {
  const { page, target, rule, grants, blocked } = await fixture();
  const partial = rule(0, { peers: target.peers.slice(0, 1) });
  const weak = page(partial);
  explainPreview(weak, grants, [], new Map(), blocked);
  expect(weak.plan[0]).toMatchObject({ value: 'One', match: { skipBulk: true, evidence: { level: 'medium' } } });
  const learned = page(partial);
  explainPreview(learned, grants, [], new Map([[partial.sourceId, [target.peers]]]), blocked);
  expect(learned.plan[0]).toMatchObject({ value: 'One', match: {
    binding: partial.sourceId, skipBulk: false, evidence: { level: 'high', reason: 'learned' },
  } });
});

it('offers alternatives at an occupied field without weakening the default site preference', async () => {
  const { input, page, rule, grants, blocked } = await fixture();
  const local = rule(0, { site: location.origin, scope: 'site' });
  const mapped = page(rule(1), local);
  expect(suggestAnswers(mapped, grants, blocked)[0].options.map(o => o.value)).toEqual(['One']);
  input.value = 'One';
  const rows = inlineSuggestions(mapped, grants, [], new Map());
  expect(rows[0].options.map(o => o.value)).toEqual(['One', 'Two']);
  expect(rows[0].evidence?.reason).toBe('local');
  expect(input.value).toBe('One');
  const before = manualValue(input, true);
  expect(switchInlineAnswer(rows[0], 1, before, rows, blocked)?.value).toBe('Two');
  expect(input.value).toBe('Two');
  expect(blocked.has(input)).toBe(true);
});

it('rejects stale inline choices after edits, grant revocation, policy changes or a different source', async () => {
  const { input, page, rule, grants, blocked, target } = await fixture();
  const mapped = page(rule(0));
  const rows = inlineSuggestions(mapped, grants, [], new Map());
  const [row] = rows;
  const snapshot = manualValue(input, true);
  input.value = 'Typed after opening';
  expect(switchInlineAnswer(row, 0, snapshot, rows, blocked)).toBeUndefined();
  expect(input.value).toBe('Typed after opening');
  input.value = '';
  for (const fresh of [
    inlineSuggestions(mapped, new Set(), [], new Map()),
    inlineSuggestions(mapped, grants, [{ ...target, mode: 'never' }], new Map()),
    inlineSuggestions(page(rule(2, { site: rule(0).site })), grants, [], new Map()),
    [{ ...row, target: { ...target, peers: [] } }],
  ]) expect(switchInlineAnswer(row, 0, snapshot, fresh, blocked)).toBeUndefined();
  expect(input.value).toBe('');
  expect(switchInlineAnswer(row, 0, snapshot, rows, blocked)?.value).toBe('One');
});
