import { describe, it, expect } from 'vitest';
import { acceptsMonthWrite, monthBoxValue, monthShows } from '@/lib/ui/month-value';

/**
 * The month box cannot render anything but `YYYY-MM`, and the importer leaves
 * plenty of that shape: `normaliseDate()` maps `2018.09` but passes 「2018年9月」
 * through as `2018-9月`, a bare year as `2018`, and `Sep 2018` untouched. Those
 * used to show as an empty box — and an empty box is what the next write sent
 * back, so the record lost a date the user never removed.
 */
describe('the month box and the values it cannot show', () => {
  it('recognises only what the picker can render', () => {
    expect(monthShows('')).toBe(true);
    expect(monthShows('2018-09')).toBe(true);
    for (const v of ['2018-9月', '2018', 'Sep 2018', '2018-13', '2018-0']) {
      expect(monthShows(v), v).toBe(false);
    }
  });

  it('never hands the box a value it would show as empty', () => {
    expect(monthBoxValue('2018-09')).toBe('2018-09');
    expect(monthBoxValue('2018-9月')).toBe('');
  });

  it('refuses the box’s own emptiness over a stored value it cannot show', () => {
    // The browser’s clear affordance fires `''`; that must not eat 「2018年9月」.
    expect(acceptsMonthWrite('2018-9月', '')).toBe(false);
    // …but the explicit clear in the echo line does.
    expect(acceptsMonthWrite('2018-9月', '', true)).toBe(true);
  });

  it('still lets a real value be cleared and any value be replaced', () => {
    expect(acceptsMonthWrite('2018-09', '')).toBe(true);
    expect(acceptsMonthWrite('2018-9月', '2020-01')).toBe(true);
    expect(acceptsMonthWrite('', '2020-01')).toBe(true);
    expect(acceptsMonthWrite('', '')).toBe(true);
  });
});
