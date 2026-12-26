import { createContext, createElement, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';
import {
  DEFAULT_LOCALE,
  isRtl,
  loadT,
  resolveLocale,
  type Locale,
  type TranslateFn,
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
  t: TranslateFn;
}

export const I18nContext = createContext<I18nContextType>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: (key) => key,
});

export function useI18n() {
  return useContext(I18nContext);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [requested, setRequested] = useState<Locale | null>(null);
  const [ready, setReady] = useState<{ locale: Locale; t: TranslateFn } | null>(null);

  useEffect(() => {
    let live = true;
    async function load() {
      let locale = requested;
      if (!locale) {
        const stored = await chrome.storage.local.get('formpilot:locale').catch(() => null);
        locale = resolveLocale(stored?.['formpilot:locale']);
      }
      const t = await loadT(locale);
      if (!live) return;
      applyDocumentLocale(locale);
      setReady({ locale, t });
    }
    void load();
    return () => { live = false; };
  }, [requested]);

  const setLocale = useCallback((locale: Locale) => {
    setRequested(locale);
    void chrome.storage.local.set({ 'formpilot:locale': locale }).catch((error) => {
      console.error('Failed to save locale:', error);
    });
  }, []);

  if (!ready) return null;
  return createElement(I18nContext.Provider, { value: { ...ready, setLocale } }, children);
}
