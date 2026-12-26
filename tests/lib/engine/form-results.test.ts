import { afterEach, expect, it } from 'vitest';
import { FormResults } from '@/lib/engine/form-results';
import { mapFields } from '@/lib/engine/field-mappings';
import { prepareFill } from '@/lib/engine/orchestrator';
import { createEmptyResume } from '@/lib/storage/types';
import { makeT } from '@/lib/i18n/core';
import { applyFillPlan } from '@/lib/engine/fill-plan';

afterEach(() => { document.body.innerHTML = ''; });

async function fixture() {
  document.body.innerHTML = '<form id="a" aria-label="Shipping"><input aria-label="Company">' +
    '<input aria-label="City"><input aria-label="Comments"></form>' +
    '<form id="b"><h2>Billing</h2><input aria-label="Company"><input aria-label="Postal code" value="12345"></form>' +
    '<input form="b" aria-label="Notes"><input type="password" aria-label="Password">';
  const plan = await prepareFill(document, createEmptyResume('a', 'Personal'), null);
  const page = mapFields(plan, [], [], location.origin, null);
  const report = new FormResults();
  const inputs = [...document.querySelectorAll('input')];
  const groups = () => report.groups(makeT('en'), el => el === inputs[0]);
  return { report, inputs, page, groups };
}

it('groups repeated captions by owner, includes external controls and excludes private and prefilled fields', async () => {
  const { report, inputs, page, groups } = await fixture();
  const [company, city, comments, billing, , notes] = inputs;
  const uncertain = { element: city, automatic: false };
  company.value = 'Saved';
  report.automatic(page, [uncertain], [company], new Set([billing]));
  const result = groups();
  expect(result.map(g => g.label)).toEqual([expect.stringContaining('Shipping'), expect.stringContaining('Billing')]);
  expect(result[0].rows.map(row => row.status)).toEqual(['filled', 'uncertain', 'empty']);
  expect(result[1].rows.map(row => row.element)).toEqual([billing, notes]);
  expect(result[1].rows[0].status).toBe('failed');
  expect(report.size).toBe(5);
  report.setStatus(company, 'undone');
  report.setStatus(comments, 'edited');
  report.automatic(page, [], [], new Set());
  expect(groups()[0].rows.map(row => row.status)).toEqual(['undone', 'uncertain', 'edited']);
  document.querySelector('#a')!.append(billing);
  expect(report.owns(billing)).toBe(false);
  expect(groups()[1].rows).toHaveLength(1);
});

it('distinguishes rejected writes from weak successful fills and limits preview results to selected rows', async () => {
  const { report, inputs, page, groups } = await fixture();
  const id = page.plan.findIndex(f => f.scan.element === inputs[0]);
  inputs[0].readOnly = true;
  const result = await applyFillPlan(page.plan, null, [{ id, value: 'Example' }]);
  report.explicit(page, result, [], false);
  expect(groups()[0].rows.map(r => r.status)).toEqual(['failed']);
  report.clear();
  expect(groups()).toEqual([]);
});

it('keeps failed undo rows inspectable during a rescan even when the target disappears', async () => {
  const { report, page, inputs, groups } = await fixture();
  const el = inputs[0];
  report.record(page, new Map([[el, 'filled']]), false);
  expect(report.groups(makeT('en'), () => false, item => item === el)[0].rows[0].status).toBe('unsafe');
  report.setStatus(el, 'unsafe');
  el.remove();
  report.record(page, new Map(), false);
  expect(report.owns(el)).toBe(false);
  expect(groups()[0].rows[0].status).toBe('unsafe');
  report.clear();
  expect(groups()).toEqual([]);
});
