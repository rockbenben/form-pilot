import { afterEach, expect, it } from 'vitest';
import { writeWidget } from '@/lib/engine/widget';
import { captureWidget, canRestoreWidget, restoreWidget, sameWidgetState } from '@/lib/engine/widget-undo';

afterEach(() => { document.body.innerHTML = ''; });

function setup(markup: string) {
  document.body.innerHTML = '<form>' + markup + '</form>';
  return document.querySelector<HTMLElement>('#target')!;
}

const allowed = () => true;

it('restores the actual checked radio member and rejects a changed group', async () => {
  const el = setup('<input id=target type=radio name=meal aria-label=Soup><input type=radio name=meal aria-label=Salad>');
  const before = captureWidget(el)!;
  expect(await writeWidget(el, 'Salad')).toBe(true);
  const after = captureWidget(el)!;
  expect(await restoreWidget(before, after, allowed)).toBe(true);
  expect(document.querySelector(':checked')).toBeNull();
  expect(await writeWidget(el, 'Salad')).toBe(true);
  el.setAttribute('aria-label', 'Rice');
  expect(await restoreWidget(before, after, allowed)).toBe(false);
  expect(document.querySelector(':checked')?.getAttribute('aria-label')).toBe('Salad');
});

it('uses native and ARIA checkbox activation, respecting real state and guard', async () => {
  for (const html of ['<input id=target type=checkbox aria-label=Lunch>',
    '<button type=button role=checkbox aria-checked=false id=target>Lunch</button>']) {
    const el = setup(html);
    if (el.tagName === 'BUTTON') el.onclick = () => el.setAttribute('aria-checked', String(el.getAttribute('aria-checked') !== 'true'));
    const before = captureWidget(el)!;
    expect(await writeWidget(el, 'true')).toBe(true);
    const after = captureWidget(el)!;
    expect(await restoreWidget(before, after, () => false)).toBe(false);
    expect(await restoreWidget(before, after, allowed)).toBe(true);
    expect(sameWidgetState(captureWidget(el)!, before)).toBe(true);
  }
});

it('only invokes a unique scoped clear action and verifies asynchronous resets', async () => {
  for (const markup of [
    '<div role=radiogroup><button type=button role=radio aria-checked=false id=target>A</button>',
    '<div><button type=button role=combobox id=target>Select</button>',
  ]) {
    const el = setup(markup + '<button type=button aria-label=Clear></button></div><button type=reset>Clear</button>');
    const radio = el.matches('[role=radio]');
    const before = captureWidget(el)!;
    if (radio) el.setAttribute('aria-checked', 'true');
    else el.textContent = 'A';
    const after = captureWidget(el)!;
    document.querySelector<HTMLElement>('[aria-label=Clear]')!.onclick = () => setTimeout(() => {
      if (radio) el.setAttribute('aria-checked', 'false');
      else el.textContent = 'Select';
    }, 45);
    expect(await restoreWidget(before, after, allowed)).toBe(true);
  }
});

it('restores plain readonly inputs but skips a changed value and a hidden backing model', async () => {
  for (const kind of ['grid', 'tree', 'listbox']) {
    const el = setup('<input id=target readonly aria-haspopup=' + kind + '>') as HTMLInputElement;
    const before = captureWidget(el)!;
    el.value = kind === 'grid' ? '2027-04-01' : 'A / B';
    const after = captureWidget(el)!;
    expect(await restoreWidget(before, after, allowed)).toBe(true);
    el.value = 'Mine';
    expect(await restoreWidget(before, after, allowed)).toBe(false);
    expect(el.value).toBe('Mine');
  }
  const el = setup('<div><input id=target role=combobox><input type=hidden name=id></div>') as HTMLInputElement;
  const before = captureWidget(el)!;
  el.value = 'A';
  expect(canRestoreWidget(before, captureWidget(el)!)).toBe(false);
});

it('does not fake an ARIA reset or accept a rejected clear', async () => {
  const el = setup('<div><button id=target role=combobox type=button>Select</button><button type=button>Clear</button></div>');
  const before = captureWidget(el)!;
  el.textContent = 'A';
  const after = captureWidget(el)!;
  expect(await restoreWidget(before, after, allowed)).toBe(false);
  expect(el.textContent).toBe('A');
  el.nextElementSibling!.remove();
  expect(canRestoreWidget(before, after)).toBe(false);
});

it('compares live options before undo but tolerates cached unselected cascade nodes after clearing', async () => {
  const el = setup('<input readonly id=target aria-haspopup=tree aria-controls=regions>' +
    '<div role=tree id=regions><div role=treeitem>Region</div></div>') as HTMLInputElement;
  const before = captureWidget(el)!;
  const panel = document.getElementById('regions')!;
  panel.insertAdjacentHTML('beforeend', '<div role=treeitem>City</div>');
  el.value = 'Region / City';
  const after = captureWidget(el)!;
  panel.lastElementChild!.textContent = 'County';
  expect(canRestoreWidget(before, after)).toBe(false);
  panel.lastElementChild!.textContent = 'City';
  expect(await restoreWidget(before, after, allowed)).toBe(true);
});
