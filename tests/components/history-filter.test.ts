import { expect, it } from 'vitest';
import { emptyFilter, filterHistory, historyIndex, type HistoryFilter } from '@/entrypoints/dashboard/history-filter';
import { makeT } from '@/lib/i18n/core';
import type { MappingVersion, MatchingRule } from '@/lib/storage/mapping-store';

const original: MatchingRule = {
  site: 'https://signup.test', field: 'label:1', peers: [], label: 'Old contact',
  scope: 'site', sourceId: 'basic.email',
};
const changed: MatchingRule = {
  ...original, scope: 'similar', label: 'Recipient', sourceId: 'custom.work', enabled: false,
};
const alternate = {
  site: 'https://billing.test', field: 'label:1', label: 'Invoice', peers: [], scope: 'site' as const,
};
const merged: MatchingRule = { ...changed, alternates: [alternate] };
const other: MatchingRule = { ...original, field: 'meta:de', label: 'Username', sourceId: 'basic.name' };
const start = new Date(2026, 2, 8).getTime();
const end = new Date(2026, 2, 9).getTime() - 1;
const versions: MappingVersion[] = [
  { id: 'a', version: 5, time: 0, action: 'initial', rules: [other, original] },
  { id: 'b', version: 6, time: start - 1, action: 'edit', rules: [other, changed] },
  { id: 'c', version: 7, time: start, action: 'merge', rules: [other, merged] },
  { id: 'd', version: 8, time: end, action: 'delete', rules: [other] },
  { id: 'e', version: 9, time: end + 1, action: 'restore', targetVersion: 5, rules: [other, original] },
];
const catalog = new Map([
  ['basic.email', { id: 'basic.email', group: 'Personal', label: 'Inbox', value: 'private@example.com' }],
  ['custom.work', { id: 'custom.work', group: 'Office', label: '工作邮箱', value: 'secret' }],
]);
const index = historyIndex(versions, catalog, makeT('zh_CN'));

function search(filter: Partial<HistoryFilter>) {
  return filterHistory(versions, index, { ...emptyFilter, ...filter }).map(v => v.version);
}

it('includes the entire starting version but only changed rules on subsequent versions', () => {
  expect(search({ query: 'Username' })).toEqual([5]);
  expect(search({ query: 'Old CONTACT' })).toEqual([9, 6, 5]);
  expect(search({ query: '工作邮箱  inbox    recipient' })).toEqual([6]);
  expect(search({ query: 'private@example.com' })).toEqual([]);
  expect(search({ query: 'secret' })).toEqual([]);
});

it('finds merged targets, deleted labels and localized descriptions before and after edits', () => {
  expect(search({ query: 'billing.test Invoice label:1' })).toEqual([8, 7]);
  expect(search({ query: '修改规则 仅本站 已停用 跨站相似表单 ＯＦＦＩＣＥ' })).toEqual([6]);
  expect(search({ query: 'v5', action: 'restore' })).toEqual([9]);
  expect(search({ query: 'Custom.Work', action: 'delete', from: '2026-03-08', to: '2026-03-08' })).toEqual([8]);
});

it('uses inclusive local day boundaries and excludes undated versions only for date filters', () => {
  expect(search({ from: '2026-03-08', to: '2026-03-08' })).toEqual([8, 7]);
  expect(search({ from: '2026-03-08' })).toEqual([9, 8, 7]);
  expect(search({ to: '2026-03-08' })).toEqual([8, 7, 6]);
  expect(search({ from: '2026-03-09', to: '2026-03-08' })).toEqual([]);
  expect(search({ action: 'initial' })).toEqual([5]);
});

it('returns newest first without mutating the timeline or requiring an index for blank searches', () => {
  const results = filterHistory(versions, [], { ...emptyFilter, query: '  ' });
  expect(results.map(v => v.version)).toEqual([9, 8, 7, 6, 5]);
  expect(results.at(-1)).toBe(versions[0]);
  expect(filterHistory([], [], emptyFilter)).toEqual([]);
});

it('searches annotations and all archived targets without attributing missing intervening edits', () => {
  const rows = [
    { ...versions[0], action: 'edit' as const, archived: true, favorite: true, note: 'Tax use', tags: ['VAT'] },
    { ...versions[1], action: 'initial' as const, pinned: true, tags: ['VAT2'] },
  ];
  const terms = historyIndex(rows, catalog, makeT('en'));
  expect(filterHistory(rows, terms, { ...emptyFilter, query: 'tax VAT', favorite: true })).toEqual([rows[0]]);
  expect(filterHistory(rows, terms, { ...emptyFilter, tag: 'vat' })).toEqual([rows[0]]);
  expect(filterHistory(rows, terms, { ...emptyFilter, query: 'Username', pinned: true })).toEqual([rows[1]]);
  expect(filterHistory(rows, terms, { ...emptyFilter, query: 'Old contact', pinned: true })).toEqual([]);
});
