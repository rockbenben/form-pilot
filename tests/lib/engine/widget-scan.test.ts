// @vitest-environment-options {"url": "https://destination.test/"}
import { applyFillPlan } from '@/lib/engine/fill-plan';
import { fieldValue } from '@/lib/engine/field-value';
import { mapFields } from '@/lib/engine/field-mappings';
import { applyAutomatic } from '@/lib/engine/manual-forms';
import { afterEach, expect, it } from 'vitest';
import { prepareFill } from '@/lib/engine/orchestrator';
import { createEmptyResume } from '@/lib/storage/types';
import { computeSignatureFor } from '@/lib/capture/signature';

afterEach(() => { document.body.innerHTML = ''; });

it('indexes a single trigger per selector, including standalone and nested controls', async () => {
  document.body.innerHTML = `
    <button role="combobox" aria-label="Seat"></button>
    <div role="combobox" aria-label="Route"><input readonly></div>
    <div class="ant-select"><input role="combobox" aria-label="Cabin" aria-controls="menu"></div>
    <div class="ivu-select"><div class="ivu-select-selection" aria-label="Meal"></div></div>
    <div class="el-cascader"><input aria-label="District" readonly></div>
    <div class="el-date-editor"><input aria-label="Arrival" readonly></div>`;
  const trigger = document.querySelector('button')!;
  const plan = await prepareFill(document, createEmptyResume('a', 'A'), null, [
    { signature: computeSignatureFor(trigger), index: 0, kind: 'select', value: 'Window', updatedAt: 1 },
  ]);
  expect(plan.map(({ scan }) => [scan.label, scan.inputType])).toEqual([
    ['Seat', 'custom-select'], ['Route', 'custom-select'], ['Cabin', 'custom-select'],
    ['Meal', 'custom-select'], ['District', 'custom-select'], ['Arrival', 'date'],
  ]);
  expect(plan[0].value).toBe('Window');
  expect(trigger.textContent).toBe('');
});

it('keeps one row per radio question and independent captions for checkbox options', async () => {
  document.body.innerHTML = `
    <span id="q">Travel</span><div role="radiogroup" aria-labelledby="q">
      <button role="radio" aria-checked="false" aria-label="Rail"></button>
      <button role="radio" aria-checked="false">Bus</button>
    </div>
    <fieldset><legend>Time</legend><label><input name="time" type="radio">AM</label>
      <label><input name="time" type="radio">PM</label></fieldset>
    <fieldset><legend>Extras</legend><label><input type="checkbox">Meal</label>
      <label><input type="checkbox">Drink</label></fieldset>
    <button role="checkbox" aria-checked="false">Lounge</button>`;
  const plan = await prepareFill(document, createEmptyResume('a', 'A'), null);
  expect(plan.map(({ scan }) => [scan.label, scan.inputType])).toEqual([
    ['Travel', 'radio'], ['Time', 'radio'], ['Meal', 'checkbox'], ['Drink', 'checkbox'], ['Lounge', 'checkbox'],
  ]);
  expect(plan[0].choices).toBeUndefined();
  expect(plan[1].choices).toHaveLength(2);
});

it('reuses an approved native select answer on an equivalent custom menu and preserves it on re-fill', async () => {
  const plan = () => prepareFill(document, createEmptyResume('a', 'A'), null);
  document.body.innerHTML = '<select aria-label="Meal"><option>Soup</option></select>' +
    '<input aria-label="Company"><input aria-label="City">';
  const origin = mapFields(await plan(), [], [], 'https://origin.test', null);
  const id = 'form.manual:meal';
  const source = { id, group: 'form', label: 'Meal', value: 'Soup' };
  const rule = { ...origin.targets.get(0)!, scope: 'similar' as const, sourceId: id };
  document.body.innerHTML = '<button role=combobox aria-label="Meal" aria-controls=m>Select</button>' +
    '<div role=listbox id=m hidden><div role=option>Soup</div></div>' +
    '<input aria-label="Company"><input aria-label="City">';
  const menu = document.getElementById('m')!;
  const trigger = document.querySelector('button')!;
  trigger.onclick = () => { menu.hidden = false; };
  menu.onclick = () => { trigger.textContent = 'Soup'; menu.hidden = true; };
  const page = mapFields(await plan(), [source], [rule], location.origin, null);
  expect(page.targets.get(0)?.field).toBe(rule.field);
  expect(await applyAutomatic(page, new Set(), new WeakSet())).toBe(0);
  expect(await applyAutomatic(page, new Set([id]), new WeakSet())).toBe(1);
  expect(trigger.textContent).toBe('Soup');
  trigger.textContent = 'Existing';
  expect((await applyFillPlan(page.plan, null, [{ id: 0, value: 'Soup' }])).filled).toBe(0);
  expect(trigger.textContent).toBe('Existing');
  trigger.textContent = 'Select';
  expect((await applyFillPlan(page.plan, null, undefined, el => !fieldValue(el))).filled).toBe(1);
});
