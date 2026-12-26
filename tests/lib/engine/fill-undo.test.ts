import { afterEach, expect, it } from 'vitest';
import { FillUndo } from '@/lib/engine/fill-undo';

afterEach(() => { document.body.innerHTML = ''; });

function setup(markup = '<input><input><input>') {
  document.body.innerHTML = '<form>' + markup + '</form>';
  const controls = [...document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea')];
  const undo = new FillUndo();
  const fill = (els = controls, append = false) => {
    const finish = undo.snapshot(els);
    for (const el of els) el.value = 'filled';
    finish(els, append);
  };
  return { undo, controls, fill };
}

it('restores exact originals once and rechecks each control after preceding events', async () => {
  const { undo, controls: [first, second, third], fill } = setup('<textarea>old</textarea><input><input>');
  fill();
  first.oninput = () => { second.value = 'new default'; };
  const changed: EventTarget[] = [];
  first.form!.onchange = e => changed.push(e.target!);
  expect(await undo.undo()).toEqual([first, third]);
  expect(changed).toEqual([first, third]);
  expect([first.value, second.value, third.value]).toEqual(['old', 'new default', '']);
  expect(await undo.undo()).toEqual([]);
});

it('preserves edits including retyped values, manual clears, pending edits and detached fields', async () => {
  const { undo, controls } = setup('<input><input><input><input><input>');
  const finish = undo.snapshot(controls);
  controls.forEach(el => { el.value = 'filled'; });
  undo.forget(controls[0]);
  finish(controls);
  controls[1].value = '';
  controls[2].value = 'modified';
  controls[3].remove();
  undo.forget(controls[4]);
  expect(await undo.undo()).toEqual([]);
  expect(controls.map(el => el.value)).toEqual(['filled', '', 'modified', 'filled', 'filled']);
});

it('skips unsafe controls, repurposed elements and changed forms', async () => {
  const { undo, controls, fill } = setup('<input type=password><input aria-label="otp"><input><input><input><input>');
  fill();
  expect(undo.size).toBe(4);
  controls[2].disabled = true;
  controls[3].setAttribute('readonly', '');
  controls[4].setAttribute('aria-label', 'Other');
  document.body.append(controls[5]);
  expect(await undo.undo()).toEqual([]);
});

it('restores disabled placeholders and unselected menus while rejecting duplicate or removed options', async () => {
  const { undo, controls, fill } = setup(('<select><option value="" selected disabled>Choose</option>' +
    '<option value="filled">A</option><option value="filled">B</option></select>').repeat(4));
  const [first, second, third, fourth] = controls as HTMLSelectElement[];
  second.selectedIndex = -1;
  fill();
  third.selectedIndex = 2;
  fourth.options[0].remove();
  expect(controls.map(el => undo.canUndo(el))).toEqual([true, true, false, false]);
  expect(await undo.undo()).toEqual([first, second]);
  expect(first.selectedIndex).toBe(0);
  expect(second.selectedIndex).toBe(-1);
  expect(third.selectedIndex).toBe(2);
  expect(fourth.value).toBe('filled');
});

it('appends dynamic fields, replaces on the next nonempty batch and invalidates pending writes on clear', async () => {
  const { undo, controls: [first, second, third], fill } = setup();
  fill([first]);
  fill([second], true);
  expect(undo.size).toBe(2);
  fill([third]);
  fill([]);
  expect(await undo.undo()).toEqual([third]);
  const finish = undo.snapshot([third]);
  undo.clear();
  third.value = 'later';
  finish([third]);
  expect(undo.size).toBe(0);
});

it('undoes only selected controls and keeps the remainder available for a later undo', async () => {
  const { undo, controls: [first, second, third], fill } = setup();
  fill();
  expect(await undo.undo([])).toEqual([]);
  expect(undo.size).toBe(3);
  expect(await undo.undo([second, second, document.createElement('input')])).toEqual([second]);
  expect([first.value, second.value, third.value]).toEqual(['filled', '', 'filled']);
  expect(undo.canUndo(second)).toBe(false);
  expect(undo.size).toBe(2);
  undo.forget(first);
  expect(undo.canUndo(first)).toBe(false);
  expect(await undo.undo()).toEqual([third]);
  expect(first.value).toBe('filled');
});

it('consumes stale selections and checks live state again between selected fields', async () => {
  const { undo, controls: [first, second, third], fill } = setup();
  fill();
  first.onchange = () => { second.value = 'new default'; };
  expect(undo.canUndo(second)).toBe(true);
  expect(await undo.undo([first, second])).toEqual([first]);
  expect(second.value).toBe('new default');
  second.value = 'filled';
  expect(undo.canUndo(second)).toBe(false);
  expect(await undo.undo()).toEqual([third]);
});

it('restores selected widgets, keeps unrelated entries, and records unsafe resets without touching them', async () => {
  const { undo } = setup('<input type=radio name=seat aria-label=A><input type=radio name=seat aria-label=B>' +
    '<input type=checkbox aria-label=Lunch><input readonly aria-haspopup=grid>' +
    '<button type=button role=combobox>Select</button><textarea></textarea>');
  const [radio, selected, box, date] = document.querySelectorAll('input');
  const menu = document.querySelector('button')!;
  const text = document.querySelector('textarea')!;
  const fields = [radio, box, date, menu, text];
  const finish = undo.snapshot(fields);
  selected.checked = box.checked = true;
  date.value = '2027-03-10';
  menu.textContent = 'Soup';
  text.value = 'Filled';
  finish(fields);
  expect(undo.size).toBe(5);
  expect(undo.canUndo(menu)).toBe(false);
  expect(await undo.undo([radio, date])).toEqual([radio, date]);
  expect([radio.checked, selected.checked, date.value, box.checked]).toEqual([false, false, '', true]);
  expect(undo.size).toBe(3);
  const unsafe = new Set<Element>();
  expect(await undo.undo(undefined, unsafe)).toEqual([box, text]);
  expect(unsafe).toEqual(new Set([menu]));
  expect(menu.textContent).toBe('Soup');
  expect(undo.size).toBe(0);
});

it('recognizes user choices on other group members and portal options even if the answer is unchanged', async () => {
  const { undo } = setup('<input type=radio name=r aria-label=A><input type=radio name=r aria-label=B>' +
    '<input role=combobox aria-controls=menu><div role=listbox id=menu><div role=option>One</div></div>');
  const [radio, selected, combo] = document.querySelectorAll('input');
  const finish = undo.snapshot([radio, combo]);
  selected.checked = true;
  combo.value = 'One';
  finish([radio, combo]);
  expect(undo.interaction(selected)).toBe(radio);
  expect(undo.interaction(document.querySelector('[role=option]')!)).toBe(combo);
  undo.forget(radio);
  undo.forget(combo);
  expect(await undo.undo()).toEqual([]);
  expect([selected.checked, combo.value]).toEqual([true, 'One']);
});

it('checks the next widget after an asynchronous restore and retains later manual edits', async () => {
  const { undo, controls: [box, date] } = setup('<input type=checkbox aria-label=Lunch><input readonly aria-haspopup=grid>');
  const finish = undo.snapshot([box, date]);
  (box as HTMLInputElement).checked = true;
  date.value = '2027-03-10';
  finish([box, date]);
  box.onchange = () => setTimeout(() => { date.value = '2027-03-20'; }, 1);
  const unsafe = new Set<Element>();
  expect(await undo.undo(undefined, unsafe)).toEqual([box]);
  expect(unsafe.has(date)).toBe(true);
  expect(date.value).toBe('2027-03-20');
});

it('retains failed native attempts for reviewed recovery only, with visible labels and no protected values', async () => {
  const { undo, controls: [text, choice, other], fill } = setup('<input value="Old"><select><option value="">Pick</option>' +
    '<option value="filled">Salad</option></select><input>');
  fill();
  text.disabled = choice.disabled = true;
  const unsafe = new Set<Element>();
  expect(await undo.undo(undefined, unsafe)).toEqual([other]);
  expect(unsafe).toEqual(new Set([text, choice]));
  expect(undo.size).toBe(0);
  expect(undo.tracked).toBe(true);
  expect(undo.inspect(text)).toMatchObject({ reason: 'unavailable', before: 'Old', after: 'filled', current: 'filled', retryable: false });
  expect(undo.inspect(choice)).toMatchObject({ before: 'Pick', after: 'Salad', current: 'Salad' });
  text.disabled = choice.disabled = false;
  expect(await undo.undo()).toEqual([]);
  const a = undo.inspect(text);
  const b = undo.inspect(choice);
  expect(a.retryable && b.retryable).toBe(true);
  text.value = 'Mine';
  expect(await undo.retry([a, b])).toEqual([choice]);
  expect(text.value).toBe('Mine');
  expect(undo.inspect(text)).toMatchObject({ reason: 'changed', current: 'Mine', retryable: false });
  text.setAttribute('type', 'password');
  expect(undo.inspect(text).current).toBeUndefined();
  expect(undo.inspect(text).after).toBeUndefined();
  undo.clear();
  expect(undo.tracked).toBe(false);
});

it('binds new clear actions to fresh previews and reports page rejection', async () => {
  const { undo } = setup('<div><button role=combobox type=button>Select</button></div>');
  const menu = document.querySelector('button')!;
  const finish = undo.snapshot([menu]);
  menu.textContent = 'Salad';
  finish([menu]);
  expect(undo.inspect(menu)).toMatchObject({ before: '', after: 'Salad', current: 'Salad', reason: 'clear', retryable: false });
  expect(await undo.undo()).toEqual([]);
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Clear';
  menu.after(button);
  const first = undo.inspect(menu);
  expect(first.retryable).toBe(true);
  const replacement = button.cloneNode(true) as HTMLButtonElement;
  button.replaceWith(replacement);
  let calls = 0;
  replacement.onclick = () => calls++;
  expect(await undo.retry([first])).toEqual([]);
  expect(calls).toBe(0);
  const fresh = undo.inspect(menu);
  expect(await undo.retry([{ ...fresh }])).toEqual([]);
  expect(calls).toBe(0);
  expect(await undo.retry([fresh])).toEqual([]);
  expect(calls).toBe(1);
  const rejected = undo.inspect(menu);
  expect(rejected).toMatchObject({ reason: 'rejected', retryable: true });
  replacement.onclick = () => { menu.textContent = 'Select'; };
  expect(await undo.retry([rejected])).toEqual([menu]);
  expect(undo.tracked).toBe(false);
});

it('forgets retained records on trusted edits and batch replacement', async () => {
  const { undo, controls: [text, other], fill } = setup('<input><input>');
  fill([text]);
  text.disabled = true;
  await undo.undo();
  text.disabled = false;
  const preview = undo.inspect(text);
  undo.forget(text);
  expect(await undo.retry([preview])).toEqual([]);
  expect(text.value).toBe('filled');
  text.value = '';
  fill([text]);
  text.disabled = true;
  await undo.undo();
  fill([other]);
  expect(undo.inspect(text).reason).toBe('missing');
});

it('reports a detached target without touching a replacement with the same caption', async () => {
  const { undo, controls: [text], fill } = setup('<input aria-label="City" value="Before">');
  fill();
  const replacement = text.cloneNode() as HTMLInputElement;
  replacement.value = 'Mine';
  text.replaceWith(replacement);
  await undo.undo();
  const review = undo.inspect(text);
  expect(review).toMatchObject({ before: 'Before', after: 'filled', reason: 'unavailable', retryable: false });
  expect(review.current).toBeUndefined();
  expect(await undo.retry([review])).toEqual([]);
  expect(replacement.value).toBe('Mine');
});
