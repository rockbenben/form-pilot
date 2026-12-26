import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createToolbarView, type MountedToolbar } from '@/components/toolbar/mount';

const t = (key: string, vars?: Record<string, string | number>) => {
  const table: Record<string, string> = {
    'capsule.restoreDraft': `恢复草稿 · ${vars?.n ?? 0} 项`,
    'capsule.more': '更多操作',
    'capsule.restoreOnly': '仅恢复草稿',
    'capsule.refill': '按简历重填',
    'capsule.deleteDraft': '删除草稿',
    'capsule.dismissed': '已收起',
    'capsule.filledCount': `已填 ${vars?.n ?? 0} 项`,
    'capsule.needsAttention': `${vars?.n ?? 0} 项待处理`,
    'capture.badge.restored': `已恢复 ${vars?.filled}/${vars?.total} 个字段`,
    'capture.badge.restored.none': '这一页的字段和草稿对不上，草稿还在',
    'toolbar.chooseAnswers': `选择答案 (${vars?.n})`,
    'toolbar.manualReview': `检查并保存 (${vars?.n})`,
    'toolbar.fill': '一键填写',
    'toolbar.close': '关闭',
    'toolbar.close.thisSite': '本站不再显示',
    'dialog.undo': '撤销',
  };
  return table[key] ?? key;
};

let host: HTMLDivElement;
let view: MountedToolbar | null = null;

const text = () => host.textContent || '';
const buttonNamed = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === name);

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  view?.unmount();
  view = null;
  host.remove();
});

const baseProps = {
  initialPosition: { x: 16, y: 80 },
  initialDraftCount: 9,
  onPositionSave: vi.fn(),
  onFill: vi.fn().mockResolvedValue({ items: [], filled: 0, uncertain: 0, empty: 0, unrecognized: 0 }),
  onRestoreDraftOnly: vi.fn().mockResolvedValue({ filled: 8, total: 9 }),
  onDeleteDraft: vi.fn().mockResolvedValue(undefined),
  onRemember: vi.fn().mockResolvedValue({ ok: true, msg: 'Saved' }),
  onSyncProfile: vi.fn().mockResolvedValue({ ok: true, msg: 'Synced' }),
  onHidePage: vi.fn(),
  onNeverSite: vi.fn(),
  t,
};

describe('unified capsule draft restore and receipt', () => {
  it('keeps candidate selection separate from saving edits and restoring a draft', () => {
    const onChoose = vi.fn();
    view = createToolbarView(host, { ...baseProps, onChoose, onRestoreDraft: vi.fn() });
    view.setDirty(true, 1);
    view.setChoices(2);
    buttonNamed('选择答案 (2)')!.click();
    expect(onChoose).toHaveBeenCalledOnce();
    view.setChoices(0);
    expect(text()).not.toContain('选择答案');
    expect(buttonNamed('检查并保存 (1)')).toBeTruthy();
    expect(buttonNamed('恢复草稿 · 9 项')).toBeTruthy();
  });

  it('offers edit review alongside a draft and keeps the selection available after cancel', async () => {
    const onRemember = vi.fn().mockResolvedValue({ ok: false, msg: '' });
    view = createToolbarView(host, { ...baseProps, onRemember, onRestoreDraft: vi.fn() });
    view.setDirty(true, 2);
    buttonNamed('检查并保存 (2)')!.click();
    await Promise.resolve();
    expect(onRemember).toHaveBeenCalledTimes(1);
    expect(buttonNamed('检查并保存 (2)')?.disabled).toBe(false);
    expect(buttonNamed('恢复草稿 · 9 项')).toBeTruthy();
    view.setDirty(false);
    expect(text()).not.toContain('检查并保存');
  });

  it('stays on screen after the draft restore receipt instead of timing out', async () => {
    vi.useFakeTimers();
    try {
      view = createToolbarView(host, {
        ...baseProps,
        onRestoreDraft: async () => ({ filled: 8, total: 9 }),
      });

      buttonNamed('恢复草稿 · 9 项')?.click();
      await vi.advanceTimersByTimeAsync(10);
      expect(text()).toContain('已恢复 8/9');

      await vi.advanceTimersByTimeAsync(3000);
      expect(host.querySelector('.fp-toast'), 'receipt vanished on a timer').toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says nothing came back when nothing came back and offers 1-click draft deletion', async () => {
    const onDeleteDraft = vi.fn().mockResolvedValue(undefined);
    view = createToolbarView(host, {
      ...baseProps,
      onRestoreDraft: async () => ({ filled: 0, total: 9 }),
      onDeleteDraft,
    });

    buttonNamed('恢复草稿 · 9 项')?.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(text()).toContain('对不上');
    expect(text()).not.toContain('已恢复 0/9');
    const delBtn = buttonNamed('删除草稿');
    expect(delBtn).toBeTruthy();
    delBtn?.click();
    expect(onDeleteDraft).toHaveBeenCalledTimes(1);
  });

  it('hides in one click and offers undo plus never-on-site', () => {
    const onNeverSite = vi.fn();
    view = createToolbarView(host, {
      ...baseProps,
      onRestoreDraft: async () => ({ filled: 8, total: 9 }),
      onNeverSite,
    });

    const closeBtn = host.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!;
    closeBtn.click();
    expect(text()).toContain('已收起');
    expect(buttonNamed('撤销')).toBeTruthy();
    buttonNamed('本站不再显示')?.click();
    expect(onNeverSite).toHaveBeenCalledTimes(1);
  });

  it('does not auto-pop ResultBubble on a clean fill with zero attention items', async () => {
    view = createToolbarView(host, {
      ...baseProps,
      initialDraftCount: null,
      onRestoreDraft: async () => ({ filled: 0, total: 0 }),
      onFill: async () => ({ items: [], filled: 12, uncertain: 0, empty: 0, unrecognized: 2 }),
    });

    buttonNamed('一键填写')?.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(text()).toContain('已填 12 项');
    expect(host.querySelector('.fp-bubble')).toBeNull();
  });

  it('lets the user reach the last missing field, then reopen or dismiss the review', () => {
    view = createToolbarView(host, {
      ...baseProps,
      initialDraftCount: null,
      onRestoreDraft: async () => ({ filled: 0, total: 0 }),
    });
    const fields = Array.from({ length: 9 }, () => document.createElement('input'));
    host.append(...fields);
    view.setFillResult({
      filled: 0, uncertain: 0, empty: fields.length, unrecognized: 0,
      items: fields.map((element, i) => ({
        element, label: `School ${i + 1}`, resumePath: `education.${i}.school`,
        status: 'empty', confidence: 1, source: 'heuristic',
      })),
    });
    expect(buttonNamed('School 9')).toBeTruthy();
    buttonNamed('School 9')!.click();
    expect(document.activeElement).toBe(fields[8]);
    expect(buttonNamed('School 1')).toBeUndefined();
    view.setDirty(true);
    const toggle = buttonNamed('0/9 · 9 项待处理')!;
    toggle.focus();
    view.setDirty(true);
    expect(document.activeElement).toBe(toggle);
    toggle.click();
    const item = buttonNamed('School 9')!;
    item.focus();
    item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(buttonNamed('School 9')).toBeUndefined();
    expect(document.activeElement).toBe(buttonNamed('0/9 · 9 项待处理'));
  });
});
