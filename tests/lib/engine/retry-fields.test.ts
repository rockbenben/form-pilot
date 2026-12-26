// @vitest-environment-options {"url": "https://destination.test/"}
import { afterEach, expect, it } from 'vitest';
import { fieldCaption, mapFields } from '@/lib/engine/field-mappings';
import type { ResultGroup } from '@/lib/engine/form-results';
import { prepareFill } from '@/lib/engine/orchestrator';
import { retryRows, retrySelected } from '@/lib/engine/retry-fields';
import { createEmptyResume } from '@/lib/storage/types';

afterEach(() => { document.body.innerHTML = ''; });

async function fixture() {
  document.body.innerHTML = '<form><input aria-label="Company"><textarea aria-label="Comments"></textarea>' +
    '<select aria-label="Meal"><option value="">Choose</option><option value="v">Vegan</option>' +
    '<option value="m" disabled>Meat</option><option value="1">Other</option><option value="2">Other</option></select></form>';
  const [company, comments, meal] = document.querySelectorAll<HTMLInputElement>('input,textarea,select');
  const plan = await prepareFill(document, createEmptyResume('a', 'Personal'), null);
  const page = mapFields(plan, [], [], location.origin, null);
  page.plan[0].value = 'Studio';
  const groups: ResultGroup[] = [{ label: 'Form', rows: [company, comments, meal].map((element, index) => ({
    element, label: element.getAttribute('aria-label')!, canUndo: false,
    status: (['failed', 'empty', 'uncertain'] as const)[index],
  })) }];
  const scan = () => retryRows(page, groups, []);
  const edits = scan().map((row, i) => ({ row, value: ['Studio', 'Two\nlines', 'Vegan'][i] }));
  return { company, comments, meal, page, groups, scan, edits };
}

it('uses the planned answer and accepts selected edits and unique display choices for previously blocked fields', async () => {
  const { company, comments, meal, edits, scan } = await fixture();
  expect(edits[0].row.options).toMatchObject([{ value: 'Studio' }]);
  expect(edits[2].row.choices).toEqual(['Vegan']);
  const blocked = new WeakSet<Element>([company]);
  const result = await retrySelected(edits, scan(), blocked);
  expect(result.filled).toHaveLength(3);
  expect([company.value, comments.value, meal.value]).toEqual(['Studio', 'Two\nlines', 'v']);
  expect(result.filled[2].displayValue).toBe('Vegan');
  expect(blocked.has(meal)).toBe(true);
});

it('skips stale candidates, changed labels and populated fields, even when grants disappear', async () => {
  const { company, comments, meal, page, groups, edits, scan } = await fixture();
  page.plan[0].match = { binding: 'form.manual:shared' };
  expect(scan()[0].options).toEqual([]);
  const source = { element: company, label: 'Company', target: page.targets.get(0)!, automatic: false,
    options: [{ value: 'Studio', site: 'https://other.test', sourceId: 'form.manual:shared' }] };
  edits[0].row = retryRows(page, groups, [source])[0];
  expect(edits[0].row.options).toHaveLength(1);
  comments.value = 'Mine';
  meal.setAttribute('aria-label', 'Different meal');
  const result = await retrySelected(edits, scan(), new WeakSet());
  expect(result.skipped).toEqual(new Set([company, comments, meal]));
  expect(result.filled).toEqual([]);
  expect(comments.value).toBe('Mine');
});

it('guards event-driven changes in either direction and separates failed writes from skipped rows', async () => {
  const { company, comments, meal, edits, scan } = await fixture();
  company.onchange = () => { comments.value = 'Page default'; };
  meal.onchange = () => { company.value = 'Different'; meal.value = ''; };
  const result = await retrySelected(edits, scan(), new WeakSet());
  expect(result.filled).toEqual([]);
  expect(result.failed).toEqual(new Set([company, meal]));
  expect(result.skipped).toEqual(new Set([comments]));
  expect(comments.value).toBe('Page default');
});

it('excludes protected, focused, restored and manually edited fields', async () => {
  const { company, comments, meal, groups, scan } = await fixture();
  company.readOnly = true;
  comments.focus();
  meal.setAttribute('data-formpilot-restored', 'draft');
  expect(scan()).toEqual([]);
  company.readOnly = false;
  groups[0].rows[0].status = 'edited';
  expect(scan()).toEqual([]);
});

it('only recommends a weak label match in review with a live cross-site grant', async () => {
  const { page, groups, company } = await fixture();
  const sourceId = 'form.manual:shared';
  page.plan[0].value = '';
  page.catalog.set(sourceId, { id: sourceId, group: 'form', label: 'Company', value: 'Acme' });
  page.variants.push({ ...page.targets.get(0)!, site: 'https://origin.test', sourceId, scope: 'similar', peers: [] });
  const grants = new Set([sourceId]);
  const scan = () => retryRows(page, groups, [], grants);
  const row = scan()[0];
  expect(row.options).toMatchObject([{ value: 'Acme', evidence: { reason: 'label', level: 'low' } }]);
  page.variants[0].enabled = false;
  expect(scan()[0].options).toEqual([]);
  page.variants[0].enabled = true;
  grants.clear();
  expect((await retrySelected([{ row, value: 'Acme' }], scan(), new WeakSet())).skipped.has(company)).toBe(true);
  expect(company.value).toBe('');
});

