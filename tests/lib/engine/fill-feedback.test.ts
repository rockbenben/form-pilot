import { afterEach, expect, it } from 'vitest';
import { FillFeedback } from '@/lib/engine/fill-feedback';
import { mapFields } from '@/lib/engine/field-mappings';
import { prepareFill } from '@/lib/engine/orchestrator';
import { createEmptyResume } from '@/lib/storage/types';

afterEach(() => { document.body.innerHTML = ''; });

async function fixture() {
  document.body.innerHTML = '<form><input aria-label="Company" value="Studio">' +
    '<select aria-label="Meal"><option value="">Select</option><option selected value="v">Vegetarian</option></select></form>';
  const plan = await prepareFill(document, createEmptyResume('a', 'Personal'), null);
  const page = mapFields(plan, [], [], location.origin, 'a');
  const feedback = new FillFeedback();
  const input = document.querySelector('input')!;
  const select = document.querySelector('select')!;
  return { feedback, page, input, select };
}

it('tracks clears only after an extension write, and forgets reverted edits and stale values', async () => {
  const { feedback, page, input, select } = await fixture();
  feedback.record('a', input, page.targets.get(0)!, { reason: 'similar', level: 'high' });
  input.value = 'Mine';
  feedback.edit(input);
  expect(feedback.review(page, '?')).toMatchObject([{ previous: 'Studio', value: 'Mine', evidence: { reason: 'similar' } }]);
  input.value = 'Studio';
  feedback.edit(input);
  expect(feedback.edits.size).toBe(0);
  input.value = select.value = '';
  feedback.edit(input);
  feedback.edit(select);
  expect(feedback.review(page, '?')).toMatchObject([{ previous: 'Studio', cleared: true }]);
  input.value = 'Page default';
  expect(feedback.review(page, '?')).toEqual([]);
  expect(feedback.edits.size).toBe(0);
});

it('uses option labels, verifies form and profile identity, and resets after navigation', async () => {
  const { feedback, page, select } = await fixture();
  const target = page.targets.get(1)!;
  feedback.record('a', select, target);
  select.value = '';
  feedback.edit(select);
  expect(feedback.review({ ...page, profileId: 'b' }, '?')).toEqual([]);
  expect(feedback.review({ ...page, targets: new Map([[1, { ...target, peers: [] }]]) }, '?')).toEqual([]);
  expect(feedback.review(page, '?')).toMatchObject([{ previous: 'Vegetarian', cleared: true }]);
  feedback.reset(true);
  feedback.edit(select);
  expect(feedback.edits.size).toBe(0);
});
