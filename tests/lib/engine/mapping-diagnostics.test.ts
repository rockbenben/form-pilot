import { expect, it } from 'vitest';
import { crossSiteConflictOnly, diagnoseMappings, mappingOverlap } from '@/lib/engine/mapping-diagnostics';
import { combineMappings, type MatchingRule } from '@/lib/storage/mapping-store';

const catalog = new Map([['basic.name', {}], ['custom.business', {}]]);
const rule: MatchingRule = {
  site: 'https://a.test', field: 'label:f', peers: ['label:1', 'label:2', 'label:3'],
  scope: 'similar', sourceId: 'basic.name',
};
const other = { ...rule, site: 'https://b.test' };
const clear = { duplicate: [], conflict: [], invalid: false };

it('links all comparable copies and conflicts while checking missing sources independently', () => {
  const missing = { ...rule, sourceId: 'custom.removed' };
  expect(diagnoseMappings([rule, { ...rule }, missing, { ...missing, enabled: false }], catalog)).toEqual([
    { duplicate: [1], conflict: [2], invalid: false },
    { duplicate: [0], conflict: [2], invalid: false },
    { duplicate: [], conflict: [0, 1], invalid: true },
    { duplicate: [], conflict: [], invalid: true },
  ]);
});

it('flags strong overlap within a site and across eligible sites without relying on captions', () => {
  const shorter = { ...rule, label: 'Alternate caption', peers: rule.peers.slice(0, 2) };
  expect(diagnoseMappings([rule, shorter, { ...other, sourceId: 'custom.business' }], catalog)).toEqual([
    { duplicate: [1], conflict: [2], invalid: false },
    { duplicate: [0], conflict: [2], invalid: false },
    { duplicate: [], conflict: [0, 1], invalid: false },
  ]);
});

it('recognizes a concrete local tie even below the cross-site threshold', () => {
  const left = { ...rule, peers: ['label:1', 'label:2'] };
  const right = { ...rule, peers: ['label:1', 'label:3'], sourceId: 'custom.business' };
  const subset = { ...left, peers: ['label:1'] };
  expect(mappingOverlap(subset, left)).toBeGreaterThan(0);
  expect(mappingOverlap(subset, left)).toEqual(mappingOverlap(subset, right));
  expect(diagnoseMappings([left, right], catalog)[0].conflict).toEqual([1]);
  expect(diagnoseMappings([left, { ...right, site: other.site }], catalog)).toEqual([clear, clear]);
});

it('ignores different signatures, unrelated contexts, intentional site overrides and disabled rules', () => {
  const pairs: [MatchingRule, MatchingRule][] = [
    [rule, { ...rule, field: 'label:ff' }],
    [rule, { ...rule, peers: ['label:4', 'label:5', 'label:6'] }],
    [rule, { ...other, scope: 'site', sourceId: 'custom.business' }],
    [{ ...rule, peers: [] }, { ...other, peers: [] }],
    [{ ...rule, field: 'meta:1' }, { ...other, field: 'meta:1' }],
    [rule, { ...other, enabled: false }],
    [rule, { ...other, enabled: false, sourceId: 'custom.business' }],
  ];
  for (const pair of pairs) {
    expect(diagnoseMappings(pair, catalog)).toEqual([clear, clear]);
    expect(diagnoseMappings(pair.reverse(), catalog)).toEqual([clear, clear]);
  }
});

it('compares all targets once per group, with shared eligibility only on the opted-in targets', () => {
  const merged = combineMappings([{ ...rule, scope: 'site' }, other, { ...other, site: 'https://c.test' }]);
  const shared = { ...rule, site: 'https://d.test', sourceId: 'custom.business' };
  const restricted = { ...shared, scope: 'site' as const };
  expect(diagnoseMappings([merged], catalog)).toEqual([clear]);
  expect(diagnoseMappings([merged, shared], catalog)).toEqual([
    { ...clear, conflict: [1] }, { ...clear, conflict: [0] },
  ]);
  expect(diagnoseMappings([merged, { ...shared, sourceId: rule.sourceId }], catalog)).toEqual([
    { ...clear, duplicate: [1] }, { ...clear, duplicate: [0] },
  ]);
  expect(diagnoseMappings([merged, restricted], catalog)).toEqual([clear, clear]);
  expect(crossSiteConflictOnly(merged, shared)).toBe(true);
  expect(crossSiteConflictOnly(shared, merged)).toBe(true);
  expect(crossSiteConflictOnly(merged, restricted)).toBe(false);
  expect(crossSiteConflictOnly(merged, { ...shared, enabled: false })).toBe(false);
  expect(crossSiteConflictOnly(merged, { ...shared, sourceId: rule.sourceId })).toBe(false);
});

it('will not propose a scope-only repair when a later target competes on the same site', () => {
  const merged = combineMappings([rule, { ...other, scope: 'site' }]);
  const rival = combineMappings([{ ...rule, site: 'https://c.test', sourceId: 'custom.business' },
    { ...other, sourceId: 'custom.business' }]);
  expect(crossSiteConflictOnly(merged, rival)).toBe(false);
  expect(crossSiteConflictOnly(rival, merged)).toBe(false);
  expect(diagnoseMappings([merged, rival], catalog)[0].conflict).toEqual([1]);
  expect(diagnoseMappings([{ ...merged, enabled: false }, rival], catalog)).toEqual([clear, clear]);
});
