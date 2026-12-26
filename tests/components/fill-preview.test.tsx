import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import FillPreview from '@/components/popup/FillPreview';
import type { PreviewRow } from '@/lib/engine/fill-plan';
import { I18nProvider, makeT } from '@/lib/i18n';

const t = makeT('en');
const name: PreviewRow = {
  id: 4, kind: 'text', label: 'Name', value: 'Alex', selected: true, source: 'heuristic', current: '', uncertain: false,
};
const meal: PreviewRow = {
  ...name, id: 17, label: 'Meal', source: 'form', selected: false, kind: 'select', current: 'Regular', value: 'v',
  options: [{ value: 'v', label: 'Vegetarian' }, { value: 'r', label: 'Regular' }],
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function preview(rows: PreviewRow[], error?: string, extra: Pick<React.ComponentProps<typeof FillPreview>, 'sources' | 'onForget'> = {}) {
  const onApply = vi.fn();
  const onCancel = vi.fn();
  const onRefresh = vi.fn();
  await act(async () => root.render(
    <I18nProvider>
      <FillPreview rows={rows} host="events.test" busy={false} error={error} {...extra}
        onCancel={onCancel} onApply={onApply} onRefresh={onRefresh} />
    </I18nProvider>,
  ));
  const [cancel, submit] = host.querySelectorAll<HTMLButtonElement>('footer button');
  const [all, ...checks] = host.querySelectorAll<HTMLInputElement>('[type=checkbox]');
  return { cancel, submit, all, checks, onApply, onCancel, onRefresh };
}

function edit(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

it('applies edits only to checked fields and keeps the original page identifiers', async () => {
  const { all, checks, submit, onApply } = await preview([name, meal]);
  expect(all.indeterminate).toBe(true);
  expect(host.textContent).toContain(t('preview.current', { value: 'Regular' }));
  const select = host.querySelector('select')!;
  act(() => {
    select.value = 'r';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(checks[1].checked).toBe(true);
  expect(all.checked).toBe(true);
  act(() => checks[0].click());
  expect(onApply).not.toHaveBeenCalled();
  act(() => submit.click());
  expect(onApply).toHaveBeenCalledWith([{ id: 17, value: 'r' }]);
});

it('excludes blank fields from bulk selection and auto-selects newly entered values', async () => {
  const { all, checks, submit, onApply } = await preview([name, { ...meal, kind: 'text', options: undefined, value: '' }]);
  expect(checks[1].disabled).toBe(true);
  act(() => all.click());
  expect(submit.disabled).toBe(true);
  act(() => all.click());
  expect(checks[1].checked).toBe(false);
  const [first, second] = host.querySelectorAll<HTMLInputElement>('[type=text]');
  edit(first, '   ');
  expect(submit.disabled).toBe(true);
  edit(second, 'Vegan');
  expect(checks[1].checked).toBe(true);
  act(() => submit.click());
  expect(onApply).toHaveBeenCalledWith([{ id: 17, value: 'Vegan' }]);
});

it('keeps changes local when cancelled', async () => {
  const { cancel, onApply, onCancel } = await preview([name]);
  edit(host.querySelector<HTMLInputElement>('[type=text]')!, 'Jamie');
  act(() => cancel.click());
  expect(name.value).toBe('Alex');
  expect(onCancel).toHaveBeenCalledOnce();
  expect(onApply).not.toHaveBeenCalled();
});

it('does not silently default to the first choice when a suggested answer is missing', async () => {
  const { submit, checks } = await preview([{ ...meal, value: 'Unavailable', selected: true }]);
  expect(host.querySelector('select')?.value).toBe('');
  expect(checks[0].checked).toBe(false);
  expect(submit.disabled).toBe(true);
});

it('distinguishes an explicit unchecked answer from skipping a checkbox', async () => {
  const { onApply, submit } = await preview([{ ...name, kind: 'checkbox', value: 'true' }]);
  const select = host.querySelector('select')!;
  act(() => {
    select.value = 'false';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  act(() => submit.click());
  expect(onApply).toHaveBeenCalledWith([{ id: 4, value: 'false' }]);
});

it('offers a rescan for stale previews instead of reapplying the old selection', async () => {
  const { submit, onApply, onRefresh } = await preview([name], 'Page changed');
  expect(host.querySelector('[role=alert]')?.textContent).toBe('Page changed');
  act(() => submit.click());
  expect(onRefresh).toHaveBeenCalledOnce();
  expect(onApply).not.toHaveBeenCalled();
});

const sources = [
  { id: 'basic.name', label: 'Full name', value: 'Alex', group: 'Personal' },
  { id: 'custom.badge', label: 'Badge', value: 'AJ', group: 'Custom' },
  { id: 'custom.food', label: 'Preference', value: 'Regular', group: 'Custom' },
];

function choose(select: HTMLSelectElement, value: string) {
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

it('binds to a source in the selected scope while keeping typed edits separate', async () => {
  const { onApply, submit, checks } = await preview([
    { ...name, binding: 'basic.name', selected: false, canRemember: true },
  ], undefined, { sources });
  const source = host.querySelector('select')!;
  expect(source.getAttribute('aria-label')).toBe(t('mapping.choose', { field: 'Name' }));
  expect(source.querySelectorAll('optgroup')).toHaveLength(2);
  choose(source, 'custom.badge');
  const input = host.querySelector<HTMLInputElement>('[type=text]')!;
  expect(input.value).toBe('AJ');
  expect(checks[0].checked).toBe(true);
  const scope = host.querySelectorAll('select')[1];
  expect(scope.value).toBe('site');
  choose(scope, 'similar');
  edit(input, 'Just this time');
  act(() => submit.click());
  expect(onApply).toHaveBeenCalledWith([
    { id: 4, value: 'Just this time', mapping: { sourceId: 'custom.badge', scope: 'similar' } },
  ]);
});

it('only offers compatible sources for a choice and sends the native option token', async () => {
  const { onApply, submit } = await preview([
    { ...meal, canRemember: false, matchValues: { 'custom.food': 'r' } },
  ], undefined, { sources });
  const source = host.querySelector('select')!;
  expect([...source.options].map(o => o.value)).toEqual(['', 'custom.food']);
  choose(source, 'custom.food');
  expect(host.querySelector<HTMLSelectElement>('select.fp-input')?.value).toBe('r');
  act(() => submit.click());
  expect(onApply).toHaveBeenCalledWith([{ id: 17, value: 'r', mapping: { sourceId: 'custom.food', scope: 'once' } }]);
});

it('restores the original suggestion and excludes unchecked mapping changes', async () => {
  const { checks, onApply, submit } = await preview([
    { ...name, canRemember: true },
    { ...meal, matchValues: { 'custom.food': 'r' }, canRemember: true },
  ], undefined, { sources });
  const [first, second] = host.querySelectorAll<HTMLSelectElement>('li > div:first-child select');
  choose(first, 'custom.badge');
  choose(first, '');
  expect(host.querySelector<HTMLInputElement>('[type=text]')?.value).toBe('Alex');
  choose(second, 'custom.food');
  act(() => checks[1].click());
  act(() => submit.click());
  expect(onApply).toHaveBeenCalledWith([{ id: 4, value: 'Alex' }]);
});

it('forgets a missing source without losing edits on another row', async () => {
  const onForget = vi.fn().mockResolvedValue(name);
  const { onApply, submit } = await preview([
    { ...name, remembered: true, value: '', binding: 'custom.removed' },
    { ...name, id: 5, label: 'Second name' },
  ], undefined, { sources, onForget });
  expect(host.textContent).toContain(t('mapping.missing'));
  const [first, second] = host.querySelectorAll<HTMLInputElement>('[type=text]');
  edit(second, 'Unrelated edit');
  await act(async () => host.querySelector<HTMLButtonElement>('li button')!.click());
  expect(onForget).toHaveBeenCalledWith(4);
  expect(first.value).toBe('Alex');
  act(() => submit.click());
  expect(onApply).toHaveBeenCalledWith([{ id: 4, value: 'Alex' }, { id: 5, value: 'Unrelated edit' }]);
});

it('lets a selected automatic suggestion be remembered for this site without reselecting its source', async () => {
  const { onApply, submit } = await preview([
    { ...name, binding: 'basic.name', canRemember: true },
    { ...name, id: 5, binding: 'basic.name', canRemember: false },
  ], undefined, { sources });
  const buttons = [...host.querySelectorAll('li button')].filter(b => b.textContent === t('mapping.site'));
  expect(buttons).toHaveLength(1);
  act(() => (buttons[0] as HTMLButtonElement).click());
  act(() => submit.click());
  expect(onApply).toHaveBeenCalledWith([
    { id: 4, value: 'Alex', mapping: { sourceId: 'basic.name', scope: 'site' } },
    { id: 5, value: 'Alex' },
  ]);
});

it('explains the evidence and excludes existing and cleared controls from bulk selection', async () => {
  const { all, checks, onApply, submit } = await preview([
    { ...name, selected: false, evidence: { level: 'high', reason: 'learned', site: 'https://prior.test', common: 2, overlap: 75 } },
    meal, { ...name, id: 5, selected: false, skipBulk: true },
  ]);
  expect(host.textContent).toContain(t('match.high'));
  expect(host.textContent).toContain(t('match.learned'));
  expect(host.textContent).toContain(t('match.overlap', { n: 2, pct: 75 }));
  expect(host.textContent).toContain('https://prior.test');
  act(() => all.click());
  expect(checks.map(c => c.checked)).toEqual([true, false, false]);
  act(() => submit.click());
  expect(onApply).toHaveBeenCalledWith([{ id: 4, value: 'Alex' }]);
});
