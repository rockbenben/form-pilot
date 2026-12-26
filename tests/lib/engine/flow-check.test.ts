// @vitest-environment-options {"url":"https://apply.test/step-1"}
import { afterEach, expect, it } from 'vitest';
import { checkFields, progress, snapshot } from '@/lib/engine/flow-check';
import { FormResults } from '@/lib/engine/form-results';
import { prepareFill } from '@/lib/engine/orchestrator';
import { mapFields } from '@/lib/engine/field-mappings';
import { createEmptyResume } from '@/lib/storage/types';

async function fixture(html: string) {
  document.body.innerHTML = '<form>' + html + '</form>';
  const plan = await prepareFill(document, createEmptyResume('p', 'P'), null);
  return mapFields(plan, [], [], location.origin, 'p');
}

afterEach(() => document.body.replaceChildren());

it('checks live native and ARIA requirements, skips protected controls and never saves entered values', async () => {
  const page = await fixture(`
    <input required aria-label="City">
    <input type="email" aria-label="Email" value="invalid-email">
    <textarea aria-required="true" aria-label="Details">private note</textarea>
    <input type="password" required aria-label="Password">
    <input required autocomplete="one-time-code" aria-label="Code">
    <input disabled required aria-label="Disabled">
    <input hidden required aria-label="Hidden">
    <input aria-label="Optional">
  `);
  const { fields } = checkFields(page, new FormResults(), undefined, el => el.matches('textarea'));
  expect(fields).toHaveLength(4);
  expect(fields.filter(f => f.missing).map(f => f.label)).toEqual(['City']);
  expect(fields.filter(f => f.invalid).map(f => f.label)).toEqual(['Email']);
  expect(fields.find(f => f.edited)?.value).toBe('private note');
  expect(JSON.stringify(snapshot(fields))).not.toMatch(/private note|invalid-email/);
  expect(progress([{ current: true, title: 'Info', order: 1, fields }])).toEqual({ filled: 2, total: 4, issues: 2 });
});

it('counts a radio group once even if the second option is required or selected', async () => {
  const page = await fixture(`
    <label><input type="radio" name="delivery" value="a">Pickup</label>
    <label><input type="radio" name="delivery" value="b" required>Mail</label>
    <label><input type="checkbox" required>Parking</label>
  `);
  const read = () => checkFields(page, new FormResults(), undefined, () => false).fields;
  expect(read().filter(f => f.missing)).toHaveLength(2);
  document.querySelectorAll('input')[1].checked = true;
  expect(read().map(f => f.filled)).toEqual([true, false]);
  expect(read().filter(f => f.missing)).toHaveLength(1);
});

it('retains failed status on return, deduplicates issues and resolves after manual repair', async () => {
  const page = await fixture('<input aria-label="City" required>');
  const report = new FormResults();
  const input = document.querySelector('input')!;
  report.record(page, new Map([[input, 'failed']]), false);
  const { fields } = checkFields(page, report, undefined, () => false);
  expect(fields[0]).toMatchObject({ failed: true, missing: true });
  expect(progress([{ current: true, title: '', order: 1, fields }])?.issues).toBe(1);
  const prior = snapshot(fields);
  report.clear();
  expect(checkFields(page, report, prior, () => false).fields[0].failed).toBe(true);
  input.value = 'London';
  expect(checkFields(page, report, prior, () => true).fields[0]).toMatchObject({
    failed: false, missing: false, edited: true, filled: true,
  });
});

it('does not guess a location for identical fields', async () => {
  const page = await fixture('<input aria-label="City"><input aria-label="City">');
  const { fields, targets } = checkFields(page, new FormResults(), undefined, () => false);
  expect(fields).toHaveLength(2);
  expect(targets.get(fields[0].key)).toBeNull();
});

it('refreshes a required custom control after a failed attempt and a manual correction', async () => {
  const page = await fixture('<button type="button" role="checkbox" aria-label="Parking" aria-required="true" aria-checked="false">Parking</button>');
  const button = document.querySelector('button')!;
  const report = new FormResults();
  report.record(page, new Map([[button, 'failed']]), false);
  const before = checkFields(page, report, undefined, () => false);
  expect(before.fields[0]).toMatchObject({ missing: true, failed: true });
  button.setAttribute('aria-checked', 'true');
  const after = checkFields(page, report, snapshot(before.fields), () => true);
  expect(after.fields[0]).toMatchObject({ missing: false, failed: false, edited: true, filled: true });
});
