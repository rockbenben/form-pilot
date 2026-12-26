import { expect, it } from 'vitest';
import { planRepairs, repairedMappings } from '@/lib/engine/mapping-repairs';
import { diagnoseMappings } from '@/lib/engine/mapping-diagnostics';
import { ruleTargets, type MatchingRule } from '@/lib/storage/mapping-store';

const sources = ['name', 'email', 'location'].map(key => ({
  id: 'basic.' + key, group: 'Profile', label: key, value: key,
}));
const catalog = new Map(sources.map(s => [s.id, s]));
const shared: MatchingRule = {
  site: 'https://one.test', field: 'label:1', peers: ['label:2', 'label:3', 'label:4'],
  scope: 'similar', sourceId: 'basic.email', label: 'Email',
};
const other = { ...shared, site: 'https://two.test', sourceId: 'basic.name' };
const local = { ...shared, sourceId: 'basic.location', peers: ['label:2', 'label:3'] };
const missing = { ...shared, field: 'label:5', sourceId: 'basic.email:lost' };

it('merges only checked groups, keeps separate contexts and excludes filtered-out copies', () => {
  const a = { ...shared, site: 'https://signup.test' };
  const b = { ...other, site: 'https://shop.test' };
  const rules = [shared, a, other, b, { ...a, site: 'https://hidden.test' }];
  const plan = planRepairs('merge', rules, [3, 2, 1, 0], sources, catalog);
  expect(plan).toHaveLength(2);
  plan[0].checked = false;
  const result = repairedMappings(rules, plan);
  expect(result).toHaveLength(4);
  expect(ruleTargets(result[0]).map(t => t.site)).toEqual([a.site, shared.site]);
  expect(result.slice(1)).toEqual(rules.slice(2));
  expect(rules[1]).toEqual(a);
});

it('protects matches outside the selection and narrows cross-site scope before disabling', () => {
  const rules = [shared, other, local];
  const change = (indices: number[]) => repairedMappings(rules, planRepairs('repair', rules, indices, sources, catalog));
  expect(change([1])).toEqual([shared, { ...other, scope: 'site' }, local]);
  expect(change([0])).toEqual([{ ...shared, enabled: false }, other, local]);
  const all = change([2, 1, 0]);
  expect(diagnoseMappings(all, catalog).every(d => !d.conflict.length)).toBe(true);
  expect(all[2]).toEqual(local);
});

it('requires a choice for uncertain replacements, keeps disabled matches disabled and permits partial repair', () => {
  const unknown = { ...missing, site: 'https://shop.test', sourceId: 'custom.lost', label: 'Other' };
  const disabled = { ...missing, enabled: false };
  const rules = [disabled, unknown];
  const changes = planRepairs('repair', rules, [0, 1], sources, catalog);
  expect(changes.find(c => c.index === 1)?.checked).toBe(false);
  expect(repairedMappings(rules, changes)).toEqual([{ ...disabled, sourceId: 'basic.email' }, unknown]);
  expect(repairedMappings(rules, changes.map(c => ({ ...c, checked: false })))).toEqual(rules);
  expect(planRepairs('repair', rules, [1], [], new Map())[0]).toMatchObject({ strategy: 'disable', checked: false });
});

it('avoids narrowing unrelated matches and offers a reversible choice only for selected isolated pairs', () => {
  const rules = [shared, other, missing];
  expect(planRepairs('repair', rules, [0, 1], sources, catalog)[0]).toMatchObject({ swappable: true });
  expect(planRepairs('repair', rules, [1], sources, catalog)[0]).toMatchObject({ swappable: false });
  expect(planRepairs('repair', rules, [2], sources, catalog)[0]).toMatchObject({ strategy: 'replace' });
});
