export const LOCALES = [
  { code: 'en', name: 'English' },
  { code: 'zh_CN', name: '简体中文' },
  { code: 'zh_TW', name: '繁體中文' },
  { code: 'ja', name: '日本語' },
  { code: 'ko', name: '한국어' },
  { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'es', name: 'Español' },
  { code: 'pt_BR', name: 'Português (Brasil)' },
  { code: 'it', name: 'Italiano' },
  { code: 'fr', name: 'Français' },
  { code: 'de', name: 'Deutsch' },
  { code: 'pl', name: 'Polski' },
  { code: 'ru', name: 'Русский' },
  { code: 'tr', name: 'Türkçe' },
  { code: 'vi', name: 'Tiếng Việt' },
  { code: 'ar', name: 'العربية' },
  { code: 'hi', name: 'हिन्दी' },
  { code: 'th', name: 'ไทย' },
] as const;

export type Locale = (typeof LOCALES)[number]['code'];
export type Messages = Record<string, string>;
export type TranslateFn = (key: string, vars?: Record<string, string | number>) => string;

export const DEFAULT_LOCALE: Locale = 'en';
export const RTL_LOCALES: readonly Locale[] = ['ar'];

const loadedMessages = new Map<Locale, Messages>();
const inflightLoads = new Map<Locale, Promise<Messages>>();

export function registerLocaleMessages(locale: Locale, messages: Messages): void {
  loadedMessages.set(locale, messages);
}

export function getLoadedMessages(locale: Locale): Messages | undefined {
  return loadedMessages.get(locale);
}

/** Lazy-load exactly one active locale JSON from extension assets and cache it. */
export async function loadLocale(locale: Locale): Promise<Messages> {
  const cached = loadedMessages.get(locale);
  if (cached) return cached;
  const pending = inflightLoads.get(locale);
  if (pending) return pending;

  const task = (async (): Promise<Messages> => {
    try {
      const url =
        typeof chrome !== 'undefined' && typeof chrome.runtime?.getURL === 'function'
          ? chrome.runtime.getURL(`locales/${locale}.json`)
          : `/locales/${locale}.json`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const dict = (await res.json()) as Messages;
      loadedMessages.set(locale, dict);
      return dict;
    } catch {
      return loadedMessages.get(DEFAULT_LOCALE) ?? {};
    } finally {
      inflightLoads.delete(locale);
    }
  })();

  inflightLoads.set(locale, task);
  return task;
}

export function isRtl(locale: Locale): boolean {
  return RTL_LOCALES.includes(locale);
}

export function arrow(locale: Locale): string {
  return isRtl(locale) ? '←' : '→';
}

const PLURAL_COUNT_VARS = ['n', 'count', 'filled', 'total', 'm'] as const;

export function pluralIndex(locale: Locale, n: number): number {
  const i = Math.abs(Math.trunc(n));
  const mod10 = i % 10;
  const mod100 = i % 100;
  switch (locale) {
    case 'zh_CN': case 'zh_TW': case 'ja': case 'ko': case 'th': case 'vi': case 'id': case 'tr':
      return 0;
    case 'fr':
    case 'hi':
      return i === 0 || i === 1 ? 0 : 1;
    case 'ru':
      if (mod10 === 1 && mod100 !== 11) return 0;
      if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return 1;
      return 2;
    case 'pl':
      if (i === 1) return 0;
      if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return 1;
      return 2;
    case 'ar':
      if (i === 1) return 0;
      if (i === 2) return 1;
      return 2;
    default:
      return i === 1 ? 0 : 1;
  }
}

export function resolveMessage(
  raw: string,
  locale: Locale,
  vars?: Record<string, string | number>,
): string {
  let out = raw;
  if (out.includes('|||')) {
    const forms = out.split('|||');
    const countVar = PLURAL_COUNT_VARS.find(
      (k) => typeof vars?.[k] === 'number' || typeof vars?.[k] === 'string',
    );
    const n = countVar ? Number(vars?.[countVar]) : NaN;
    const idx = Number.isFinite(n) ? pluralIndex(locale, n) : 0;
    out = forms[Math.min(idx, forms.length - 1)];
  }
  if (vars) {
    for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
  }
  return out;
}

const LOCALE_CODES = new Set<string>(LOCALES.map((l) => l.code));

export function canonLocale(tag: string): string {
  return tag.replace(/_/g, '-').toLowerCase();
}

const BY_CANON = new Map<string, Locale>(LOCALES.map((l) => [canonLocale(l.code), l.code]));
const BY_BASE = new Map<string, Locale>(LOCALES.map((l) => [canonLocale(l.code).split('-')[0], l.code]));

export function localeForTag(tag: string): Locale | null {
  const canon = canonLocale(tag);
  if (!canon) return null;
  const exact = BY_CANON.get(canon);
  if (exact) return exact;
  if (/^zh-(hk|mo|hant)\b/.test(canon)) return 'zh_TW';
  const base = canon.split('-')[0];
  if (base === 'zh') return 'zh_CN';
  return BY_BASE.get(base) ?? null;
}

export function detectDefaultLocale(): Locale {
  try {
    const ui = chrome?.i18n?.getUILanguage?.() ?? '';
    return localeForTag(ui) ?? DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function resolveLocale(stored: unknown): Locale {
  if (typeof stored === 'string') {
    if (stored === 'zh') return 'zh_CN';
    if (LOCALE_CODES.has(stored)) return stored as Locale;
    const byTag = localeForTag(stored);
    if (byTag) return byTag;
  }
  return detectDefaultLocale();
}

export function applyElementDirection(el: HTMLElement, locale: Locale): void {
  el.dir = isRtl(locale) ? 'rtl' : 'ltr';
}

export function makeT(locale: Locale, messages?: Messages): TranslateFn {
  return (key, vars) => {
    const dict = messages ?? loadedMessages.get(locale) ?? loadedMessages.get(DEFAULT_LOCALE);
    return resolveMessage(dict?.[key] ?? key, locale, vars);
  };
}

export async function loadT(locale: Locale): Promise<TranslateFn> {
  const dict = await loadLocale(locale);
  return makeT(locale, dict);
}
