import { afterEach, expect, it, vi } from 'vitest';
import { mapFields } from '@/lib/engine/field-mappings';
import { createEmptyResume } from '@/lib/storage/types';
import { computeSignatureFor } from '@/lib/capture/signature';
import { prepareFill, orchestrateFill } from '@/lib/engine/orchestrator';
import { applyFillPlan, previewRows, validateEdits } from '@/lib/engine/fill-plan';

const profile = createEmptyResume('p', 'Person');
profile.basic.name = '张三';
profile.basic.location = '北京';
profile.basic.email = [{ id: 'a', value: 'a@example.org', createdAt: 0, updatedAt: 1, hitCount: 0, lastUrl: '' }];
profile.custom = [
  { key: '邮编', value: '100001' }, { key: '发票抬头', value: '云杉' },
  { key: '参会方式', value: '线上' }, { key: '餐饮要求', value: '素食' },
  { key: '订阅', value: '是' },
];
const scan = () => prepareFill(document, profile, null);
const input = (id: string) => document.querySelector<HTMLInputElement>('#' + id)!;

afterEach(() => { document.body.innerHTML = ''; });

it('treats unset age as empty while preserving a real profile age and explicit zero answers', async () => {
  document.body.innerHTML = '<label>Age<input id="age" type="number"></label>';
  expect(previewRows(await scan())[0]).toMatchObject({ value: '', selected: false });
  await orchestrateFill(document, profile, null);
  expect(input('age').value).toBe('');
  const known = { ...profile, basic: { ...profile.basic, age: 32 } };
  expect(previewRows(await prepareFill(document, known, null))[0]).toMatchObject({ value: '32', selected: true });
  await applyFillPlan(await scan(), null, [{ id: 0, value: '0' }]);
  expect(input('age').value).toBe('0');
});

it('replaces a populated date only on explicit confirmation of the unchanged preview', async () => {
  document.body.innerHTML = '<label>Birthday<input type="date" id="birth" value="2001-02-03"></label>';
  const person = { ...profile, basic: { ...profile.basic, birthday: '1990-01-01' } };
  const plan = await prepareFill(document, person, null);
  const rows = previewRows(plan);
  expect(rows[0]).toMatchObject({ current: '2001-02-03', selected: false });
  expect((await applyFillPlan(plan, null)).filled).toBe(0);
  expect(input('birth').value).toBe('2001-02-03');
  const edits = [{ id: 0, value: '1990-02-03' }];
  const fresh = await prepareFill(document, person, null);
  expect(validateEdits(plan, rows, fresh, edits)).toBe(true);
  expect((await applyFillPlan(fresh, null, edits)).filled).toBe(1);
  expect(input('birth').value).toBe('1990-02-03');
  expect(validateEdits(plan, rows, await prepareFill(document, person, null), edits)).toBe(false);
});

it('flags an occupied custom date picker for review without activating it', async () => {
  document.body.innerHTML = '<div class="el-date-editor">' +
    '<input aria-label="Arrival" id="arrival" readonly value="2026-02-03"></div>';
  const click = vi.fn();
  input('arrival').onclick = click;
  const plan = await scan();
  expect(previewRows(plan)[0]).toMatchObject({ current: '2026-02-03', selected: false });
  const result = await applyFillPlan(plan, null, [{ id: 0, value: '2026-03-04' }]);
  expect(result.items[0]).toMatchObject({ status: 'uncertain', failed: true });
  expect(input('arrival').value).toBe('2026-02-03');
  expect(click).not.toHaveBeenCalled();
});

it('reports confirmed dates changed by the page or rejected by the control', async () => {
  document.body.innerHTML = '<label>姓名<input id="a"></label><label>Birthday<input id="b" type="date"></label>' +
    '<label>Arrival<input id="c" type="date" value="2026-02-03"></label>';
  input('a').oninput = () => { input('b').value = '2000-01-01'; };
  const result = await applyFillPlan(await scan(), null, [
    { id: 0, value: 'Lee' }, { id: 1, value: '1990-02-03' }, { id: 2, value: 'invalid' },
  ]);
  expect(result).toMatchObject({ filled: 1, uncertain: 2 });
  expect(result.items.filter(i => i.failed).map(i => i.element)).toEqual([input('b'), input('c')]);
  expect([input('b').value, input('c').value]).toEqual(['2000-01-01', '2026-02-03']);
});

