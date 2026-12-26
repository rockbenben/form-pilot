import { afterEach, expect, it } from 'vitest';
import { applyFillPlan, previewRows, validateEdits, type FillEdit } from '@/lib/engine/fill-plan';
import { applyCorrections, labelLegacyMatches, mapFields, rememberCorrections } from '@/lib/engine/field-mappings';
import { prepareFill } from '@/lib/engine/orchestrator';
import { createResume, deleteResume } from '@/lib/storage/resume-store';
import { createEmptyResume } from '@/lib/storage/types';
import { loadMappings, updateMappings } from '@/lib/storage/mapping-store';
import type { MappingSource } from '@/lib/engine/mapping-sources';

const site = 'https://events.test';
const profile = createEmptyResume('a', 'Personal');
profile.basic.name = 'Lin';
const name = { id: 'basic.name', path: 'basic.name', label: 'Name', value: 'Lin', group: 'Info' };
const business = { id: 'custom.business', path: 'custom.Business', label: 'Business', value: 'Studio', group: 'Custom' };
const markup = '<form><label>发票抬头<input id="invoice"></label><label>姓名<input></label><label>电话<input></label></form>';
const correction: FillEdit = { id: 0, value: 'Just once', mapping: { sourceId: business.id, scope: 'site' } };

async function page(origin = site, sources: MappingSource[] = [name, business], id = 'a', preview = true) {
  const base = await prepareFill(document, profile, null);
  return mapFields(base, sources, await loadMappings(id), origin, id, preview);
}
async function confirm(edit: FillEdit = correction) {
  const before = await page();
  const fresh = await page();
  expect(validateEdits(before.plan, previewRows(before.plan), fresh.plan, [edit])).toBe(true);
  const changes = applyCorrections(before, fresh, [edit]);
  const result = await applyFillPlan(fresh.plan, null, [edit]);
  return rememberCorrections(fresh.profileId, changes, result);
}
afterEach(() => { document.body.innerHTML = ''; });

it('keeps a live source reference, never the temporary override, for similar forms in a profile', async () => {
  document.body.innerHTML = markup;
  expect(await confirm()).toBe(1);
  expect(document.querySelector('input')!.value).toBe('Just once');
  const rules = await loadMappings('a');
  expect(rules[0]).toMatchObject({ sourceId: business.id, scope: 'site' });
  expect(rules[0].label).toBe('发票抬头');
  expect(JSON.stringify(rules)).not.toMatch(/Just once|Studio/);

  document.body.innerHTML = `<form><label>电话<input></label>
    <label>＊开票抬头（必填）<input id="new" placeholder="公司全称"></label>
    <label>备注<input></label><label>姓名<input></label></form>`;
  const sources = [name, { ...business, value: 'Updated' }];
  const next = await page(site, sources);
  expect(previewRows(next.plan)[1]).toMatchObject({ binding: business.id, remembered: true, value: 'Updated' });
  expect((await page(site, sources, 'b')).matched.size).toBe(0);
  expect((await page('https://other.test')).matched.size).toBe(0);
  const quick = await page(site, sources, 'a', false);
  await applyFillPlan(quick.plan, null);
  expect(document.querySelector<HTMLInputElement>('#new')!.value).toBe('Updated');
});

it('requires cross-site opt-in and context, and prefers a local override over a shared rule', async () => {
  document.body.innerHTML = markup;
  await confirm({ ...correction, mapping: { sourceId: business.id, scope: 'similar' } });
  const other = 'https://other.test';
  const shared = await page(other);
  expect(previewRows(shared.plan)[0]).toMatchObject({ remembered: true, shared: true, value: 'Studio' });
  const target = shared.targets.get(0)!;
  await updateMappings('a', [{ ...target, sourceId: name.id, scope: 'site' }], []);
  expect((await page(other)).plan[0].value).toBe('Lin');
  expect((await page()).plan[0].value).toBe('Studio');
  document.body.innerHTML = '<label>发票抬头<input></label><label>商品编号<input></label>';
  expect((await page(other)).matched.size).toBe(0);
  document.body.innerHTML = '<label>发票抬头<input></label>';
  expect((await page(other)).matched.size).toBe(0);
});

