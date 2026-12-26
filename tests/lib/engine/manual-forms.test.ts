import { afterEach, expect, it } from 'vitest';
import { applyAutomatic, manualRows, manualValue } from '@/lib/engine/manual-forms';
import { mapFields } from '@/lib/engine/field-mappings';
import { prepareFill } from '@/lib/engine/orchestrator';
import { createEmptyResume } from '@/lib/storage/types';

afterEach(() => { document.body.innerHTML = ''; });

const plan = () => prepareFill(document, createEmptyResume('a', 'Personal'), null);

async function review() {
  const edits = new Map<Element, string>();
  for (const el of document.querySelectorAll('input,textarea,select')) {
    const value = manualValue(el);
    if (value) edits.set(el, value);
  }
  const page = mapFields(await plan(), [], [], location.origin, 'a');
  return { page, edits };
}

async function remember() {
  const { page, edits } = await review();
  const rows = manualRows(page, edits, 'Field');
  const sources = rows.map(({ label, value, displayValue }, i) =>
    ({ id: 'form.manual:' + i, label, group: 'form', value: displayValue ?? value }));
  const rules = rows.map(({ target }, i) => ({ ...target, scope: 'site' as const, sourceId: sources[i].id }));
  const grants = new Set(sources.map(s => s.id));
  const revisit = async () => mapFields(await plan(), sources, rules, location.origin, 'a', false);
  return { grants, revisit, rules };
}

it('reviews only still-current edits, excluding ambiguous, sensitive and consent controls', async () => {
  document.body.innerHTML = '<input placeholder="项目" value="Alpha"><input aria-label="备注" value="Beta">' +
    '<input aria-label="公司" value="A"><input aria-label="公司" value="B">' +
    '<input autocomplete="one-time-code" value="123"><input name="password" value="secret">' +
    '<input type="checkbox" checked name="agree"><input readonly name="ro" value="fixed">' +
    '<input hidden name="hide" value="hidden"><textarea aria-label="单位">Office</textarea>';
  const { page, edits } = await review();
  document.querySelector('textarea')!.value = 'stale';
  edits.delete(document.querySelector('[aria-label="备注"]')!);
  expect(manualRows(page, edits, 'Field')).toMatchObject([{ value: 'Alpha', label: 'Field', reviewLabel: '项目' }]);
});

it('matches reordered forms and new option codes only with consent, without taking focus or retrying', async () => {
  document.body.innerHTML = '<input aria-label="姓名" value="Lin"><select aria-label="城市"><option value="1">上海</option></select>';
  const { grants, revisit, rules } = await remember();
  document.body.innerHTML = '<select aria-label="城市"><option value="">请选择</option><option value="2">上海</option></select>' +
    '<input aria-label="姓名"><textarea aria-label="备注"></textarea>';
  const blocked = new WeakSet<Element>();
  expect(await applyAutomatic(await revisit(), new Set(), blocked)).toBe(0);
  rules[0].site = 'https://elsewhere.test';
  expect((await revisit()).matched.size).toBe(1);
  rules[0].site = location.origin;
  expect(await applyAutomatic(await revisit(), grants, blocked)).toBe(2);
  expect(document.activeElement).toBe(document.body);
  expect(document.querySelector('select')!.value).toBe('2');
  const input = document.querySelector('input')!;
  expect(input.value).toBe('Lin');
  input.value = '';
  expect(await applyAutomatic(await revisit(), grants, blocked)).toBe(0);
  expect(input.value).toBe('');
});

it('preserves values at scan and write, focused and cleared fields, and a dependent field set during fill', async () => {
  document.body.innerHTML = ['姓名', '城市', '备注', '单位', '职位', '学校'].map(label =>
    '<input aria-label="' + label + '" value="Saved">').join('');
  const { grants, revisit } = await remember();
  const inputs = Array.from(document.querySelectorAll('input'));
  inputs.forEach(el => { el.value = ''; });
  inputs[2].value = 'before';
  const page = await revisit();
  inputs[2].value = '';
  inputs[3].value = 'after';
  inputs[4].focus();
  inputs[0].onchange = () => { inputs[1].value = 'derived'; };
  expect(await applyAutomatic(page, grants, new WeakSet([inputs[5]]))).toBe(1);
  expect(inputs.map(el => el.value)).toEqual(['Saved', 'derived', '', 'after', '', '']);
});
