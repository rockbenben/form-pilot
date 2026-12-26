import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import ArraySection from '@/components/popup/ArraySection';
import { I18nContext } from '@/lib/i18n';

type Entry = { company: string };

let host: HTMLDivElement;
let root: Root;

const t = (key: string, vars?: Record<string, string | number>) => {
  const table: Record<string, string> = {
    'array.add': '+ 添加',
    'array.delete': '删除此项',
    'array.deleted': `已删除「${vars?.name ?? ''}」`,
    'dialog.undo': '撤销',
  };
  return table[key] ?? key;
};

// A stateful parent, like the dashboard: ArraySection is fed fresh `items`
// after every update, so an undo splice operates on the list as it now stands.
function Harness({ initial, onList }: { initial: Entry[]; onList: (next: Entry[]) => void }) {
  const [items, setItems] = React.useState<Entry[]>(initial);
  return React.createElement(ArraySection<Entry>, {
    items,
    onUpdate: (next) => { setItems(next); onList(next); },
    createEmpty: () => ({ company: '' }),
    getTitle: (x) => x.company,
    renderItem: () => <><input /><textarea /></>,
  });
}

function render(node: React.ReactElement) {
  act(() => {
    root.render(
      React.createElement(I18nContext.Provider, { value: { locale: 'zh_CN', setLocale: () => {}, t } }, node),
    );
  });
}

const headers = () => [...host.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')];
const deleteButtons = () =>
  [...host.querySelectorAll('button')].filter((b) => (b.getAttribute('aria-label') || '').startsWith('删除此项'));

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

describe('ArraySection', () => {
  it('focuses the first field only when the user adds a card', () => {
    render(<Harness initial={[{ company: '字节' }]} onList={() => {}} />);
    expect(document.activeElement).not.toBe(host.querySelector('input'));
    const add = [...host.querySelectorAll('button')].find(b => b.textContent.includes('添加'))!;
    act(() => add.click());
    expect(headers()[1].getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(host.querySelector('input'));

    const previous = headers()[0];
    previous.focus();
    act(() => previous.click());
    expect(document.activeElement).toBe(previous);
  });

  // The header row used to be a `div` with an onClick: it joined no Tab order
  // and said nothing about being open, so the whole accordion was mouse-only.
  it('exposes each card header as a button that announces its expanded state', () => {
    render(React.createElement(Harness, { initial: [{ company: '字节' }, { company: '携程' }], onList: () => {} }));
    const hs = headers();
    expect(hs).toHaveLength(2);
    expect(hs.map((h) => h.getAttribute('aria-expanded'))).toEqual(['true', 'false']);
    expect(hs[0].tagName).toBe('BUTTON');
    // Nothing may drive the accordion off a bare clickable div.
    const divClicks = [...host.querySelectorAll('div')].filter((d) => d.getAttribute('class')?.includes('cursor-pointer'));
    expect(divClicks).toHaveLength(0);
  });

  it('toggles a collapsed card with a click and keeps the other one closed', () => {
    render(React.createElement(Harness, { initial: [{ company: '字节' }, { company: '携程' }], onList: () => {} }));
    act(() => headers()[1].click());
    expect(headers().map((h) => h.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
  });

  it('deletes by undo, not by an unreadable confirm state', () => {
    let last: Entry[] = [];
    render(React.createElement(Harness, { initial: [{ company: '字节' }, { company: '携程' }], onList: (next: Entry[]) => { last = next; } }));
    act(() => deleteButtons()[0].click());
    expect(last).toEqual([{ company: '携程' }]);
    expect(host.textContent).toContain('已删除「字节」');

    const undo = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent.trim() === '撤销');
    expect(undo, 'the undo affordance must name itself').toBeTruthy();
    act(() => undo!.click());
    expect(last).toEqual([{ company: '字节' }, { company: '携程' }]);
    expect(host.textContent).not.toContain('撤销');
  });

  it('names the delete control with the entry it removes', () => {
    render(React.createElement(Harness, { initial: [{ company: '字节' }], onList: () => {} }));
    expect(deleteButtons()[0].getAttribute('aria-label')).toBe('删除此项：字节');
    // A bare 「×」 as the whole accessible name is what this shipped with.
    expect(deleteButtons()[0].textContent).not.toBe('×');
  });
});
