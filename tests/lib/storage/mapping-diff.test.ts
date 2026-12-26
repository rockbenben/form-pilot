import { expect, it } from 'vitest';
import { mappingDiff, restoreSelection, undoVersion } from '@/lib/storage/mapping-diff';
import type { MappingVersion } from '@/lib/storage/mapping-journal';
import type { MatchingRule, RuleTarget } from '@/lib/storage/mapping-store';

const a: MatchingRule = {
  site: 'https://a.test', field: 'label:1', peers: [], sourceId: 'basic.email', scope: 'site',
};
const b: MatchingRule = { ...a, site: 'https://b.test', scope: 'similar', label: '邮箱' };
const c: MatchingRule = { ...a, peers: ['label:2'] };
const d: MatchingRule = { ...a, field: 'label:3' };
const disabled = { ...a, enabled: false };
const edited = { ...c, sourceId: 'basic.phone' };
const alt: RuleTarget = { site: b.site, field: b.field, peers: [], scope: b.scope, label: b.label };
const merged: MatchingRule = { ...a, alternates: [alt] };

function history(...snapshots: MatchingRule[][]): MappingVersion[] {
  return snapshots.map((rules, i) => ({
    id: String(i), version: i + 1, time: i, action: 'edit', rules,
  }));
}

it('compares sources, scopes, labels and enabled states by site, field and peers', () => {
  const changed = { ...b, scope: 'site' as const };
  const named = { ...d, label: '联系邮箱' };
  expect(mappingDiff([a, b, c, d], [edited, disabled, named, changed])).toEqual([
    { before: [a], after: [disabled] },
    { before: [b], after: [changed] },
    { before: [c], after: [edited] },
    { before: [d], after: [named] },
  ]);
  expect(mappingDiff([a], [{ ...a, enabled: true }])).toEqual([]);
  expect(mappingDiff([a, b], [c, b])).toEqual([
    { before: [a], after: [] }, { before: [], after: [c] },
  ]);
});

it('groups a merge or partial split, including changes just to alternate targets', () => {
  expect(mappingDiff([a, c, b], [merged, c])).toEqual([{ before: [a, b], after: [merged] }]);
  expect(mappingDiff([merged], [b, disabled])).toEqual([{ before: [merged], after: [b, disabled] }]);
  const named = { ...merged, alternates: [{ ...alt, label: '电子邮件' }] };
  expect(mappingDiff([merged], [named])).toEqual([{ before: [merged], after: [named] }]);
  expect(undoVersion(history([merged, c], [b, c, disabled], [b, edited, disabled]), 1))
    .toEqual([merged, edited]);
});

it('counts identical copies individually and restores their old positions', () => {
  expect(mappingDiff([a, a], [a])).toEqual([{ before: [a], after: [] }]);
  expect(mappingDiff([a, a], [disabled, a])).toEqual([{ before: [a], after: [disabled] }]);
  expect(undoVersion(history([a, c, a], [c, a], [edited, a, b]), 1)).toEqual([a, edited, a, b]);
});

it('undoes a batch without losing later additions, deletions or edits', () => {
  const off = { ...b, enabled: false };
  const versions = history([a, c, b, d], [off, c, d, disabled], [off, edited, disabled]);
  expect(undoVersion(versions, 2)).toEqual([off, c, d, disabled]);
  expect(undoVersion(versions, 1)).toEqual([a, edited, b]);
  expect(undoVersion(history([a, b, c], [c], [d, edited]), 1)).toEqual([d, a, b, edited]);
  expect(undoVersion(history([a], [a, b], [d, b, disabled]), 1)).toEqual([d, disabled]);
  expect(undoVersion(history([c, a, b], [c, disabled, b], [disabled, b, edited]), 1))
    .toEqual([a, b, edited]);
});

