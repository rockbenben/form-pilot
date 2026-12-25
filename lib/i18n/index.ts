import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import {
  DEFAULT_LOCALE,
  detectDefaultLocale,
  getLoadedMessages,
  isRtl,
  loadLocale,
  resolveLocale,
  resolveMessage,
  type Locale,
  type Messages,
} from './core';

export * from './core';

function applyDocumentLocale(locale: Locale): void {
  try {
    document.documentElement.lang = locale.replace('_', '-');
    document.documentElement.dir = isRtl(locale) ? 'rtl' : 'ltr';
  } catch {
    /* no document */
  }
}

interface I18nContextType {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

export const I18nContext = createContext<I18nContextType>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: (key) => key,
});

export function useI18n() {
  return useContext(I18nContext);
}

export function useI18nProvider(): I18nContextType {
  const [locale, setLocaleState] = useState<Locale>(() => detectDefaultLocale());
  const [dict, setDict] = useState<Messages>(() => getLoadedMessages(detectDefaultLocale()) ?? {});

  useEffect(() => {
    let live = true;
    chrome.storage.local.get('formpilot:locale').then(async (result) => {
      const resolved = resolveLocale(result['formpilot:locale']);
      const loaded = await loadLocale(resolved);
      if (!live) return;
      setLocaleState(resolved);
      setDict(loaded);
    });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    applyDocumentLocale(locale);
    const cached = getLoadedMessages(locale);
    if (cached) {
      setDict(cached);
      return;
    }
    let live = true;
    loadLocale(locale).then((loaded) => {
      if (live) setDict(loaded);
    });
    return () => { live = false; };
  }, [locale]);

  const setLocale = useCallback((newLocale: Locale) => {
    setLocaleState(newLocale);
    chrome.storage.local.set({ 'formpilot:locale': newLocale });
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>): string =>
      resolveMessage(dict[key] ?? getLoadedMessages(locale)?.[key] ?? key, locale, vars),
    [dict, locale],
  );

  return { locale, setLocale, t };
}
