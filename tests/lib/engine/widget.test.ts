import { afterEach, expect, it } from 'vitest';
import { linkedChoices, widget, widgetAccepts, widgetSafe, writeWidget } from '@/lib/engine/widget';

afterEach(() => { document.body.innerHTML = ''; });
function fixture(html: string) {
  document.body.innerHTML = html;
  return document.body.firstElementChild as HTMLElement;
}

it('uses a unique enabled radio label and treats the whole group as occupied', async () => {
  const el = fixture('<input type=radio name=r aria-label=A><input type=radio name=r aria-label=B>' +
    '<input type=radio name=r aria-label=C disabled>');
  expect(widget(el)?.choices).toEqual(['A', 'B']);
  expect(await writeWidget(el, 'B')).toBe(true);
  expect(widget(el)?.value).toBe('B');
  expect(await writeWidget(el, 'A')).toBe(false);
});

it('checks the live ARIA state and refuses mixed or consent controls', async () => {
  const el = fixture('<div role=checkbox aria-checked=false>Vegetarian</div>');
  expect(await writeWidget(el, 'true')).toBe(false);
  el.onclick = () => el.setAttribute('aria-checked', 'true');
  expect(await writeWidget(el, 'true')).toBe(true);
  el.setAttribute('aria-checked', 'mixed');
  expect(await writeWidget(el, 'true')).toBe(false);
  expect(widgetSafe(fixture('<input type=checkbox id=c><label for=c>I agree to the terms</label>'))).toBe(false);
  const radio = fixture('<div role=radiogroup><div role=radio aria-checked=false>A</div></div>');
  const child = radio.firstElementChild as HTMLElement;
  child.onclick = () => child.setAttribute('aria-checked', 'true');
  expect(await writeWidget(child, 'A')).toBe(true);
});

it('reads a displayed choice even if the Ant search input is empty', async () => {
  const root = fixture('<div class=ant-select-selector><span class=ant-select-selection-item>Keep</span><input role=combobox></div>');
  const input = root.querySelector('input')!;
  expect(widget(input)?.value).toBe('Keep');
  expect(await writeWidget(input, 'Replace')).toBe(false);
});

it('selects a full path with delayed children in the linked tree only', async () => {
  const el = fixture('<input role=combobox aria-haspopup=tree aria-controls=p>' +
    '<div role=listbox><div role=option>North</div></div><div id=p role=tree hidden><div role=treeitem>North</div></div>') as HTMLInputElement;
  const panel = document.getElementById('p')!;
  el.onclick = () => { panel.hidden = false; };
  (panel.firstElementChild as HTMLElement).onclick = () => setTimeout(() => {
    panel.innerHTML = '<div role=treeitem>East</div>';
    (panel.firstElementChild as HTMLElement).onclick = () => { el.value = 'North / East'; };
  }, 30);
  expect(await writeWidget(el, 'North > East')).toBe(true);
  expect(el.value).toBe('North / East');
});

it('checks ISO dates and clicks only a fully identified day', async () => {
  const el = fixture('<input readonly aria-haspopup=grid aria-controls=p><div role=grid hidden id=p>' +
    '<button data-date=2024-02-29>29</button></div>') as HTMLInputElement;
  expect(widgetAccepts(el, '2023-02-29')).toBe(false);
  el.onclick = () => { document.getElementById('p')!.hidden = false; };
  document.querySelector('button')!.onclick = () => { el.value = '2024/02/29'; };
  expect(await writeWidget(el, '2024-02-29')).toBe(true);
  expect(widget(el)?.value).toBe('2024-02-29');
});

it('uses exact aliases without splitting ordinary labels and reads selected ARIA options', async () => {
  const el = fixture('<button role=combobox aria-controls=p>Select</button><div id=p role=listbox>' +
    '<div role=option>UI / UX</div></div>');
  const item = document.querySelector<HTMLElement>('[role=option]')!;
  item.onclick = () => item.setAttribute('aria-selected', 'true');
  expect(await writeWidget(el, 'Design', undefined, ['UI / UX'])).toBe(true);
  expect(widget(el)?.value).toBe('UI / UX');
  expect(await writeWidget(el, 'Other')).toBe(false);
});

it('rejects ambiguous choices and preserves a value inserted as the list opens', async () => {
  const el = fixture('<input role=combobox aria-controls=p><div id=p role=listbox hidden>' +
    '<div role=option>A</div><div role=option>A</div></div>') as HTMLInputElement;
  const panel = document.getElementById('p')!;
  panel.onclick = () => { el.value = 'A'; };
  el.onclick = () => { panel.hidden = false; };
  expect(await writeWidget(el, 'A')).toBe(false);
  panel.hidden = true;
  panel.lastElementChild!.remove();
  el.onclick = () => { el.value = 'Existing'; panel.hidden = false; };
  expect(await writeWidget(el, 'A')).toBe(false);
  expect(el.value).toBe('Existing');
});

it('offers unique enabled options without opening a menu or selecting anything', () => {
  const el = fixture('<button role=combobox aria-controls=p>Select</button><div id=p role=listbox hidden>' +
    '<div role=option>West</div><div role=option>East</div><div role=option>East</div>' +
    '<div role=option aria-disabled=true>South</div></div>');
  expect(linkedChoices(el)).toEqual(['West']);
  expect(document.getElementById('p')!.hidden).toBe(true);
  expect(widget(el)?.value).toBe('');
});

it('navigates by a uniquely identified month control and verifies the exact date', async () => {
  const el = fixture('<input readonly aria-haspopup=grid aria-controls=p><div role=grid id=p>' +
    '<button type=button data-action=next-month>Next</button><div role=gridcell data-date=2027-02-15>15</div></div>') as HTMLInputElement;
  const day = document.querySelector<HTMLElement>('[role=gridcell]')!;
  document.querySelector('button')!.onclick = () => { day.dataset.date = '2027-03-15'; };
  day.onclick = () => { el.value = day.dataset.date!; };
  expect(await writeWidget(el, '2027-03-15')).toBe(true);
  expect(el.value).toBe('2027-03-15');
});
