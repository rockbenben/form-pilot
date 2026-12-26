import { createFormResults, initialResultState } from './form-results';
import type { ResultGroup } from '@/lib/engine/form-results';
import type { FillResult } from '@/lib/engine/adapters/types';
import { applyElementDirection, loadT, resolveLocale, type TranslateFn } from '@/lib/i18n/core';
import { ensureInjectStyles } from '@/lib/ui/inject-css';
import { restoredMessage } from '@/lib/ui/message-outcome';
import { groupReview, locateField, summarizeFill } from '@/lib/ui/fill-review';
import { STATUS_COLORS } from '@/lib/ui/field-status';
import { openDashboardSection, sectionForResumePath } from '@/lib/ui/resume-section';
import { bindMenuKeys, h, svgIcon, type DomIconName } from '@/lib/ui/dom-icons';

export interface RememberResult {
  ok: boolean;
  msg: string;
  canSyncProfile?: boolean;
  empty?: boolean;
}

export interface ToolbarController {
  setDraftCount: (count: number | null) => void;
  setChoices: (count: number) => void;
  setUndoCount: (count: number) => void;
  setPrevious: (count: number) => void;
  setProgress: (caption: string) => void;
  setReport: (count: number, reset?: boolean) => void;
  setDirty: (dirty: boolean, count?: number) => void;
  notify: (message: string, failed?: boolean) => void;
  closeResult: () => void;
  setFillResult: (result: FillResult | null) => void;
}

export interface ToolbarMountOptions {
  ctx: InstanceType<typeof ContentScriptContext>;
  initialPosition: { x: number; y: number };
  initialDraftCount?: number | null;
  onPositionSave: (pos: { x: number; y: number }) => void;
  onFill: () => Promise<FillResult>;
  onPreview?: () => Promise<boolean>;
  onRestoreDraft: () => Promise<{ filled: number; total: number }>;
  onRestoreDraftOnly: () => Promise<{ filled: number; total: number }>;
  onDeleteDraft: () => Promise<void>;
  onChoose?: () => void;
  onCheck?: () => void;
  onPrevious?: () => Promise<string | undefined>;
  onUndoFill?: (elements?: Element[], recovery?: ResultGroup[]) => Promise<string | undefined>;
  onRetry?: (elements: Element[]) => Promise<string | undefined>;
  getGroups?: () => ResultGroup[];
  onResultField?: (element: Element, edit: boolean) => void;
  onRemember: () => Promise<RememberResult>;
  onSyncProfile: () => Promise<{ ok: boolean; msg: string }>;
  onHidePage: () => void;
  onNeverSite: () => void;
}

export interface MountedToolbar extends ToolbarController {
  unmount: () => void;
}

export interface ToastOptions {
  message: string;
  variant?: 'info' | 'success' | 'warn' | 'error';
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  onDismiss: () => void;
  timeoutMs?: number;
  persist?: boolean;
  inline?: boolean;
  flipDown?: boolean;
  closeLabel?: string;
}

const VARIANT_ICON: Record<NonNullable<ToastOptions['variant']>, DomIconName> = {
  info: 'bolt', success: 'check', warn: 'warn', error: 'close',
};
const VARIANT_COLOR: Record<NonNullable<ToastOptions['variant']>, string> = {
  info: 'var(--fp-link)', success: 'var(--fp-filled)', warn: 'var(--fp-uncertain)', error: 'var(--fp-unrecognized)',
};