it('previews without writes, then applies only checked edits without recording an unused candidate', async () => {
  document.body.innerHTML = `
    <label>姓名<input id="a"></label>
    <label>邮箱<input id="b" type="email"></label>
    <label>所在城市<input id="c" value="上海"></label>
    <label>备注<textarea id="d"></textarea></label>`;
  const events = vi.fn();
  input('a').addEventListener('input', events);
  const plan = await scan();
  const rows = previewRows(plan);
  expect(rows.map(r => [r.value, r.selected])).toEqual([
    ['张三', true], ['a@example.org', true], ['北京', false], ['', false],
  ]);
  expect(input('a').value).toBe('');
  expect(events).not.toHaveBeenCalled();
  expect(rows[2].current).toBe('上海');
  const edits = [{ id: 1, value: 'b@example.org' }, { id: 3, value: '茶水' }];
  const fresh = await scan();
  expect(validateEdits(plan, rows, fresh, edits)).toBe(true);
  const result = await applyFillPlan(fresh, null, edits);
  expect(result.filled).toBe(2);
  expect(result.profileHits).toBeUndefined();
  expect(['a', 'b', 'c', 'd'].map(id => input(id).value)).toEqual(['', 'b@example.org', '上海', '茶水']);
  expect(events).not.toHaveBeenCalled();
  expect(profile.basic.email[0].value).toBe('a@example.org');
});

it('excludes protected, disabled, restored and hidden controls and leaves weak guesses unchecked', async () => {
  document.body.innerHTML = `
    <input type="password" name="email"><input autocomplete="one-time-code">
    <input autocomplete="cc-number"><input aria-label="身份证号"><input aria-label="邮箱验证码">
    <input type="text" name="fullName" hidden><input name="email" disabled>
    <input name="email" readonly><input name="email" data-formpilot-restored="draft">
    <input type="email"><label>订阅<input type="checkbox"></label>`;
  const rows = previewRows(await scan());
  expect(rows.map(r => r.selected)).toEqual([false, false]);
  expect(rows[0].uncertain).toBe(true);
});

it('rejects removed or changed targets, duplicate ids and invalid options before writing any fields', async () => {
  document.body.innerHTML = `
    <label>姓名<input id="a"></label>
    <label>餐饮要求<select><option value="">请选择</option><option value="1">素食</option></select></label>`;
  const original = await scan();
  const rows = previewRows(original);
  const edits = rows.map(({ id, value }) => ({ id, value }));
  expect(validateEdits(original, rows, await scan(), [])).toBe(false);
  expect(validateEdits(original, rows, await scan(), [edits[0], edits[0]])).toBe(false);
  expect(validateEdits(original, rows, await scan(), [{ id: 1, value: '99' }])).toBe(false);
  input('a').value = '先填的';
  expect(validateEdits(original, rows, await scan(), edits)).toBe(false);
  input('a').value = '';
  input('a').replaceWith(input('a').cloneNode(true));
  expect(validateEdits(original, rows, await scan(), edits)).toBe(false);
  document.querySelector('option:last-child')!.textContent = '非素食';
  expect(validateEdits(original, rows, await scan(), [edits[1]])).toBe(false);
  expect(document.querySelector('select')!.value).toBe('');
});

it('matches common custom labels across languages without guessing ambiguous addresses', async () => {
  document.body.innerHTML = `
    <input id="zip" autocomplete="shipping postal-code">
    <label>开票抬头（必填）<input id="inv" name="company"></label>
    <label>详细地址<input id="adr" autocomplete="street-address"></label>`;
  await orchestrateFill(document, profile, null);
  expect(['zip', 'inv', 'adr'].map(id => input(id).value)).toEqual(['100001', '云杉', '']);
});

it('groups radio buttons by form and maps choices by visible text, not an ambiguous substring', async () => {
  document.body.innerHTML = `
    <form><fieldset><legend>参会方式</legend>
      <label><input type="radio" name="mode" value="1">线下</label>
      <label><input type="radio" name="mode" value="2">线上</label>
    </fieldset></form>
    <label>餐饮要求<select><option value="">请选择</option><option>非素食</option><option disabled>素食</option></select></label>`;
  const plan = await scan();
  const rows = previewRows(plan);
  expect(rows).toHaveLength(2);
  expect(rows[0].options?.find(o => o.value === rows[0].value)?.label).toBe('线上');
  expect(rows[1].value).toBe('');
  await applyFillPlan(plan, null, [{ id: rows[0].id, value: rows[0].options![0].value }]);
  expect(document.querySelector<HTMLInputElement>('input:checked')?.value).toBe('1');
  expect(document.querySelector('select')!.value).toBe('');
});

