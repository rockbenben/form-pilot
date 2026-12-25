import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SavedPagesSection from '@/components/popup/sections/SavedPages';
import SectionErrorBoundary from '@/components/popup/SectionErrorBoundary';
import { I18nContext, makeT } from '@/lib/i18n';
import { getFormEntry, saveFormEntries } from '@/lib/storage/candidate-store';
import { savePageMemory } from '@/lib/storage/page-memory-store';

const t = makeT('en');
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(chrome, {
    tabs: {
      query: vi.fn().mockResolvedValue([]),
      sendMessage: vi.fn().mockResolvedValue(null),
    },
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderSavedPages() {
  return act(async () => {
    root.render(
      <I18nContext.Provider value={{ locale: 'en', setLocale: () => {}, t }}>
        <SectionErrorBoundary
          resetKey="savedPages"
          fallbackTitle="SECTION_CRASHED"
          fallbackHint="CRASH_HINT"
          t={t}
        >
          <SavedPagesSection />
        </SectionErrorBoundary>
      </I18nContext.Provider>,
    );
  });
}

function typeSearch(value: string) {
  const input = host.querySelector<HTMLInputElement>('input[type="search"]');
  expect(input).not.toBeNull();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input!.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('SavedPagesSection', () => {
  it('renders legacy formEntries and corrupted drafts/pageMemory without crashing and survives search', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const now = Date.now();
    await chrome.storage.local.set({
      'formpilot:formEntries': {
        'sig-legacy': {
          signature: 'sig-legacy',
          kind: 'text',
          value: 'migrated-answer@example.com',
          label: 'Work Email',
          lastUrl: 'https://jobs.example.com/apply',
          updatedAt: now,
          hitCount: 3,
        },
      },
      'formpilot:drafts': {
        'https://broken-null.example.com/': null,
        'https://missing-fields.example.com/': {
          url: 'https://missing-fields.example.com/',
          savedAt: now,
        },
      },
      'formpilot:pageMemory': {
        'https://non-array.example.com/': 'corrupted',
        'https://has-null-item.example.com/': [null, { signature: 'q1', index: 0, kind: 'text', value: 'ok', updatedAt: now }],
      },
    });

    await renderSavedPages();

    expect(host.textContent).not.toContain('SECTION_CRASHED');
    expect(host.textContent).toContain('Work Email');
    expect(host.textContent).toContain('migrated-answer@example.com');

    await act(async () => {
      typeSearch('migrated-answer');
    });

    expect(host.textContent).not.toContain('SECTION_CRASHED');
    expect(host.textContent).toContain('migrated-answer@example.com');

    const tabs = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    await act(async () => {
      tabs[1].click();
    });
    expect(host.textContent).not.toContain('SECTION_CRASHED');
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('deleting a page with pageMemory and clicking Undo preserves formEntries label and survives search', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pageUrl = 'https://jobs.example.com/role/1';

    await saveFormEntries(
      [{
        selector: '#why',
        index: 0,
        kind: 'textarea',
        value: 'Built distributed systems',
        signature: 'why-us',
        label: 'Why do you want to join?',
      }],
      pageUrl,
    );
    await savePageMemory(pageUrl, [
      {
        selector: '#why',
        index: 0,
        kind: 'textarea',
        value: 'Built distributed systems',
        signature: 'why-us',
        label: 'Why do you want to join?',
      },
    ]);

    await renderSavedPages();

    const tabs = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    await act(async () => {
      tabs[1].click();
    });

    const deleteBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === t('savedPages.action.delete'),
    );
    expect(deleteBtn).toBeDefined();
    await act(async () => {
      deleteBtn!.click();
    });

    const undoBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === t('dialog.undo'),
    );
    expect(undoBtn).toBeDefined();
    await act(async () => {
      undoBtn!.click();
    });

    const entry = await getFormEntry('why-us');
    expect(entry?.label).toBe('Why do you want to join?');

    const tabsAfter = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    await act(async () => {
      tabsAfter[0].click();
    });
    await act(async () => {
      typeSearch('join');
    });

    expect(host.textContent).not.toContain('SECTION_CRASHED');
    expect(host.textContent).toContain('Why do you want to join?');
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
