import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { LOCALES, DEFAULT_LOCALE, type Locale } from '@/lib/i18n/core';

const LOCALES_DIR = path.join(process.cwd(), 'public', 'locales');
const readDict = (code: Locale): Record<string, string> =>
  JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, `${code}.json`), 'utf8'));

const EN = readDict(DEFAULT_LOCALE);

const placeholders = (s: string) =>
  [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(',');

const OTHERS = LOCALES.map((l) => l.code)
  .filter((code): code is Locale => code !== DEFAULT_LOCALE)
  .map((code) => ({ code, dict: readDict(code) }));

describe('translation dictionaries', () => {
  const enKeys = Object.keys(EN).sort();

  it('covers every locale in LOCALES with a real dictionary', () => {
    expect(LOCALES.length).toBe(18);
    for (const { code, dict } of OTHERS) {
      expect(Object.keys(dict).length, `${code} is empty`).toBeGreaterThan(0);
    }
    expect(enKeys.length).toBeGreaterThan(200);
  });

  it.each(LOCALES)('$code offers both document import and backup restore during setup', ({ code }) => {
    const dict = readDict(code);
    for (const key of ['popup.dropHint', 'dashboard.import.hint', 'import.error.format']) {
      expect(dict[key], key).toMatch(/JSON/i);
      expect(dict[key], key).toMatch(/PDF/i);
      expect(dict[key], key).toMatch(/Word/i);
    }
  });

  it.each(OTHERS)('$code defines exactly the same keys as en', ({ code, dict }) => {
    expect(Object.keys(dict).sort(), `${code} key set`).toEqual(enKeys);
  });

  it.each(OTHERS)('$code has no empty value', ({ code, dict }) => {
    const empty = enKeys.filter((k) => !dict[k].trim());
    expect(empty, `${code} has blank values`).toEqual([]);
  });

  it.each(OTHERS)('$code leaves no {placeholder} untranslated', ({ code, dict }) => {
    const mismatched = enKeys.filter((k) => placeholders(dict[k]) !== placeholders(EN[k]));
    expect(mismatched, `${code} placeholder drift`).toEqual([]);
  });
});
