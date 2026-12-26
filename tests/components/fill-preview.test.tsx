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

async function preview(rows: PreviewRow[], error?: string) {
  const onApply = vi.fn();
  const onCancel = vi.fn();
  const onRefresh = vi.fn();
  await act(async () => root.render(
    <I18nProvider>
      <FillPreview rows={rows} host="events.test" busy={false} error={error}
        onCancel={onCancel} onApply={onApply} onRefresh={onRefresh} />
    </I18nProvider>,
  ));
  const [cancel, submit] = host.querySelectorAll('button');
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