it('blocks overlapping edits, reintroduced targets and changes later reversed', () => {
  expect(undoVersion(history([a, b], [merged], [a, b]), 1)).toBeNull();
  expect(undoVersion(history([merged], [a], [a, b]), 1)).toBeNull();
  expect(undoVersion(history([a], [disabled], [a], [disabled]), 1)).toBeNull();
  expect(undoVersion(history([a], [], [b], [a, b]), 1)).toBeNull();
  expect(undoVersion(history([a, b], [disabled, b], [b, disabled]), 1)).toBeNull();
});

it('handles pure reordering and rejects invalid, baseline and unchanged selections', () => {
  expect(mappingDiff([a, c, b], [b, c, a])).toEqual([{ before: [a, b], after: [b, a], orderOnly: true }]);
  const versions = history([a, b], [b, a], [b, a]);
  expect(undoVersion(versions, 1)).toEqual([a, b]);
  for (const index of [-1, 0, 1.5, 2, 3, NaN]) expect(undoVersion(versions, index)).toBeNull();
  expect(undoVersion([], 1)).toBeNull();
});

it('restores both priority and content after a mixed edit, retaining later additions', () => {
  const versions = history([a, b, c], [c, b, disabled]);
  expect(undoVersion(versions, 1)).toEqual([a, b, c]);
  expect(undoVersion(history([a, b, c], [c, b, disabled], [c, b, disabled, d]), 1))
    .toEqual([a, b, c, d]);
});

it('counts alternate targets toward the limit without evicting newer rules', () => {
  const many = Array.from({ length: 249 }, (_, i) => ({ ...c, site: 'https://' + i + '.test' }));
  expect(undoVersion(history([merged], [], many), 1)).toBeNull();
  expect(undoVersion(history([merged], [], many.slice(1)), 1)).toEqual([merged, ...many.slice(1)]);
});

it('restores only selected edits, additions and removals in either direction', () => {
  const current = [disabled, b, edited];
  const target = [a, d, c];
  expect(restoreSelection(current, target, [0])).toEqual([a, b, edited]);
  expect(restoreSelection(current, target, [1])).toEqual([disabled, edited]);
  expect(restoreSelection(current, target, [3, 0])).toEqual([a, b, d, edited]);
  expect(restoreSelection(current, target, [3, 1, 2, 0])).toEqual(target);
  expect(restoreSelection(target, current, [2])).toEqual([a, d, edited]);
  expect(restoreSelection([], current, [2, 0])).toEqual([disabled, edited]);
  expect(restoreSelection(current, [], [0, 1, 2])).toEqual([]);
  expect(current).toEqual([disabled, b, edited]);
  expect(target).toEqual([a, d, c]);
});

it('keeps merge and split groups intact and handles interned duplicates by slot', () => {
  expect(restoreSelection([merged, c], [a, edited, b], [0])).toEqual([a, c, b]);
  expect(restoreSelection([a, c, b], [merged, edited], [0])).toEqual([merged, c]);
  expect(restoreSelection([a, c, a], [disabled, edited, a], [0])).toEqual([disabled, c, a]);
  expect(restoreSelection([a, a, c], [a, edited], [0])).toEqual([a, c]);
  expect(restoreSelection([a, c], [a, a, edited], [1])).toEqual([a, a, c]);
});

it('can restore priority independently and never drops unselected rows to fit a limit', () => {
  const current = [a, c, b];
  const target = [b, edited, a];
  expect(restoreSelection(current, target, [0])).toEqual([a, edited, b]);
  expect(restoreSelection(current, target, [1])).toEqual([b, c, a]);
  expect(restoreSelection(current, target, [1, 0])).toEqual(target);
  const many = Array.from({ length: 249 }, (_, i) => ({ ...d, site: 'https://' + i + '.test' }));
  expect(restoreSelection(many, [merged], [249])).toBeNull();
  expect(restoreSelection(many, [merged], [249, 0])).toEqual([merged, ...many.slice(1)]);
  for (const selection of [[], [-1], [2], [1, 1], [0.5], [NaN], Array(1)]) {
    expect(restoreSelection(current, target, selection)).toBeNull();
  }
  expect(restoreSelection(current, current, [0])).toBeNull();
});
