import { afterEach, describe, expect, it } from 'vitest';
import { serializeFields } from '@/lib/capture/serializer';
import { computeSignatureFor } from '@/lib/capture/signature';
import { matchCustomField } from '@/lib/engine/heuristic/custom-match';
import { matchField } from '@/lib/engine/heuristic/engine';
import { scanFields } from '@/lib/engine/scanner';

afterEach(() => { document.body.innerHTML = ''; });

describe('general forms', () => {
  it('recognizes contact details and organization hints with section and shipping prefixes', async () => {
    document.body.innerHTML = `
      <input autocomplete="section-one shipping name">
      <input autocomplete="billing work email">
      <input autocomplete="mobile tel">
      <input autocomplete="shipping address-level2">
      <input autocomplete="organization">
      <input autocomplete="organization-title">
      <input type="tel">
      <input type="email">
    `;
    expect((await scanFields(document, null)).map((field) => field.resumePath)).toEqual([
      'basic.name', 'basic.email', 'basic.phone', 'basic.location', 'work.company', 'work.title',
      'basic.phone', 'basic.email',
    ]);
  });

  it('resolves labelledby references in order and keeps label priority over unrelated attributes', async () => {
    document.body.innerHTML = `
      <span id="b">Name</span><span id="a">Full</span>
      <input aria-labelledby="a missing b" name="phone">
      <label for="email">公司名称</label><input id="email" name="name">
      <input aria-label="手机号" name="email">
      <label for="city">座位偏好</label><input id="city">
      <label>英文姓名<input></label>
    `;
    const fields = await scanFields(document, null);
    expect(fields.map((f) => f.resumePath)).toEqual([
      'basic.name', 'work.company', 'basic.phone', '', 'basic.nameEn',
    ]);
    expect(fields.map((f) => f.label)).toEqual(['Full Name', '公司名称', '手机号', '座位偏好', '英文姓名']);
  });

  it('does not borrow the preceding field’s label or option list', async () => {
    document.body.innerHTML = `
      <label for="first">姓名</label><input id="first"><input>
      <label for="seat">座位<select id="seat"><option>Phone</option></select></label><input>
    `;
    const fields = await scanFields(document, null);
    expect(fields.map((f) => f.label)).toEqual(['姓名', '', '座位', '']);
    expect(fields.map((f) => f.resumePath)).toEqual(['basic.name', '', '', '']);
  });

  it('keeps emergency and personal contact fields distinct for matching and storage', async () => {
    document.body.innerHTML = `
      <label>电话<input type="tel"></label>
      <fieldset><legend>紧急联系人</legend><label>电话<input type="tel"></label></fieldset>
    `;
    const [own, other] = await scanFields(document, null);
    expect(own.resumePath).toBe('basic.phone');
    expect(other.resumePath).toBe('');
    expect(other.signature).not.toBe(own.signature);
    expect(matchCustomField(other.element, [{ key: '电话', value: '123' }], true)).toBeNull();
  });

  it.each([
    '<input placeholder="紧急联系人姓名" name="fullName">',
    '<input aria-label="Username" name="name">',
    '<input name="emergencyContactPhone" type="tel">',
    '<input placeholder="邮寄地址" autocomplete="street-address">',
    '<input placeholder="公司税号">',
    '<input aria-label="Company Address">',
    '<input name="first_name" autocomplete="given-name">',
    '<input name="email" autocomplete="one-time-code">',
    '<input name="email" aria-label="Email verification code">',
    '<input type="search" placeholder="Company">',
    '<input name="email" type="password">',
    '<input autocomplete="email" aria-label="Phone">',
    '<input autocomplete="tel-country-code" name="phone">',
    '<input aria-label="Invoice title">',
  ])('rejects unsafe substitutions on %s', (html) => {
    document.body.innerHTML = html;
    expect(matchField(document.querySelector('input')!)).toBeNull();
  });

  it('preserves visible signatures and separates unlabeled metadata in capture and scan', async () => {
    document.body.innerHTML = `
      <input name="seat"><input name="meal">
      <label>Seat<input name="a"></label><label>Seat<input name="b"></label>
    `;
    const fields = await scanFields(document, null);
    const captured = serializeFields(document, { skipSensitive: true }).fields;
    expect(fields[0].signature).not.toBe(fields[1].signature);
    expect(fields[2].signature).toBe(fields[3].signature);
    expect(fields.map((f) => f.signature)).toEqual(captured.map((f) => f.signature));
    expect(fields.map((f) => f.signature)).toEqual(fields.map((f) => computeSignatureFor(f.element)));
  });

  it('matches custom keys by label before metadata and accepts common formatting variants', async () => {
    document.body.innerHTML = `
      <label>＊发票抬头（必填）：<input name="company"></label>
      <input name="seatPreference">
      <input aria-label="Meal_type (required)">
    `;
    const values = [
      { key: 'company', value: 'no' },
      { key: '发票抬头', value: '旅途' },
      { key: 'Seat preference', value: '窗边' },
      { key: 'meal-type', value: '素食' },
    ];
    const fields = await scanFields(document, null);
    expect(fields.map((f) => matchCustomField(f.element, values, true, f.signals)?.value))
      .toEqual(['旅途', '窗边', '素食']);
  });
});
