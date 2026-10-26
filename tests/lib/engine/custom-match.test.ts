import { describe, it, expect, afterEach } from 'vitest';
import { matchCustomField, normalizeCustomKey } from '@/lib/engine/heuristic/custom-match';

afterEach(() => {
  document.body.innerHTML = '';
});

const field = (key: string, value = '值', extra: Record<string, unknown> = {}) =>
  ({ key, value, ...extra });

describe('matchCustomField', () => {
  it('matches the visible label after normalising punctuation and whitespace', () => {
    document.body.innerHTML = `
      <label for="a">是否有亲属在本公司任职 *</label>
      <input id="a" type="text">
    `;
    const input = document.getElementById('a')!;
    expect(matchCustomField(input, [field('  是否有亲属在本公司任职： ')], true)?.value).toBe('值');
  });

  it('also matches a placeholder or name when the page has no label', () => {
    document.body.innerHTML = `
      <input id="a" name="relative" placeholder="是否有亲属在本公司任职" type="text">
    `;
    const input = document.getElementById('a')!;
    expect(matchCustomField(input, [field('是否有亲属在本公司任职')], true)).not.toBeNull();
  });

  it('skips a sensitive key while the skip-sensitive setting is on', () => {
    document.body.innerHTML = `
      <label for="a">身份证号</label>
      <input id="a" type="text">
    `;
    const input = document.getElementById('a')!;
    expect(matchCustomField(input, [field('身份证号', '110...')], true)).toBeNull();
    expect(matchCustomField(input, [field('身份证号', '110...')], false)?.value).toBe('110...');
  });

  it('ignores empty keys/values and unmatched labels', () => {
    document.body.innerHTML = `<label for="a">紧急联系人</label><input id="a">`;
    const input = document.getElementById('a')!;
    expect(matchCustomField(input, [field('', 'x'), field('紧急联系人', '')], true)).toBeNull();
    expect(matchCustomField(input, [field('作品集')], true)).toBeNull();
  });
});

describe('normalizeCustomKey', () => {
  it('strips required markers, colons and outer whitespace', () => {
    expect(normalizeCustomKey('  是否有亲属在本公司任职 *： ')).toBe('是否有亲属在本公司任职');
    expect(normalizeCustomKey('Relative  Name:')).toBe('relative name');
  });
});
