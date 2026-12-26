// @vitest-environment-options {"url":"https://apply.test/step-1"}
import { afterEach, expect, it } from 'vitest';
import { checkFields, snapshot } from '@/lib/engine/flow-check';
import { planFixes, recommendFixes, resolveOptions } from '@/lib/engine/flow-fixes';
import { mapFields } from '@/lib/engine/field-mappings';
import { FormResults } from '@/lib/engine/form-results';
import { prepareFill } from '@/lib/engine/orchestrator';
import { retrySelected } from '@/lib/engine/retry-fields';
import { createEmptyResume } from '@/lib/storage/types';

afterEach(() => document.body.replaceChildren());

async function fixture(markup = '<input aria-label="Email" required type="email" value="bad">', edited = false) {
  document.body.innerHTML = '<form>' + markup + '</form>';
  const resume = createEmptyResume('p', 'P');
  const plan = await prepareFill(document, resume, null);
  const source = { id: 'basic.email', label: 'Email', group: 'contact', value: 'abc@example.org' };
  plan[0].value = source.value;
  const page = mapFields(plan, [source], [], location.origin, 'p');
  const { fields, targets } = checkFields(page, new FormResults(), undefined, () => edited);
  const live = recommendFixes(page, fields, targets, { grants: new Set(), suggestions: [] });
  const step = { title: 'Details', current: true, order: 1, fields };
  const key = fields[0].key;
  const input = document.querySelector('input')!;
  const row = live.get(key)!;
  const write = (value: string) => retrySelected([{ row, value }], [row], new WeakSet());
  return { step, page, source, fields, live, key, input, write };
}

it('resolves saved recommendations for other steps without storing raw profile or original values', async () => {
  const { fields, page, source } = await fixture();
  expect(fields[0].fix?.options).toContain(source.value);
  const saved = snapshot(fields);
  expect(JSON.stringify(saved)).not.toMatch(/abc@example|bad"/);
  expect(resolveOptions(saved.fields[0], page, new Set()).fix?.options).toEqual([source.value]);
  source.value = 'changed@example.org';
  expect(resolveOptions(saved.fields[0], page, new Set()).fix?.options).toEqual([]);
});

it('validates a batch without changing a field and writes only an unchanged invalid value', async () => {
  const { step, live, key, input, write } = await fixture();
  const edit = { order: 1, key, value: 'new@example.org' };
  expect(() => planFixes([{ ...edit, value: 'bad' }], [step], [step], live)).toThrow();
  expect(() => planFixes([edit, edit], [step], [step], live)).toThrow();
  expect(planFixes([edit], [step], [step], live)[0].fix).toMatchObject({ value: edit.value, candidate: false });
  expect(input.value).toBe('bad');
  expect((await write(edit.value)).filled).toHaveLength(1);
  expect(input.value).toBe(edit.value);
});

it('skips later changes even if they are still invalid', async () => {
  const { input, write } = await fixture();
  input.value = 'different-invalid';
  expect((await write('ok@example.org')).skipped.has(input)).toBe(true);
  expect(input.value).toBe('different-invalid');
});

it('shows recommendations for edited fields but refuses to queue a replacement', async () => {
  const { step, fields, key, live, source } = await fixture(undefined, true);
  expect(fields[0].fix).toMatchObject({ locked: true, options: [source.value] });
  expect(() => planFixes([{ order: 1, key, value: source.value }], [step], [step], live)).toThrow();
});

it('requires fresh approval if the field or candidate changes and supports explicit cancellation', async () => {
  const { step, key, live, source } = await fixture('<input aria-label="Email" required type="email">');
  const edit = { order: 1, key, value: source.value };
  const next = JSON.parse(JSON.stringify(step));
  next.fields[0].fix.options = [];
  expect(() => planFixes([edit], [step], [next], live)).toThrow();
  next.fields[0].fix.stamp = 'changed';
  expect(() => planFixes([{ ...edit, value: 'other@example.org' }], [step], [next], live)).toThrow();
  next.fields[0].fix.pending = edit.value;
  expect(planFixes([{ ...edit, value: null }], [next], [next], live)).toEqual([{ order: 1, key, fix: null }]);
});

it('never writes after a trusted edit clears the same field again during a batch', async () => {
  const { input, live, key } = await fixture('<input aria-label="Email" required type="email">');
  const row = live.get(key)!;
  const result = await retrySelected([{ row, value: 'new@example.org' }], [row], new WeakSet(), () => true, () => false);
  expect(result.skipped.has(input)).toBe(true);
  expect(input.value).toBe('');
});

it('offers other values from the same profile path without adding unrelated fields', async () => {
  const { page, fields, key, input, source } = await fixture();
  const profileHit = { resumePath: 'basic.email', candidateId: 'first' };
  Object.assign(source, { profileHit });
  const other = { ...source, id: 'basic.email:second', value: 'other@example.org',
    profileHit: { ...profileHit, candidateId: 'second' } };
  page.sources.push(other);
  page.catalog.set(other.id, other);
  page.plan[0].match = { binding: source.id };
  recommendFixes(page, fields, new Map([[key, input]]), { suggestions: [], grants: new Set() });
  expect(fields[0].fix?.options).toEqual([source.value, other.value]);
});

it('does not display a previously suggested manual answer once sharing is revoked', async () => {
  const { fields, page, source } = await fixture();
  const saved = snapshot(fields).fields[0];
  const id = 'form.manual:choice:id';
  saved.fix!.sources[0].id = id;
  page.catalog.set(id, { ...source, id });
  expect(resolveOptions(saved, page, new Set([id])).fix?.options).toEqual([source.value]);
  expect(resolveOptions(saved, page, new Set()).fix?.options).toEqual([]);
});
