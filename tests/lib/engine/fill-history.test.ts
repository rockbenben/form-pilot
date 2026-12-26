// @vitest-environment-options {"url": "https://destination.test/"}
import { afterEach, expect, it, vi } from 'vitest';
import { mapFields } from '@/lib/engine/field-mappings';
import { FillHistory } from '@/lib/engine/fill-history';
import { FillUndo } from '@/lib/engine/fill-undo';
import { prepareFill } from '@/lib/engine/orchestrator';
import { createEmptyResume } from '@/lib/storage/types';

vi.mock('@/lib/storage/fill-session', () => ({
  loadFillSteps: vi.fn(async () => ({ steps: [] })),
  saveFillSession: vi.fn(async () => {}),
}));

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

const markup = '<form id="contact"><input aria-label="城市" name="city"></form>';
async function page(html: string, profile = 'a') {
  document.body.innerHTML = html;
  const plan = await prepareFill(document, createEmptyResume(profile, 'Personal'), null);
  return mapFields(plan, [], [], location.origin, profile);
}

async function fixture() {
  const undo = new FillUndo();
  const blocked = new WeakSet<Element>();
  const history = new FillHistory(undo, blocked);
  const original = await page(markup);
  const input = document.querySelector('input')!;
  const finish = undo.snapshot([input]);
  input.value = 'London';
  finish([input]);
  history.record(original, [input], false);
  expect(history.pending).toHaveLength(0);
  return { input, history, blocked, undo };
}

it('rematches by form after replacement and removes only successful restores', async () => {
  const { history, undo } = await fixture();
  const next = await page(markup.replace('contact', 'other') + markup);
  const inputs = document.querySelectorAll('input');
  inputs.forEach(el => { el.value = 'London'; });
  const [row] = history.scan(next);
  expect(row.confident).toBe(true);
  expect(row.options).toHaveLength(1);
  expect(row.options[0].field.element).toBe(inputs[1]);
  const restored = await undo.retry([row.options[0].detail!]);
  history.restored(restored, new Map([[inputs[1], row]]));
  expect(inputs[0].value).toBe('London');
  expect(inputs[1].value).toBe('');
  expect(history.pending).toHaveLength(0);
});

it('requires confirmation for ambiguous matches and blocks automatic writes', async () => {
  const { history, blocked } = await fixture();
  const next = await page(markup.replace('contact', 'one') + markup.replace('contact', 'two'));
  const [row] = history.scan(next);
  expect(row.confident).toBe(false);
  expect(row.options).toHaveLength(2);
  expect(row.options.every(o => blocked.has(o.field.element))).toBe(true);
});

it('protects edits across replacement even if the value returns to the filled value', async () => {
  const { history, input, blocked } = await fixture();
  history.edited(input);
  const next = await page(markup);
  const el = document.querySelector('input')!;
  el.value = 'London';
  const [row] = history.scan(next);
  expect(row.options[0]).toMatchObject({ edited: true, current: 'London', detail: undefined });
  expect(blocked.has(el)).toBe(true);
  el.value = '';
  expect(history.scan(next)[0].options[0].current).toBe('');
});

it('ignores other profiles, protected controls and expired records', async () => {
  const { history } = await fixture();
  expect(history.scan(await page(markup, 'b'))).toEqual([]);
  expect(history.scan(await page(markup.replace('<input', '<input type="password"')))[0].options).toEqual([]);
  vi.useFakeTimers();
  vi.setSystemTime(Date.now() + 31 * 60_000);
  expect(history.pending).toHaveLength(0);
});

it('keeps identical controls on different steps separate and protects the edited step on return', async () => {
  const { loadFillSteps, saveFillSession } = await import('@/lib/storage/fill-session');
  const step = (name: string) => markup.replace('<form', '<form data-step="' + name + '"');
  const undo = new FillUndo();
  const history = new FillHistory(undo, new WeakSet());
  const first = await page(step('one'));
  await history.load('a');
  const input = document.querySelector('input')!;
  const finish = undo.snapshot([input]);
  input.value = 'London';
  finish([input]);
  history.record(first, [input], false);
  history.edited(input);
  const rows = vi.mocked(saveFillSession).mock.calls.at(-1)![1];
  const second = await page(step('two'));
  expect(history.changedStep).toBe(true);
  expect(history.review(second)).toEqual([]);
  vi.mocked(loadFillSteps).mockResolvedValueOnce({ steps: [
    { current: false, order: 1, title: 'One', rows },
    { current: true, order: 2, title: 'Two', rows: [] },
  ] });
  await history.load('a');
  expect(history.review(second)[0]).toMatchObject({ step: { current: false }, options: [] });
  const back = await page(step('one'));
  vi.mocked(loadFillSteps).mockResolvedValueOnce({ steps: [{ current: true, order: 1, title: 'One', rows }] });
  await history.load('a');
  expect(history.review(back)[0].options[0]).toMatchObject({ edited: true, detail: undefined });
});

it('does not refill a selectively undone field on a later visit to the same step', async () => {
  const { loadFillSteps, saveFillSession } = await import('@/lib/storage/fill-session');
  const html = '<span aria-current="step">Travel</span>' + markup;
  const first = await page(html);
  const undo = new FillUndo();
  const history = new FillHistory(undo, new WeakSet());
  await history.load('a');
  const input = document.querySelector('input')!;
  const finish = undo.snapshot([input]);
  input.value = 'London';
  finish([input]);
  history.record(first, [input], false);
  history.restored(await undo.undo());
  const skipped = vi.mocked(saveFillSession).mock.calls.at(-1)![2]?.skipped;
  expect(skipped).toHaveLength(1);
  vi.mocked(loadFillSteps).mockResolvedValueOnce({ steps: [
    { title: 'Travel', current: true, order: 1, rows: [], skipped },
  ] });
  const blocked = new WeakSet<Element>();
  const back = new FillHistory(new FillUndo(), blocked);
  const next = await page(html);
  await back.load('a');
  expect(back.needsScan).toBe(true);
  expect(back.scan(next)).toEqual([]);
  expect(blocked.has(document.querySelector('input')!)).toBe(true);
});
