import { expect, it } from 'vitest';
import { fillMode, loadPolicies, policyKey, savePolicies, type FillPolicy } from '@/lib/storage/fill-policy';

const site = 'https://forms.test';
const all: FillPolicy = { site, field: '', mode: 'ask' };
const blocked: FillPolicy = { site, field: 'label:ab21', label: 'Address', mode: 'never' };

it('applies field exceptions only on the exact origin in the active profile', async () => {
  expect(await savePolicies('a', [], [blocked, all])).toBe(true);
  const rows = await loadPolicies('a');
  expect(rows).toEqual([blocked, all]);
  expect(fillMode(rows, site, blocked.field)).toBe('never');
  expect(fillMode(rows, site, 'meta:1')).toBe('ask');
  expect(fillMode(rows, 'https://forms.test:3333', blocked.field)).toBe('auto');
  expect(await loadPolicies(null)).toEqual([]);
  expect(await savePolicies('a', rows, [])).toBe(true);
  expect(await loadPolicies('a')).toEqual([]);
});

it('rejects concurrent changes based on a stale list', async () => {
  const results = await Promise.all([savePolicies(null, [], [all]), savePolicies(null, [], [blocked])]);
  expect(results).toEqual([true, false]);
  expect(await loadPolicies(null)).toEqual([all]);
});

it('rejects invalid origins, unsafe field identifiers, duplicate keys and malformed stored policies', async () => {
  for (const next of [[all, all], [{ ...all, site: site + '/profile' }], [{ ...all, site: 'file:///' }],
    [{ ...all, field: 'value' }], [{ ...all, field: 'label:abc', label: '\n' }]]) {
    expect(await savePolicies(null, [], next)).toBe(false);
  }
  await chrome.storage.local.set({ [policyKey(null)]: [{ ...blocked, mode: 'invalid' }] });
  await expect(loadPolicies(null)).rejects.toThrow();
});
