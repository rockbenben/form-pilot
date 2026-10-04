import { describe, it, expect } from 'vitest';
import { makeT, pluralIndex, type Locale } from '@/lib/i18n';

/**
 * Plural forms.
 *
 * 「Draft with 1 fields」 and 「Сохранено 1 полей」 were both shipped: every
 * counter string carried exactly one form, chosen as if the count were always
 * plural. Values may now hold `|||`-separated forms in CLDR order and `t()`
 * picks by the number it interpolates.
 */
describe('plural forms', () => {
  it('picks by the number being interpolated', () => {
    const en = makeT('en');
    expect(en('time.daysAgo', { n: 1 })).toBe('1 day ago');
    expect(en('time.daysAgo', { n: 2 })).toBe('2 days ago');
    expect(en('capture.badge.detected', { n: 1, time: 'just now' })).toBe('Draft with 1 field detected (just now)');
    expect(en('capture.badge.detected', { n: 9, time: 'just now' })).toBe('Draft with 9 fields detected (just now)');
  });

  it('handles the three-form Slavic split', () => {
    const ru = makeT('ru');
    expect(ru('capture.toast.memory.saved', { n: 1 })).toBe('Запомнено 1 поле');
    expect(ru('capture.toast.memory.saved', { n: 2 })).toBe('Запомнено 2 поля');
    expect(ru('capture.toast.memory.saved', { n: 5 })).toBe('Запомнено 5 полей');
    expect(ru('capture.toast.memory.saved', { n: 21 })).toBe('Запомнено 21 поле');
    const pl = makeT('pl');
    expect(pl('candidate.picker.hitCountLabel', { n: 1 })).toBe('1 trafienie');
    expect(pl('candidate.picker.hitCountLabel', { n: 3 })).toBe('3 trafienia');
    expect(pl('candidate.picker.hitCountLabel', { n: 12 })).toBe('12 trafień');
  });

  it('handles the Arabic dual', () => {
    const ar = makeT('ar');
    expect(ar('time.daysAgo', { n: 1 })).toContain('يوم');
    expect(ar('time.daysAgo', { n: 2 })).toContain('يومين');
    expect(ar('time.daysAgo', { n: 7 })).toContain('أيام');
  });

  it('inflects the strings that name what the number counts', () => {
    // These three carry the count inside a sentence, not as a bare number, so
    // a single plural-only form is wrong on screen: 「the 1 fields you filled」.
    const en = makeT('en');
    expect(en('resume.delete.body', { name: 'A', filled: 1 })).toContain('the 1 field you filled in');
    expect(en('resume.delete.body', { name: 'A', filled: 4 })).toContain('the 4 fields you filled in');
    expect(en('toolbar.unrecognized.note', { n: 1 })).toContain("1 more field isn't");
    expect(en('toolbar.unrecognized.note', { n: 3 })).toContain("3 more fields aren't");
    expect(en('savedPages.clearAll.body', { n: 1 })).toContain('1 cross-site record and');
    expect(en('savedPages.clearAll.body', { n: 9 })).toContain('9 cross-site records and');
    // Russian needs the numeral to pick its own case for the noun.
    expect(makeT('ru')('savedPages.clearAll.body', { n: 1 })).toContain('удалена 1 запись');
    expect(makeT('ru')('savedPages.clearAll.body', { n: 4 })).toContain('удалены 4 записи');
    expect(makeT('ru')('savedPages.clearAll.body', { n: 11 })).toContain('11 записей');
  });

  it('treats 0 and 1 as singular in French and Hindi', () => {
    expect(pluralIndex('fr' as Locale, 0)).toBe(0);
    expect(pluralIndex('fr' as Locale, 2)).toBe(1);
    expect(pluralIndex('hi' as Locale, 0)).toBe(0);
    expect(pluralIndex('hi' as Locale, 3)).toBe(1);
  });

  it('leaves number-neutral languages on a single form', () => {
    for (const code of ['zh_CN', 'ja', 'ko', 'th', 'vi', 'id', 'tr'] as Locale[]) {
      expect(pluralIndex(code, 1), code).toBe(0);
      expect(pluralIndex(code, 9), code).toBe(0);
      expect(makeT(code)('time.daysAgo', { n: 1 })).not.toContain('|||');
    }
  });

  it('never leaks a form separator onto screen', () => {
    // A value with more forms than the locale can address must still resolve.
    for (const code of ['en', 'ru', 'pl', 'ar', 'ja'] as Locale[]) {
      const s = makeT(code)('capture.toast.draft.saved', { n: 5 });
      expect(s, code).not.toContain('|||');
    }
  });
});