it('uses an unambiguous saved label when required badges or placeholders change, retaining its original hit id', async () => {
  document.body.innerHTML = '<label>座位偏好（必填）<input id="seat" placeholder="可填写靠窗、过道"></label>';
  const entry = {
    signature: 'saved', label: '座位偏好', pinnedId: null, kind: 'text' as const,
    candidates: [{ id: 's1', value: '过道', hitCount: 1, createdAt: 0, updatedAt: 1, lastUrl: '' }],
  };
  const plan = await prepareFill(document, profile, null, [], { saved: entry });
  expect(previewRows(plan)[0].value).toBe('过道');
  const ambiguous = await prepareFill(document, profile, null, [], { saved: entry, old: { ...entry, signature: 'old' } });
  expect(previewRows(ambiguous)[0].value).toBe('');
  const result = await applyFillPlan(plan, null, [{ id: 0, value: '过道' }]);
  expect(result.formHits).toEqual([{ signature: 'saved', candidateId: 's1' }]);
});

it('can use a remembered answer for a recognized path with no profile value', async () => {
  document.body.innerHTML = '<label>电话<input id="phone"></label>';
  const plan = await prepareFill(document, profile, null, [{
    signature: computeSignatureFor(input('phone')), index: 0, kind: 'text', updatedAt: 0, value: '01012345678',
  }]);
  expect(previewRows(plan)[0]).toMatchObject({ value: '01012345678', source: 'memory' });
});

it('does not transfer a personal phone to an emergency contact with the same visible label', async () => {
  document.body.innerHTML = '<label>电话<input id="own"></label><input name="emergencyPhone" aria-label="电话">';
  const custom = [...profile.custom, { key: '电话', value: '13800138000' }];
  const plan = await prepareFill(document, { ...profile, custom }, null);
  expect(previewRows(plan).map(r => r.value)).toEqual(['13800138000', '']);
});

it('preserves values populated by the page during confirmation', async () => {
  document.body.innerHTML = '<label>姓名<input id="a"></label><label>所在城市<input id="b"></label>';
  input('a').addEventListener('change', () => { input('b').value = '页面联动值'; });
  const plan = await scan();
  const result = await applyFillPlan(plan, null, previewRows(plan));
  expect(input('b').value).toBe('页面联动值');
  expect(result.filled).toBe(1);
  expect(result.uncertain).toBe(1);
});

it('displays the current option label and keeps it unchecked when the suggestion differs', async () => {
  document.body.innerHTML = '<label>餐饮要求<select><option value="11">普通餐</option><option value="15">素食</option></select></label>';
  const [row] = previewRows(await scan());
  expect(row.current).toBe('普通餐');
  expect(row.options?.find(o => o.value === row.value)?.label).toBe('素食');
  expect(row.selected).toBe(false);
});

it('rechecks quick fill after prior changes and preserves data supplied on focus', async () => {
  document.body.innerHTML = '<label>姓名<input id="a"></label><label>邮箱<input id="b"></label><label>所在城市<input id="c"></label>';
  input('a').oninput = () => { input('b').value = 'page@example.org'; };
  input('c').onfocus = () => { input('c').value = '上海'; };
  const result = await applyFillPlan(await scan(), null, undefined, el => !(el as HTMLInputElement).value);
  expect(result.filled).toBe(1);
  expect(['a', 'b', 'c'].map(id => input(id).value)).toEqual(['张三', 'page@example.org', '上海']);
});

it('respects site restrictions and field exceptions during both preview and direct fill', async () => {
  document.body.innerHTML = '<label>姓名<input id="a"></label><label>邮箱<input id="b"></label><label>所在城市<input id="c"></label>';
  const site = 'https://form.test';
  const base = await scan();
  const { targets } = mapFields(base, [], [], site, 'p');
  for (const preview of [false, true]) {
    input('b').value = '';
    const { plan } = mapFields(base, [], [], site, 'p', preview, [
      { site, field: '', mode: 'ask' },
      { site, field: targets.get(1)!.field, mode: 'auto' },
      { site, field: targets.get(2)!.field, mode: 'never' },
    ]);
    expect(previewRows(plan).map(r => [r.id, r.selected])).toEqual([[0, false], [1, true]]);
    expect((await applyFillPlan(plan, null)).filled).toBe(1);
    expect(['a', 'b', 'c'].map(id => input(id).value)).toEqual(['', 'a@example.org', '']);
    expect((await applyFillPlan(plan, null, [{ id: 2, value: '上海' }])).filled).toBe(0);
  }
});