it('never learns from a preview, one-time choice, plain text edit, or unsuccessful write', async () => {
  document.body.innerHTML = markup;
  await page();
  expect(await loadMappings('a')).toEqual([]);
  expect(await confirm({ ...correction, mapping: { sourceId: business.id, scope: 'once' } })).toBe(0);
  expect(await confirm({ id: 0, value: 'Manual' })).toBe(0);
  document.body.innerHTML = '<label>数量<input type="number" value="2"></label>';
  expect(await confirm()).toBe(0);
  expect(document.querySelector('input')!.value).toBe('2');
  expect(await loadMappings('a')).toEqual([]);
});

it('rejects stale sources, changed profiles and injected or invalid corrections', async () => {
  document.body.innerHTML = markup;
  const original = await page();
  const stale = await page(site, [{ ...business, value: 'changed' }]);
  const other = await page(site, [name, business], 'b');
  const fresh = await page();
  for (const changed of [stale, other]) {
    expect(() => applyCorrections(original, changed, [correction])).toThrow();
  }
  expect(() => applyCorrections(original, fresh, [
    { ...correction, mapping: { sourceId: 'basic.avatar', scope: 'site' } },
  ])).toThrow();
  expect(await loadMappings('a')).toEqual([]);
});

it('never substitutes a different answer for a lost source, and can forget an obsolete rule', async () => {
  document.body.innerHTML = '<label>姓名<input></label>';
  await confirm();
  document.body.innerHTML = '<label>姓名<input></label>';
  const missing = await page(site, [name]);
  expect(previewRows(missing.plan)[0]).toMatchObject({ binding: business.id, remembered: true, value: '', selected: false });
  await applyFillPlan(missing.plan, null);
  expect(document.querySelector('input')!.value).toBe('');
  await updateMappings('a', [], [missing.matched.get(0)!]);
  expect(previewRows((await page()).plan)[0]).toMatchObject({ binding: name.id, remembered: false, value: 'Lin' });
});

it('does not reuse ambiguous, sensitive or unrelated matches', async () => {
  document.body.innerHTML = markup;
  await confirm();
  for (const html of [
    '<label>发票抬头<input></label><label>发票抬头<input></label>',
    '<form><label>发票抬头<input></label></form>'.repeat(2),
    '<label>验证码<input></label><input type="password"><input autocomplete="one-time-code">',
  ]) {
    document.body.innerHTML = html;
    const current = await page();
    expect(current.targets.size).toBe(0);
    expect(current.matched.size).toBe(0);
  }
  document.body.innerHTML = markup.replace('发票抬头', '收货人');
  expect((await page()).matched.size).toBe(0);
});

it('resolves native choices against current option labels, not previously selected codes or order', async () => {
  document.body.innerHTML = '<label>部门<select><option value="">选择</option><option value="1">Studio</option></select></label>';
  expect(previewRows((await page()).plan)[0].matchValues).toEqual({ [business.id]: '0' });
  expect(await confirm({ ...correction, value: '0' })).toBe(1);
  document.body.innerHTML = '<label>部门<select><option value="">选择</option><option value="1">No</option><option value="2">Studio</option></select></label>';
  const restored = await page();
  expect(previewRows(restored.plan)[0].value).toBe('1');
  await applyFillPlan(restored.plan, null);
  expect(document.querySelector('select')!.value).toBe('2');
});

it('drops rules on profile deletion and ignores malformed storage', async () => {
  const { meta } = await createResume('Example');
  document.body.innerHTML = markup;
  await confirm();
  const saved = await loadMappings('a');
  await updateMappings(meta.id, saved, []);
  expect(await loadMappings(meta.id)).toEqual(saved);
  await deleteResume(meta.id);
  expect(await loadMappings(meta.id)).toEqual([]);
  expect(await loadMappings('a')).toEqual(saved);
  await chrome.storage.local.set({ 'formpilot:fieldMappings:a': [{ field: 123 }, null] });
  expect(await loadMappings('a')).toEqual([]);
});

