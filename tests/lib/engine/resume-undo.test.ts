import { afterEach, expect, it } from 'vitest';
import { FillUndo, type SavedUndo } from '@/lib/engine/fill-undo';

afterEach(() => { document.body.replaceChildren(); });

function render(markup: string) {
  document.body.innerHTML = '<form>' + markup + '</form>';
  return document.querySelector('form')!.firstElementChild as HTMLInputElement;
}

function record(markup: string, fill: (el: HTMLInputElement) => void) {
  const undo = new FillUndo();
  const el = render(markup);
  const finish = undo.snapshot([el]);
  fill(el);
  finish([el]);
  const saved: SavedUndo = JSON.parse(JSON.stringify(undo.save(el)));
  const next = render(markup);
  fill(next);
  return { undo: new FillUndo(), saved, next };
}

it('rebinds without writing, preserves earlier values and consumes the preview only once', async () => {
  const { undo, saved, next } = record('<input aria-label="City" value="Paris">', el => { el.value = 'London'; });
  const review = undo.rebind(next, saved)!;
  expect(review).toMatchObject({ before: 'Paris', after: 'London', current: 'London', retryable: true });
  expect(next.value).toBe('London');
  expect(undo.tracked).toBe(false);
  expect(await undo.undo()).toEqual([]);
  expect(await undo.retry([review])).toEqual([next]);
  expect(next.value).toBe('Paris');
  next.value = 'London';
  expect(await undo.retry([review])).toEqual([]);
  expect(next.value).toBe('London');
});

it('rejects changed, protected, edited or stale candidates', async () => {
  for (const reason of ['edit', 'value', 'clear', 'password', 'name']) {
    const { undo, saved, next } = record('<input aria-label="City">', el => { el.value = 'London'; });
    const preview = undo.rebind(next, saved)!;
    if (reason === 'edit') undo.forget(next);
    if (reason === 'value') next.value = 'Current';
    if (reason === 'clear') undo.clear();
    if (reason === 'password') next.type = 'password';
    if (reason === 'name') next.ariaLabel = 'Office';
    expect(await undo.retry([preview])).toEqual([]);
    expect(next.value).toBe(reason === 'value' ? 'Current' : 'London');
  }
});

it('uses the exact select option and detects even changes to a third option after preview', async () => {
  const markup = '<select><option value="">Choose</option><option value="a">A</option><option>B</option></select>';
  const { undo, saved, next } = record(markup, el => { el.value = 'a'; });
  expect(saved.before).toBe('Choose');
  const preview = undo.rebind(next, saved)!;
  next.lastElementChild!.textContent = 'C';
  expect(await undo.retry([preview])).toEqual([]);
  expect(next.value).toBe('a');
  const fresh = new FillUndo();
  next.lastElementChild!.textContent = 'B';
  expect(await fresh.retry([fresh.rebind(next, saved)!])).toEqual([next]);
  expect(next.value).toBe('');
});

it('rebinds native radio and checkbox, readonly date, tree and menu controls', async () => {
  for (const markup of ['<input type=checkbox aria-label=Lunch>',
    '<input type=radio name=x aria-label=Rail><input type=radio name=x aria-label=Bus>',
    '<input readonly aria-haspopup=grid>', '<input readonly aria-haspopup=tree>', '<input role=combobox>']) {
    const { undo, saved, next } = record(markup, el => {
      if (el.type === 'radio') (el.nextSibling as HTMLInputElement).checked = true;
      else if (el.type === 'checkbox') el.checked = true;
      else el.value = el.hasAttribute('aria-haspopup') ? '2027-03-10' : 'A';
    });
    const detail = undo.rebind(next, saved)!;
    expect(detail.retryable).toBe(true);
    expect(await undo.retry([detail])).toEqual([next]);
    expect(document.querySelector(':checked')).toBeNull();
    if (next.type === 'text') expect(next.value).toBe('');
  }
});

it('does not serialize hidden backing values or live edits', () => {
  const el = render('<div role=combobox><input type=hidden value=secret></div>');
  const undo = new FillUndo();
  const finish = undo.snapshot([el]);
  el.setAttribute('data-value', 'A');
  finish([el]);
  expect(undo.save(el)).toBeUndefined();
  const text = render('<input>');
  const done = undo.snapshot([text]);
  text.value = 'Filled';
  done([text]);
  text.value = 'Later';
  expect(undo.save(text)?.after).toBe('Filled');
});

it('keeps rejected detached resets available in the ordinary reviewed recovery path', async () => {
  const { undo, saved, next } = record('<input aria-label="City">', el => { el.value = 'London'; });
  next.oninput = () => { next.value = 'London'; };
  const unsafe = new Set<Element>();
  expect(await undo.retry([undo.rebind(next, saved)!], unsafe)).toEqual([]);
  expect(unsafe.has(next)).toBe(true);
  const detail = undo.inspect(next);
  expect(detail).toMatchObject({ reason: 'rejected', retryable: true });
  next.oninput = null;
  expect(await undo.retry([detail])).toEqual([next]);
  expect(next.value).toBe('');
});