async function choiceFixture() {
  document.body.innerHTML = `<form>
    <fieldset><legend>Seat</legend>
      <label><input type="radio" name="seat" value="a">Aisle</label>
      <label><input type="radio" name="seat" value="w">Window</label>
    </fieldset>
    <label><input type="checkbox" name="meal">Vegetarian meal</label>
  </form>`;
  const [first, second, meal] = document.querySelectorAll<HTMLInputElement>('input');
  const plan = await prepareFill(document, createEmptyResume('a', 'Personal'), null);
  const page = mapFields(plan, [], [], location.origin, null);
  const groups: ResultGroup[] = [{ label: 'Travel', rows: [first, meal].map(element => {
    const field = plan.find(f => f.scan.element === element)!;
    return { element, label: fieldCaption(field) || field.scan.label, canUndo: false, status: 'empty' };
  }) }];
  const scan = () => retryRows(page, groups, []);
  const edits = scan().map(row => ({ row, value: row.element === first ? 'Window' : 'true' }));
  expect(edits.map(e => e.row.kind)).toEqual(['radio', 'checkbox']);
  return { first, second, meal, scan, edits };
}

it('retries a radio group by visible label and a checkbox by explicit confirmation', async () => {
  const { first, second, meal, scan, edits } = await choiceFixture();
  expect(edits[0].row.choices).toEqual(['Aisle', 'Window']);
  expect(edits[1].row.choices).toEqual(['true']);
  const result = await retrySelected(edits, scan(), new WeakSet());
  expect(result.filled.map(r => r.value)).toEqual(['Window', 'true']);
  expect([first.checked, second.checked, meal.checked]).toEqual([false, true, true]);
  expect(scan()).toEqual([]);
});

it('skips changed radio options and a checkbox populated after the final scan', async () => {
  const { first, second, meal, scan, edits } = await choiceFixture();
  const fresh = scan();
  second.nextSibling!.textContent = 'Middle';
  meal.checked = true;
  const result = await retrySelected(edits, fresh, new WeakSet());
  expect(result.skipped).toEqual(new Set([first, meal]));
  expect([first.checked, second.checked, meal.checked]).toEqual([false, false, true]);
});

it('aborts pending writes when the review context changes', async () => {
  const { first, second, meal, scan, edits } = await choiceFixture();
  const result = await retrySelected(edits, scan(), new WeakSet(), () => false);
  expect(result.skipped).toEqual(new Set([first, meal]));
  expect([first.checked, second.checked, meal.checked]).toEqual([false, false, false]);
});

it('reviews custom choices, a cascade and a read-only date, then preserves a later page value', async () => {
  document.body.innerHTML = `<form>
    <button type="button" role="combobox" aria-label="Meal" aria-controls="menu"></button>
    <div class="el-cascader"><input readonly aria-label="Route" aria-controls="tree"></div>
    <div class="el-date-editor"><input readonly aria-label="Arrival" aria-controls="calendar"></div>
  </form>
  <div id="menu" role="listbox"><div role="option">Fruit</div></div>
  <div id="tree" role="tree"><div role="treeitem">North</div><div role="treeitem" hidden>Lake</div></div>
  <div id="calendar" role="grid"><div role="gridcell" data-date="2027-03-01">1</div></div>`;
  const [route, date] = document.querySelectorAll('input');
  const meal = document.querySelector('button')!;
  const [north, lake] = document.querySelectorAll<HTMLElement>('[role=treeitem]');
  document.querySelector<HTMLElement>('[role=option]')!.onclick = () => {
    meal.textContent = 'Fruit';
    date.value = '2029-01-01';
  };
  north.onclick = () => { lake.hidden = false; };
  lake.onclick = () => { route.value = 'North / Lake'; };
  const plan = await prepareFill(document, createEmptyResume('a', 'Personal'), null);
  const page = mapFields(plan, [], [], location.origin, null);
  const values = ['Fruit', 'North / Lake', '2027-03-01'];
  const groups: ResultGroup[] = [{ label: 'Trip', rows: page.plan.map((field, i) => {
    field.value = values[i];
    return { element: field.scan.element, label: fieldCaption(field)!, canUndo: false, status: 'uncertain' };
  }) }];
  const scan = () => retryRows(page, groups, []);
  const rows = scan();
  expect(rows.map(row => row.options[0].value)).toEqual(values);
  expect(rows[1].cascade).toBe(true);
  const result = await retrySelected(rows.map((row, i) => ({ row, value: values[i] })), scan(), new WeakSet());
  expect(result.filled.map(r => r.value)).toEqual(values.slice(0, 2));
  expect(result.skipped.has(date)).toBe(true);
  expect(date.value).toBe('2029-01-01');
});