export function createToastElement(opts: ToastOptions): { el: HTMLElement; cleanup: () => void } {
  const variant = opts.variant ?? 'info';
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (variant !== 'error' && !opts.persist) {
    timer = setTimeout(opts.onDismiss, opts.timeoutMs ?? 4000);
  }
  const style: Partial<CSSStyleDeclaration> = opts.inline
    ? { position: 'static', maxWidth: '360px' }
    : opts.flipDown
      ? { top: '100%', insetInlineStart: '0', marginTop: '8px' }
      : { bottom: '100%', insetInlineStart: '0', marginBottom: '8px' };

  const row = h(
    'div',
    { className: 'fp-toast-row' },
    h('span', { style: { color: VARIANT_COLOR[variant], display: 'inline-flex' } }, svgIcon(VARIANT_ICON[variant], 15)),
    h('span', undefined, opts.message),
    opts.actionLabel
      ? h('button', { type: 'button', className: 'fp-btn fp-btn-text', style: { height: '22px', padding: '0 8px' }, onClick: () => (opts.onAction ?? opts.onDismiss)() }, opts.actionLabel)
      : null,
    opts.secondaryActionLabel
      ? h('button', { type: 'button', className: 'fp-btn fp-btn-text', style: { height: '22px', padding: '0 8px', color: 'var(--fp-ink-2)' }, onClick: () => opts.onSecondaryAction?.() }, opts.secondaryActionLabel)
      : null,
    opts.persist
      ? h('button', { type: 'button', className: 'fp-icon-btn', style: { width: '22px', height: '22px' }, title: opts.closeLabel, 'aria-label': opts.closeLabel, onClick: opts.onDismiss }, svgIcon('close', 13))
      : null,
  );
  const el = h('div', { className: 'fp-toast', role: 'status', style }, row);
  return { el, cleanup: () => { if (timer !== undefined) clearTimeout(timer); } };
}

export function createResultBubbleElement(opts: {
  result: FillResult;
  onClose: (reason: 'dismiss' | 'located') => void;
  onRefill?: () => void;
  t: TranslateFn;
  onOpenProfile?: (section: string) => void;
}): HTMLElement {
  const { result, onClose, onRefill, t, onOpenProfile } = opts;
  const { attentionItems } = summarizeFill(result);
  const groups = groupReview(attentionItems);
  const missing = attentionItems.find((item) => item.status === 'empty');
  const attention = attentionItems.length;
  const list = h('div', { className: 'fp-result-list', tabindex: '0' });
  for (const { status, title, items } of groups) {
    const group = h('section', undefined,
      h('div', { className: 'fp-result-heading', style: { color: STATUS_COLORS[status] } },
        svgIcon(status === 'uncertain' ? 'warn' : 'edit', 13),
        t(title),
        h('span', { style: { marginInlineStart: 'auto' } }, String(items.length)),
      ),
    );
    for (const item of items) {
      const label = h('bdi', undefined, item.label || t('toolbar.field.unknown'));
      group.append(item.canLocate
        ? h('button', {
            type: 'button', className: 'fp-result-item', title: t('bubble.locate'),
            onClick: () => { if (locateField(result.items[item.index].element)) onClose('located'); },
          }, label, h('span', { className: 'fp-result-locate', 'aria-hidden': 'true' }, svgIcon('locate', 12)))
        : h('div', { className: 'fp-result-item' }, label));
    }
    list.append(group);
  }

  const footer = (missing && onOpenProfile) || onRefill
    ? h('div', undefined,
        h('div', { className: 'fp-menu-sep', style: { margin: '10px 0 8px' } }),
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '6px' } },
          onRefill ? h('button', { type: 'button', className: 'fp-btn fp-btn-text', onClick: onRefill }, svgIcon('bolt', 13), t('popup.refill')) : null,
          missing && onOpenProfile
            ? h('button', { type: 'button', className: 'fp-btn fp-btn-primary', onClick: () => onOpenProfile(sectionForResumePath(missing.resumePath)) }, t('bubble.fix', { n: result.empty }))
            : null,
        ),
      )
    : null;

  return h('div', {
    className: 'fp-bubble', tabindex: '-1', role: 'region', 'aria-label': t('toolbar.result'),
    onKeyDown: (event) => {
      if (!(event instanceof KeyboardEvent) || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose('dismiss');
    },
  },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' } },
      h('span', { className: 'fp-bubble-title' }, attention > 0 ? t('capsule.needsAttention', { n: attention }) : t('capsule.filledCount', { n: result.filled })),
      h('button', { type: 'button', className: 'fp-icon-btn', style: { width: '22px', height: '22px' }, title: t('import.close'), 'aria-label': t('import.close'), onClick: () => onClose('dismiss') }, svgIcon('close', 14)),
    ),
    attention ? list : null,
    footer,
  );
}

export interface ToolbarViewProps extends Omit<ToolbarMountOptions, 'ctx'> {
  t: TranslateFn;
}