it('adds a display name to old rules only after successful reuse on the original form', async () => {
  document.body.innerHTML = markup;
  const target = (await page()).targets.get(0)!;
  await updateMappings('a', [{ ...target, sourceId: business.id, scope: 'similar' }], []);
  for (const origin of ['https://other.test', site]) {
    document.body.innerHTML = markup;
    const mapped = await page(origin, [business], 'a', false);
    expect((await loadMappings('a'))[0].label).toBeUndefined();
    await labelLegacyMatches(mapped, await applyFillPlan(mapped.plan, null), []);
  }
  expect((await loadMappings('a'))[0].label).toBe('发票抬头');
});

it('does not turn placeholder examples into stored captions', async () => {
  document.body.innerHTML = '<input placeholder="example@work.test">';
  await confirm();
  const [rule] = await loadMappings('a');
  expect(rule.label).toBeUndefined();
  expect(JSON.stringify(rule)).not.toContain('example@work.test');
});

it.each([true, false])('skips disabled overrides and tied contenders (preview = %s)', async preview => {
  document.body.innerHTML = markup;
  const base = await prepareFill(document, profile, null);
  const target = (await page()).targets.get(0)!;
  const local = { ...target, sourceId: name.id, scope: 'site' as const, enabled: false };
  const shared = { ...target, site: 'https://alpha.test', sourceId: business.id, scope: 'similar' as const };
  const rival = { ...shared, site: 'https://beta.test', sourceId: name.id };
  const resolve = (rules: Parameters<typeof mapFields>[2]) => mapFields(base, [name, business], rules, site, 'a', preview);
  expect(resolve([shared, rival]).matched.size).toBe(0);
  const mapped = resolve([local, shared, { ...rival, enabled: false }]);
  expect(mapped.matched.get(0)).toBe(shared);
  expect(mapped.plan[0].value).toBe('Studio');
  const fallback = resolve([local, { ...shared, enabled: false }]);
  expect(fallback.matched.size).toBe(0);
  expect(fallback.plan[0].value).toBe(base[0].value);
  if (preview) expect(previewRows(fallback.plan)[0].remembered).toBe(false);
  await applyFillPlan(mapped.plan, null);
  expect(document.querySelector('input')!.value).toBe('Studio');
});

it.each([true, false])('retains exact site priority and independent scopes after a merge (preview = %s)', async preview => {
  document.body.innerHTML = markup;
  const base = await prepareFill(document, profile, null);
  const target = (await page()).targets.get(0)!;
  const local = { ...target, scope: 'site' as const, label: 'Invoice' };
  const shared = { ...target, site: 'https://second.test', sourceId: business.id, scope: 'similar' as const };
  const rival = { ...shared, site: 'https://third.test', sourceId: name.id };
  const merged = { ...shared, alternates: [local] };
  const resolve = (rules: Parameters<typeof mapFields>[2], origin = site) =>
    mapFields(base, [name, business], rules, origin, 'a', preview);
  const mapped = resolve([merged, rival]);
  expect(mapped.matched.get(0)).toEqual({ ...local, sourceId: business.id });
  expect(mapped.matched.get(0)).toBe(mapped.variants[1]);
  expect(mapped.variants[0]).not.toHaveProperty('alternates');
  expect(mapped.plan[0].value).toBe('Studio');
  if (preview) expect(mapped.plan[0].match?.shared).toBe(false);
  expect(resolve([merged, rival], 'https://fourth.test').matched.size).toBe(0);
  expect(resolve([merged], 'https://fourth.test').matched.get(0)?.site).toBe(shared.site);
  expect(resolve([{ ...merged, enabled: false }, rival]).matched.get(0)).toBe(rival);
  const fallback = resolve(mapped.variants.filter(r => r !== mapped.matched.get(0)));
  expect(fallback.matched.size).toBe(0);
});

