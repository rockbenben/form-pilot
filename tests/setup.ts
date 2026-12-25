import fs from 'node:fs';
import path from 'node:path';
import { beforeEach } from 'vitest';
import { LOCALES, registerLocaleMessages } from '@/lib/i18n/core';

// Pre-register all 18 locale JSON dictionaries synchronously for unit tests.
// Production bundles fetch only the single active locale JSON on demand.
const localesDir = path.join(process.cwd(), 'public', 'locales');
for (const { code } of LOCALES) {
  const file = path.join(localesDir, `${code}.json`);
  if (fs.existsSync(file)) {
    registerLocaleMessages(code, JSON.parse(fs.readFileSync(file, 'utf8')));
  }
}

const store: Record<string, unknown> = {};

const mockStorage = {
  local: {
    get: async (keys: string | string[]) => {
      const keyList = typeof keys === 'string' ? [keys] : keys;
      const result: Record<string, unknown> = {};
      for (const k of keyList) {
        if (k in store) result[k] = store[k];
      }
      return result;
    },
    set: async (items: Record<string, unknown>) => {
      Object.assign(store, items);
    },
    remove: async (keys: string | string[]) => {
      const keyList = typeof keys === 'string' ? [keys] : keys;
      for (const k of keyList) delete store[k];
    },
    clear: async () => {
      for (const k of Object.keys(store)) delete store[k];
    },
  },
};

const sessionStore: Record<string, unknown> = {};

const mockSessionStorage = {
  get: async (keys: string | string[]) => {
    const keyList = typeof keys === 'string' ? [keys] : keys;
    const result: Record<string, unknown> = {};
    for (const k of keyList) {
      if (k in sessionStore) result[k] = sessionStore[k];
    }
    return result;
  },
  set: async (items: Record<string, unknown>) => {
    Object.assign(sessionStore, items);
  },
};

Object.defineProperty(globalThis, 'chrome', {
  value: { storage: { ...mockStorage, session: mockSessionStorage }, runtime: { id: 'test' } },
  writable: true,
});

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  for (const k of Object.keys(sessionStore)) delete sessionStore[k];
});