/** Pure DOM toolbar view — zero React, testable directly inside any container. */
export function createToolbarView(container: HTMLElement, opts: ToolbarViewProps): MountedToolbar {
  const { t } = opts;
  const pos = { ...opts.initialPosition };
  let draftCount: number | null = opts.initialDraftCount ?? null;
  let dirty = false;
  let edits = 0;
  let choices = 0;
  let undoCount = 0;
  let previous = 0;
  let progress = '';
  let reportCount = 0;
  let reportState = initialResultState();
  let filling = false;
  let saving = false;
  let fillResult: FillResult | null = null;
  let showResult = false;
  let reviewScroll = 0;
  let dismissing = false;
  let moreOpen = false;
  let confirmDelete = false;
  let toast: Omit<ToastOptions, 'onDismiss' | 'flipDown' | 'closeLabel'> | null = null;
  let cleanupRender: Array<() => void> = [];
  let destroyed = false;

  const scope = h('div', {
    className: 'fp-scope',
    style: { position: 'fixed', width: 'max-content', left: `${pos.x}px`, bottom: `${pos.y}px`, zIndex: '999999', pointerEvents: 'auto' },
  });
  container.appendChild(scope);

  const clearCleanups = () => {
    for (const fn of cleanupRender) fn();
    cleanupRender = [];
  };

  const position = () => {
    const width = document.documentElement.clientWidth || window.innerWidth;
    const height = window.innerHeight;
    scope.style.maxWidth = `${width - 16}px`;
    const barWidth = scope.offsetWidth;
    const barHeight = scope.offsetHeight;
    pos.x = Math.max(8, Math.min(pos.x, width - barWidth - 8));
    pos.y = Math.max(8, Math.min(pos.y, height - barHeight - 8));
    scope.style.left = `${pos.x}px`;
    scope.style.bottom = `${pos.y}px`;
    const bubble = scope.querySelector<HTMLElement>('.fp-bubble');
    if (!bubble) return;
    bubble.style.maxWidth = `${width - 16}px`;
    const above = height - pos.y - barHeight;
    const start = getComputedStyle(scope).direction === 'rtl' ? width - pos.x - barWidth : pos.x;
    bubble.style.insetInlineStart = `${Math.min(0, width - start - bubble.offsetWidth - 8)}px`;
    bubble.style.top = above < pos.y ? 'calc(100% + 8px)' : '';
    bubble.style.bottom = above >= pos.y ? 'calc(100% + 8px)' : '';
    bubble.style.maxHeight = `${Math.min(380, Math.max(above, pos.y) - 16)}px`;
  };
  window.addEventListener('resize', position);

  const closeResult = () => {
    if (!showResult) return;
    showResult = false;
    render();
  };

  function attentionCount(result: FillResult) {
    if (!reportCount || !opts.getGroups) return result.uncertain + result.empty;
    return opts.getGroups().reduce((count, group) => count + group.rows.filter(row =>
      row.status === 'failed' || row.status === 'uncertain' || row.status === 'empty').length, 0);
  }

  async function requestUndo(elements?: Element[], recovery?: ResultGroup[], resume = false) {
    if (!opts.onUndoFill || filling || saving || reportState.busy) return;
    const state = reportState;
    state.busy = true;
    state.message = recovery || resume ? undefined : t('inline.undoBusy');
    state.selected.clear();
    render();
    try {
      const outcome = resume ? await opts.onPrevious?.() : await opts.onUndoFill(elements, recovery);
      if (state !== reportState || destroyed) return;
      state.message = outcome;
      if (!showResult && outcome) toast = { message: outcome, variant: 'info' };
    } catch {
      state.message = t('review.unsafe');
      if (!showResult) toast = { message: state.message, variant: 'error' };
    } finally {
      state.busy = false;
      if (!destroyed) render();
    }
  }

  const doFill = async () => {
    if (filling || reportState.busy) return;
    filling = true;
    showResult = false;
    toast = null;
    moreOpen = false;
    render();
    try {
      const result = await opts.onFill();
      reviewScroll = 0;
      fillResult = result;
      draftCount = null;
      showResult = attentionCount(result) > 0;
    } catch {
      toast = { message: t('popup.fill.error'), variant: 'error' };
    } finally {
      filling = false;
      render();
    }
  };

  const doRestore = async (fn: () => Promise<{ filled: number; total: number }>) => {
    if (filling || reportState.busy) return;
    filling = true;
    moreOpen = false;
    render();
    try {
      const { filled, total } = await fn();
      draftCount = null;
      toast = filled > 0
        ? { message: restoredMessage(t, filled, total), variant: 'success', persist: true }
        : {
            message: restoredMessage(t, filled, total),
            variant: 'warn',
            persist: true,
            actionLabel: t('capsule.deleteDraft'),
            onAction: () => {
              toast = null;
              void opts.onDeleteDraft().finally(() => render());
            },
          };
    } finally {
      filling = false;
      render();
    }
  };

  const doSyncProfile = async () => {
    toast = null;
    render();
    const { ok, msg } = await opts.onSyncProfile();
    toast = {
      message: msg,
      variant: ok ? 'success' : 'error',
      actionLabel: ok ? undefined : t('dialog.retry'),
      onAction: ok ? undefined : () => { void doSyncProfile(); },
    };
    render();
  };

  const doRemember = async () => {
    if (saving) return;
    saving = true;
    showResult = false;
    render();
    try {
      const res = await opts.onRemember();
      if (!res.msg) return;
      if (res.ok) dirty = false;
      toast = {
        message: res.msg,
        variant: res.ok ? 'success' : res.empty ? 'info' : 'error',
        persist: res.ok && Boolean(res.canSyncProfile),
        actionLabel: res.ok
          ? (res.canSyncProfile ? t('capsule.syncProfile') : undefined)
          : res.empty
            ? undefined
            : t('dialog.retry'),
        onAction: res.ok
          ? (res.canSyncProfile ? () => { void doSyncProfile(); } : undefined)
          : res.empty
            ? undefined
            : () => { void doRemember(); },
      };
    } finally {
      saving = false;
      render();
    }
  };

  const render = (resetScroll = false) => {
    if (destroyed) return;
    clearCleanups();
    const oldList = scope.querySelector<HTMLElement>('.fp-result-list');
    reviewScroll = resetScroll ? 0 : oldList?.scrollTop ?? reviewScroll;
    scope.textContent = '';

    const flipDown = typeof window !== 'undefined' && pos.y > window.innerHeight * 0.55;

    if (dismissing) {
      const tNode = createToastElement({
        inline: true,
        variant: 'info',
        message: t('capsule.dismissed'),
        actionLabel: t('dialog.undo'),
        onAction: () => { dismissing = false; render(); },
        secondaryActionLabel: t('toolbar.close.thisSite'),
        onSecondaryAction: opts.onNeverSite,
        onDismiss: opts.onHidePage,
        timeoutMs: 3500,
      });
      cleanupRender.push(tNode.cleanup);
      scope.appendChild(tNode.el);
      position();
      return;
    }

    const wrap = h('div', { style: { position: 'relative' } });

    if (showResult && reportCount && opts.getGroups) {
      const field = (el: Element, edit: boolean) => {
        closeResult();
        opts.onResultField?.(el, edit);
      };
      wrap.appendChild(createFormResults({
        groups: opts.getGroups(), t, state: reportState, onRetry: opts.onRetry, refresh: () => render(),
        onClose: () => {
          closeResult();
          scope.querySelector<HTMLButtonElement>('[aria-expanded]')?.focus();
        },
        onLocate: el => field(el, false), onEdit: el => field(el, true),
        onUndo: elements => void requestUndo(elements),
        onRecover: groups => void requestUndo(undefined, groups),
        onRefill: () => { void doFill(); },
      }));
    } else if (showResult && fillResult) {
      wrap.appendChild(createResultBubbleElement({
        result: fillResult,
        onClose: (reason) => {
          closeResult();
          if (reason === 'dismiss') scope.querySelector<HTMLButtonElement>('[aria-expanded]')?.focus();
        },
        onRefill: () => { void doFill(); },
        t,
        onOpenProfile: openDashboardSection,
      }));
    }

    if (toast && !showResult) {
      const tNode = createToastElement({
        ...toast,
        flipDown,
        closeLabel: t('toolbar.close'),
        onDismiss: () => { toast = null; render(); },
      });
      cleanupRender.push(tNode.cleanup);
      wrap.appendChild(tNode.el);
    }

    const showingDraft = draftCount !== null && draftCount > 0 && !fillResult;
    const bar = h('div', { className: 'fp-toolbar', 'data-dragging': 'false' });

    // Dragging support on toolbar background
    const onBarMouseDown = (ev: Event) => {
      const e = ev as MouseEvent;
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      bar.setAttribute('data-dragging', 'true');
      let lastX = e.clientX;
      let lastY = e.clientY;
      const onMove = (me: MouseEvent) => {
        pos.x = Math.max(0, pos.x + (me.clientX - lastX));
        pos.y = Math.max(0, pos.y + (lastY - me.clientY));
        lastX = me.clientX;
        lastY = me.clientY;
        position();
      };
      const onUp = () => {
        bar.setAttribute('data-dragging', 'false');
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        opts.onPositionSave({ ...pos });
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    };
    bar.addEventListener('mousedown', onBarMouseDown);

    if (showingDraft) {
      bar.append(
        h('button', {
          type: 'button', className: 'fp-btn fp-btn-primary', disabled: filling, 'aria-busy': String(filling),
          onClick: (e) => { e.stopPropagation(); void doRestore(opts.onRestoreDraft); },
        }, svgIcon('undo', 14), h('span', undefined, t('capsule.restoreDraft', { n: draftCount! }))),
        h('button', {
          type: 'button', className: 'fp-icon-btn', 'aria-haspopup': 'menu', 'aria-expanded': String(moreOpen),
          title: t('capsule.more'),
          style: moreOpen ? { background: 'var(--fp-fill)', color: 'var(--fp-ink)' } : undefined,
          onMouseDown: (e) => e.stopPropagation(),
          onClick: (e) => { e.stopPropagation(); confirmDelete = false; moreOpen = !moreOpen; render(); },
        }, svgIcon('more', 16)),
      );
    } else if (fillResult) {
      const attention = attentionCount(fillResult);
      const total = fillResult.filled + attention;
      bar.append(h('button', {
        type: 'button',
        className: `fp-btn ${attention > 0 ? 'fp-btn-warn' : 'fp-btn-success'}`,
        title: t('toolbar.result'),
        'aria-expanded': String(showResult),
        onClick: (e) => {
          e.stopPropagation();
          showResult = !showResult;
          render();
          scope.querySelector<HTMLElement>(showResult ? '.fp-bubble' : '[aria-expanded]')?.focus();
        },
      },
        svgIcon(attention > 0 ? 'warn' : 'check', 14),
        h('span', undefined, attention > 0
          ? `${fillResult.filled}/${total} · ${t('capsule.needsAttention', { n: attention })}`
          : t('capsule.filledCount', { n: fillResult.filled }),
        ),
      ));
    } else {
      bar.append(h('button', {
        type: 'button', className: 'fp-btn fp-btn-primary', disabled: filling, 'aria-busy': String(filling),
        title: t('toolbar.fill'),
        onClick: (e) => { e.stopPropagation(); void doFill(); },
      }, svgIcon('bolt', 14), h('span', undefined, filling ? t('popup.filling') : t('toolbar.fill'))));
    }

    if (reportCount && !fillResult && opts.getGroups) {
      const caption = t('review.open', { n: reportCount });
      bar.append(h('button', {
        type: 'button', className: 'fp-btn fp-btn-text fp-open-report', title: caption,
        'aria-label': caption, 'aria-expanded': String(showResult),
        onClick: e => {
          e.stopPropagation();
          showResult = !showResult;
          render();
          scope.querySelector<HTMLElement>(showResult ? '.fp-bubble' : '.fp-open-report')?.focus();
        },
      }, svgIcon('locate', 14), h('span', undefined, t('review.title'))));
    }
    if (progress && opts.onCheck) {
      bar.append(h('button', {
        type: 'button', className: 'fp-btn fp-btn-tint fp-flow-check', disabled: filling || saving || reportState.busy,
        title: t('flow.check') + ' · ' + progress,
        onClick: e => {
          e.stopPropagation();
          if (e.isTrusted) opts.onCheck?.();
        },
      }, t('flow.check'), ' ', progress));
    }
    if (previous && opts.onPrevious) {
      bar.append(h('button', {
        type: 'button', className: 'fp-btn fp-btn-tint fp-previous-fill', disabled: filling || saving || reportState.busy,
        onClick: e => {
          e.stopPropagation();
          if (e.isTrusted) void requestUndo(undefined, undefined, true);
        },
      }, svgIcon('undo', 14), t('resumeFill.open', { n: previous })));
    }
    if (undoCount > 0 && opts.onUndoFill) {
      const caption = t('inline.undo', { n: undoCount });
      bar.append(h('button', {
        type: 'button', className: 'fp-icon-btn fp-undo-fill', disabled: filling || saving || reportState.busy,
        title: caption, 'aria-label': caption,
        onClick: e => {
          e.stopPropagation();
          if (e.isTrusted) void requestUndo();
        },
      }, svgIcon('undo', 16)));
    }

    const openPreview = opts.onPreview;
    if (openPreview) {
      bar.append(h('button', {
        type: 'button', className: 'fp-icon-btn', disabled: filling,
        title: t('preview.open'), 'aria-label': t('preview.open'),
        onClick: async (e) => {
          e.stopPropagation();
          if (!await openPreview()) {
            toast = { message: t('preview.failed'), variant: 'warn' };
            render();
          }
        },
      }, svgIcon('edit', 15)));
    }

    if (choices && opts.onChoose) {
      const caption = t('toolbar.chooseAnswers', { n: choices });
      bar.append(
        h('span', { className: 'fp-divider', 'aria-hidden': 'true' }),
        h('button', {
          type: 'button', className: 'fp-btn fp-btn-warn', title: caption, 'aria-haspopup': 'dialog',
          onClick: e => { e.stopPropagation(); opts.onChoose?.(); },
        }, svgIcon('edit', 14), h('span', undefined, caption)),
      );
    }

    if (dirty && (!showingDraft || edits)) {
      const caption = edits ? t('toolbar.manualReview', { n: edits }) : t('capsule.remember');
      bar.append(
        h('span', { className: 'fp-divider', 'aria-hidden': 'true' }),
        h('button', {
          type: 'button', className: 'fp-btn fp-btn-tint', disabled: saving, title: caption,
          onClick: (e) => { e.stopPropagation(); void doRemember(); },
        }, svgIcon('bookmark', 13), h('span', undefined, saving && !edits ? t('status.saving') : caption)),
      );
    }

    bar.append(h('button', {
      type: 'button', className: 'fp-icon-btn', title: t('toolbar.close'), 'aria-label': t('toolbar.close'),
      onMouseDown: (e) => e.stopPropagation(),
      onClick: (e) => { e.stopPropagation(); moreOpen = false; showResult = false; toast = null; dismissing = true; render(); },
    }, svgIcon('close', 15)));

    wrap.appendChild(bar);

    if (moreOpen && showingDraft) {
      const menuStyle: Partial<CSSStyleDeclaration> = flipDown
        ? { top: '100%', insetInlineEnd: '0', marginTop: '8px' }
        : { bottom: '100%', insetInlineEnd: '0', marginBottom: '8px' };
      const menu = h('div', { className: 'fp-menu fp-menu-compact', role: 'menu', style: menuStyle, onMouseDown: (e) => e.stopPropagation() });
      if (confirmDelete) {
        menu.append(h('div', { style: { padding: '6px 8px', display: 'flex', flexDirection: 'column', gap: '8px' } },
          h('span', { style: { fontSize: '12px', color: 'var(--fp-ink)' } }, t('resume.delete.confirm')),
          h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '6px' } },
            h('button', { type: 'button', className: 'fp-btn fp-btn-text', onClick: () => { confirmDelete = false; render(); } }, t('dialog.cancel')),
            h('button', { type: 'button', className: 'fp-btn fp-btn-danger', onClick: async () => { moreOpen = false; confirmDelete = false; await opts.onDeleteDraft(); draftCount = null; render(); } }, t('capture.badge.delete')),
          ),
        ));
      } else {
        menu.append(
          h('button', { type: 'button', role: 'menuitem', className: 'fp-menu-item', onClick: (e) => { e.stopPropagation(); void doRestore(opts.onRestoreDraftOnly); } }, svgIcon('undo', 14), h('span', undefined, t('capsule.restoreOnly'))),
          h('button', { type: 'button', role: 'menuitem', className: 'fp-menu-item', onClick: (e) => { e.stopPropagation(); void doFill(); } }, svgIcon('bolt', 14), h('span', undefined, t('capsule.refill'))),
          h('div', { className: 'fp-menu-sep', role: 'presentation' }),
          h('button', { type: 'button', role: 'menuitem', className: 'fp-menu-item', style: { color: 'var(--fp-danger)' }, onClick: (e) => { e.stopPropagation(); confirmDelete = true; render(); } }, svgIcon('trash', 14), h('span', undefined, t('capsule.deleteDraft'))),
        );
      }
      const onDocDown = (ev: MouseEvent) => {
        const path = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
        if (path.includes(menu)) return;
        moreOpen = false;
        confirmDelete = false;
        render();
      };
      document.addEventListener('mousedown', onDocDown);
      cleanupRender.push(() => document.removeEventListener('mousedown', onDocDown));
      cleanupRender.push(bindMenuKeys(menu, () => { moreOpen = false; confirmDelete = false; render(); }));
      wrap.appendChild(menu);
    }

    scope.appendChild(wrap);
    position();
    const list = scope.querySelector<HTMLElement>('.fp-result-list');
    if (list) list.scrollTop = reviewScroll;
  };

  render();

  return {
    unmount() {
      destroyed = true;
      window.removeEventListener('resize', position);
      clearCleanups();
      scope.remove();
    },
    setDraftCount(count) {
      if (draftCount === count) return;
      draftCount = count;
      render();
    },
    notify(message, failed) {
      toast = { message, variant: failed ? 'error' : 'success' };
      render();
    },
    setChoices(count) {
      if (choices === count) return;
      choices = count;
      render();
    },
    setReport(count, reset) {
      reportCount = count;
      if (reset) reportState = initialResultState();
      if (!count) showResult = false;
      // A correction or partial undo invalidates the original fill totals.
      if (count && !reset && fillResult) fillResult = null;
      render(reset);
    },
    setProgress(caption) {
      if (caption === progress) return;
      progress = caption;
      render();
    },
    setPrevious(count) {
      if (previous === count) return;
      previous = count;
      render();
    },
    setUndoCount(count) {
      if (undoCount === count) return;
      undoCount = count;
      render();
    },
    setDirty(next, count = 0) {
      if (dirty === next && count === edits) return;
      edits = count;
      dirty = next;
      render();
    },
    closeResult,
    setFillResult(result) {
      fillResult = result;
      showResult = result ? attentionCount(result) > 0 : false;
      render(true);
    },
  };
}