it('corrects only the matching context while preserving the rest of a merged rule', async () => {
  document.body.innerHTML = markup;
  const target = (await page()).targets.get(0)!;
  const alternate = { ...target, scope: 'site' as const };
  const primary = { ...target, site: 'https://second.test', sourceId: business.id, scope: 'similar' as const };
  await updateMappings('a', [{ ...primary, alternates: [alternate] }], []);
  const before = await page();
  const fresh = await page();
  const edit: FillEdit = { id: 0, value: 'Lin', mapping: { sourceId: name.id, scope: 'site' } };
  const changes = applyCorrections(before, fresh, [edit]);
  expect(changes[0].previous).toEqual({ ...alternate, sourceId: business.id });
  await rememberCorrections('a', changes, await applyFillPlan(fresh.plan, null, [edit]));
  expect((await page()).matched.get(0)?.sourceId).toBe(name.id);
  expect((await page(primary.site)).matched.get(0)?.sourceId).toBe(business.id);
});

it('reuses distinct corrections by purpose after equal-label siblings are reordered', async () => {
  const first = '<label>邮箱<input name="business_email" type="email"></label>';
  const second = '<label>邮箱<input name="backup_email" type="email"></label>';
  document.body.innerHTML = '<form>' + first + second + '</form>';
  const before = await page();
  expect(previewRows(before.plan).map(r => r.label)).toEqual(['邮箱 · business_email', '邮箱 · backup_email']);
  const fresh = await page();
  const edits: FillEdit[] = [
    { ...correction, value: 'work@example.org' },
    { id: 1, value: 'backup@example.org', mapping: { sourceId: name.id, scope: 'site' } },
  ];
  expect(validateEdits(before.plan, previewRows(before.plan), fresh.plan, edits)).toBe(true);
  const changes = applyCorrections(before, fresh, edits);
  expect(await rememberCorrections('a', changes, await applyFillPlan(fresh.plan, null, edits))).toBe(2);
  const saved = await loadMappings('a');
  expect(saved.map(rule => rule.label)).toEqual(['邮箱 · business_email', '邮箱 · backup_email']);
  expect(JSON.stringify(saved)).not.toContain('example.org');
  document.body.innerHTML = '<form>' + second + first + '</form>';
  const sources = [{ ...name, value: 'new@example.org' }, { ...business, value: 'office@example.org' }];
  const direct = await page(site, sources, 'a', false);
  await applyFillPlan(direct.plan, null);
  expect([...document.querySelectorAll('input')].map(el => el.value)).toEqual(['new@example.org', 'office@example.org']);
  expect((await page('https://other.test')).matched.size).toBe(0);
  document.body.innerHTML = first;
  expect((await page()).matched.size).toBe(0);
});

it.each([
  ['id="workPhone"', 'id="homePhone"'],
  ['autocomplete="work tel"', 'autocomplete="home tel"'],
  ['autocomplete="section-office email"', 'autocomplete="section-private email"'],
])('uses explicit stable purposes (%s, %s) and refuses stale role changes', async (a, b) => {
  document.body.innerHTML = '<label>联系<input ' + a + '></label><label>联系<input ' + b + '></label>';
  const before = await page();
  expect(before.targets.size).toBe(2);
  document.body.innerHTML = '<label>联系<input ' + b + '></label><label>联系<input ' + a + '></label>';
  const next = await page();
  expect(before.targets.get(0)).toEqual(next.targets.get(1));
  expect(() => applyCorrections(before, next, [correction])).toThrow();
});

it.each([
  ['id="field-1"', 'id="field-2"'],
  ['name="work_email"', 'name="workEmail"'],
  ['name="business_email"', 'id="generated-id"'],
  ['name="business_email"', 'name="backup_email" autocomplete="one-time-code"'],
])('avoids learning ambiguous duplicate identities (%s, %s)', async (a, b) => {
  document.body.innerHTML = '<label>联系<input ' + a + '></label><label>联系<input ' + b + '></label>';
  const mapped = await page();
  expect(mapped.targets.size).toBeLessThan(2);
  expect(mapped.matched.size).toBe(0);
});
