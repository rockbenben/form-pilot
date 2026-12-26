import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createToastElement, createToolbarView } from '@/components/toolbar/mount';
import { makeT } from '@/lib/i18n';

let host: HTMLDivElement;
let cleanup: (() => void) | null = null;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  cleanup?.();
  cleanup = null;
  host.remove();
  vi.useRealTimers();
});

describe('ToolbarToast timers', () => {
  it('leaves a failure up until the user dismisses it', () => {
    const onDismiss = vi.fn();
    vi.useFakeTimers();
    const t = createToastElement({
      message: 'Storage full. Clear old drafts',
      variant: 'error',
      actionLabel: 'Retry',
      onDismiss,
    });
    cleanup = t.cleanup;
    host.appendChild(t.el);
    vi.advanceTimersByTime(30_000);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Retry');
  });

  it('still fades a success', () => {
    const onDismiss = vi.fn();
    vi.useFakeTimers();
    const t = createToastElement({
      message: 'Saved 9 fields',
      variant: 'success',
      onDismiss,
    });
    cleanup = t.cleanup;
    host.appendChild(t.el);
    vi.advanceTimersByTime(4100);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('honours an explicit timeout for non-error variants', () => {
    const onDismiss = vi.fn();
    vi.useFakeTimers();
    const t = createToastElement({
      message: 'Quick note',
      variant: 'info',
      timeoutMs: 500,
      onDismiss,
    });
    cleanup = t.cleanup;
    host.appendChild(t.el);
    vi.advanceTimersByTime(400);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('ToolbarView remember toast persistence', () => {
  const t = makeT('en');

  function mountView(onRemember: () => Promise<{ ok: boolean; msg: string; canSyncProfile?: boolean }>) {
    const onSyncProfile = vi.fn().mockResolvedValue({ ok: true, msg: 'Synced to profile' });
    const onUndoFill = vi.fn();
    const view = createToolbarView(host, {
      t,
      onUndoFill,
      initialPosition: { x: 20, y: 20 },
      onPositionSave: () => {},
      onFill: async () => ({ filled: 0, uncertain: 0, empty: 0, unrecognized: 0, items: [] }),
      onRestoreDraft: async () => ({ filled: 0, total: 0 }),
      onRestoreDraftOnly: async () => ({ filled: 0, total: 0 }),
      onDeleteDraft: async () => {},
      onRemember,
      onSyncProfile,
      onHidePage: () => {},
      onNeverSite: () => {},
    });
    cleanup = () => view.unmount();
    view.setDirty(true);
    return { view, onSyncProfile, onUndoFill };
  }

  it('shows one undo action across toolbar states and ignores page-script clicks', () => {
    const { view, onUndoFill } = mountView(vi.fn());
    const buttons = () => host.querySelectorAll<HTMLButtonElement>('.fp-toolbar .fp-undo-fill');
    expect(buttons()).toHaveLength(0);
    view.setUndoCount(2);
    expect(buttons()).toHaveLength(1);
    expect(buttons()[0].getAttribute('aria-label')).toBe(t('inline.undo', { n: 2 }));
    view.setFillResult({ filled: 2, uncertain: 0, empty: 0, unrecognized: 0, items: [] });
    view.setUndoCount(1);
    expect(buttons()).toHaveLength(1);
    expect(buttons()[0].title).toBe(t('inline.undo', { n: 1 }));
    buttons()[0].click();
    expect(onUndoFill).not.toHaveBeenCalled();
    view.setUndoCount(0);
    expect(buttons()).toHaveLength(0);
  });

  it('keeps the remember toast visible past 30s when canSyncProfile is true until dismissed or synced', async () => {
    vi.useFakeTimers();
    const { onSyncProfile } = mountView(async () => ({
      ok: true,
      msg: 'Remembered 3 fields',
      canSyncProfile: true,
    }));

    const rememberBtn = [...host.querySelectorAll('button')].find(
      (b) => b.textContent?.includes(t('capsule.remember')),
    )!;
    rememberBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(host.textContent).toContain('Remembered 3 fields');
    expect(host.textContent).toContain(t('capsule.syncProfile'));

    vi.advanceTimersByTime(35_000);
    expect(host.textContent).toContain('Remembered 3 fields');

    const syncBtn = [...host.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === t('capsule.syncProfile'),
    )!;
    syncBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(onSyncProfile).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Synced to profile');
  });

  it('auto-dismisses the remember toast after 4s when canSyncProfile is false', async () => {
    vi.useFakeTimers();
    mountView(async () => ({
      ok: true,
      msg: 'Remembered 2 fields',
      canSyncProfile: false,
    }));

    const rememberBtn = [...host.querySelectorAll('button')].find(
      (b) => b.textContent?.includes(t('capsule.remember')),
    )!;
    rememberBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(host.textContent).toContain('Remembered 2 fields');

    vi.advanceTimersByTime(4100);
    expect(host.textContent).not.toContain('Remembered 2 fields');
  });
});
