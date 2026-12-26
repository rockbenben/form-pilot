import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TagListField } from '@/components/popup/FormField';
import { I18nContext, makeT } from '@/lib/i18n';

const t = makeT('en');
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function setInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function renderControlled(initial: string[] = []) {
  const history: string[][] = [];
  function Harness() {
    const [tags, setTags] = useState(initial);
    return (
      <I18nContext.Provider value={{ locale: 'en', setLocale: () => {}, t }}>
        <TagListField
          label="Tech Stack"
          tags={tags}
          onChange={(next) => {
            history.push(next);
            setTags(next);
          }}
        />
      </I18nContext.Provider>
    );
  }
  act(() => root.render(<Harness />));
  return {
    history,
    input: () => host.querySelector<HTMLInputElement>('input[type="text"]')!,
  };
}

describe('TagListField', () => {
  it('commits a typed tag on blur', () => {
    const { history, input } = renderControlled([]);
    act(() => {
      input().focus();
      setInputValue(input(), 'GraphQL');
    });
    act(() => {
      input().blur();
    });
    expect(history).toEqual([['GraphQL']]);
    expect(input().value).toBe('');
  });

  it('splits pasted delimited text immediately and deduplicates', () => {
    const { history, input } = renderControlled([]);
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: { getData: () => 'React, TypeScript、Node.js，React' },
    });

    act(() => {
      input().dispatchEvent(pasteEvent);
    });

    expect(pasteEvent.defaultPrevented).toBe(true);
    expect(history).toEqual([['React', 'TypeScript', 'Node.js']]);
    expect(input().value).toBe('');
  });

  it('combines existing input text with pasted delimited tags and skips existing tags', () => {
    const { history, input } = renderControlled(['React']);
    act(() => setInputValue(input(), 'Vue'));
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: { getData: () => 'React; Svelte\nVue' },
    });

    act(() => {
      input().dispatchEvent(pasteEvent);
    });

    expect(history).toEqual([['React', 'Vue', 'Svelte']]);
    expect(input().value).toBe('');
  });
});