export async function mountToolbar(options: ToolbarMountOptions): Promise<MountedToolbar> {
  const stored = await chrome.storage.local.get('formpilot:locale');
  const locale = resolveLocale(stored['formpilot:locale']);
  const t = await loadT(locale);

  let view: MountedToolbar | null = null;
  let pendingDraft: number | null | undefined = options.initialDraftCount;
  let pendingChoices = 0;
  let pendingPrevious = 0;
  let pendingProgress = '';
  let pendingUndo = 0;
  let pendingReport = 0;
  let pendingDirty: [boolean, number?] | undefined;

  const ui = await createShadowRootUi(options.ctx, {
    name: 'formpilot-toolbar',
    position: 'inline',
    anchor: 'body',
    append: 'last',
    onMount(container) {
      applyElementDirection(container, locale);
      ensureInjectStyles(container);
      view = createToolbarView(container, { ...options, t });
      if (pendingDraft !== undefined) view.setDraftCount(pendingDraft);
      view.setChoices(pendingChoices);
      view.setPrevious(pendingPrevious);
      view.setProgress(pendingProgress);
      view.setUndoCount(pendingUndo);
      if (pendingReport) view.setReport(pendingReport);
      if (pendingDirty !== undefined) view.setDirty(...pendingDirty);
      return view;
    },
    onRemove(mountedView) {
      mountedView?.unmount();
      view = null;
    },
  });

  ui.mount();
  return {
    unmount: () => ui.remove(),
    setDraftCount(count) { pendingDraft = count; view?.setDraftCount(count); },
    setChoices(n) { pendingChoices = n; view?.setChoices(n); },
    setReport(n, reset) { pendingReport = n; view?.setReport(n, reset); },
    setProgress(caption) { pendingProgress = caption; view?.setProgress(caption); },
    setPrevious(n) { pendingPrevious = n; view?.setPrevious(n); },
    setUndoCount(n) { pendingUndo = n; view?.setUndoCount(n); },
    setDirty(d, n) { pendingDirty = [d, n]; view?.setDirty(d, n); },
    notify(message, failed) { view?.notify(message, failed); },
    closeResult() { view?.closeResult(); },
    setFillResult(r) { view?.setFillResult(r); },
  };
}
