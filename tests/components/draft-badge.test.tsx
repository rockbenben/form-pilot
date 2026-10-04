import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import DraftBadge from '@/components/capture/DraftBadge';
import type { DraftSnapshot } from '@/lib/capture/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = (key: string, vars?: Record<string, string | number>) => {
  const table: Record<string, string> = {
    'capture.badge.detected': `发现 ${vars?.n} 个字段的草稿`,
    'capture.badge.restored': `已恢复 ${vars?.filled}/${vars?.total} 个字段`,
    'capture.badge.restored.none': `这一页的字段和草稿对不上，草稿还在`,
    'capture.badge.restore': '恢复',
    'capture.badge.restoreAndFill': '恢复并继续填充',
    'capture.badge.ignore': '忽略',
    'capture.badge.delete': '删除',
    'resume.delete.confirm': '确定删除这份草稿？',
    'dialog.cancel': '取消',
    'toolbar.close': '关闭',
  };
  return table[key] ?? key;
};

const snapshot = {
  url: 'https://example.com/apply',
  savedAt: Date.now(),
  fields: Array.from({ length: 9 }, (_, i) => ({
    id: `f${i}`, signature: `s${i}`, kind: 'text' as const, selector: 'input',
    label: `字段${i}`, value: `值${i}`, index: 0,
  })),
} as DraftSnapshot;

let host: HTMLDivElement;
let root: Root;

const text = () => host.textContent || '';
const buttonNamed = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === name);

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/**
 * Restoring a draft used to be reachable from exactly one card, and that card
 * closed itself 2.5 seconds after the click that produced the receipt.
 */
describe('the draft card after it has done its job', () => {
  it('stays on screen after the receipt instead of timing out', async () => {
    const onIgnore = vi.fn();
    act(() => root.render(
      <DraftBadge snapshot={snapshot} t={t} onIgnore={onIgnore} onDelete={vi.fn()}
        onRestore={async () => ({ filled: 8, total: 9 })}
        onRestoreAndFill={async () => ({ filled: 8, total: 9 })} />,
    ));

    await act(async () => { buttonNamed('恢复')?.click(); });
    expect(text()).toContain('已恢复 8/9');

    // A real wait, past the 2500ms this card used to close itself on. Fake
    // timers cannot stand in: a timer created before they were installed is a
    // real timer, and advancing them proves nothing — which is exactly how the
    // old auto-dismiss passed a test written this way.
    await act(async () => { await new Promise((r) => setTimeout(r, 2800)); });

    expect(host.querySelector('.fp-bubble'), 'receipt vanished on a timer').toBeTruthy();
    expect(onIgnore, 'the card dismissed itself on the user’s behalf').not.toHaveBeenCalled();
  });

  it('says nothing came back when nothing came back', async () => {
    act(() => root.render(
      <DraftBadge snapshot={snapshot} t={t} onIgnore={vi.fn()} onDelete={vi.fn()}
        onRestore={async () => ({ filled: 0, total: 9 })}
        onRestoreAndFill={async () => ({ filled: 0, total: 9 })} />,
    ));
    await act(async () => { buttonNamed('恢复')?.click(); });
    expect(text()).toContain('对不上');
    expect(text()).not.toContain('已恢复 0/9');
  });

  it('still closes when the user says so', async () => {
    const onIgnore = vi.fn();
    act(() => root.render(
      <DraftBadge snapshot={snapshot} t={t} onIgnore={onIgnore} onDelete={vi.fn()}
        onRestore={async () => ({ filled: 8, total: 9 })}
        onRestoreAndFill={async () => ({ filled: 8, total: 9 })} />,
    ));
    await act(async () => { buttonNamed('忽略')?.click(); });
    expect(onIgnore).toHaveBeenCalled();
    expect(host.querySelector('.fp-bubble')).toBeNull();
  });
});
