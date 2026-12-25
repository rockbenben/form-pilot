import type { FillResult } from '@/lib/engine/adapters/types';
import { applyElementDirection, loadT, resolveLocale, type TranslateFn } from '@/lib/i18n/core';
import { ensureInjectStyles } from '@/lib/ui/inject-css';
import { restoredMessage } from '@/lib/ui/message-outcome';
import { STATUS_COLORS } from '@/lib/ui/field-status';
import { sectionForResumePath } from '@/lib/ui/resume-section';
import { bindMenuKeys, h, svgIcon, type DomIconName } from '@/lib/ui/dom-icons';

export interface RememberResult {
  ok: boolean;
  msg: string;
  canSyncProfile?: boolean;
}

export interface ToolbarController {
  setDraftCount: (count: number | null) => void;
  setDirty: (dirty: boolean) => void;
  setFillResult: (result: FillResult | null) => void;
}

export interface ToolbarMountOptions {
  ctx: InstanceType<typeof ContentScriptContext>;
  initialPosition: { x: number; y: number };
  initialDraftCount?: number | null;
  onPositionSave: (pos: { x: number; y: number }) => void;
  onFill: () => Promise<FillResult>;
  onRestoreDraft: () => Promise<{ filled: number; total: number }>;
  onRestoreDraftOnly: () => Promise<{ filled: number; total: number }>;
  onDeleteDraft: () => Promise<void>;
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

function locateField(element: Element): void {
  if (typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  const focusable = element as HTMLElement;
  if (typeof focusable.focus === 'function') focusable.focus({ preventScroll: true });
}

export function createResultBubbleElement(opts: {
  result: FillResult;
  onClose: () => void;
  onRefill?: () => void;
  flipDown?: boolean;
  t: TranslateFn;
  onOpenProfile?: (section: string) => void;
}): HTMLElement {
  const { result, onClose, onRefill, flipDown = false, t, onOpenProfile } = opts;
  const uncertain = result.items.filter((i) => i.status === 'uncertain');
  const missing = result.items.filter((i) => i.status === 'empty');
  const attention = uncertain.length + missing.length;

  const makeGroup = (status: 'uncertain' | 'empty', items: FillResult['items']) => {
    if (!items.length) return null;
    const iconName: DomIconName = status === 'uncertain' ? 'warn' : 'edit';
    const shown = items.slice(0, 6);
    const wrap = h('div', { style: { marginTop: '8px' } },
      h('div', { className: 'fp-eyebrow', style: { color: STATUS_COLORS[status], marginBottom: '4px' } },
        status === 'uncertain' ? t('toolbar.uncertain') : t('toolbar.empty'),
      ),
    );
    for (const item of shown) {
      const label = item.label || item.resumePath || t('toolbar.field.unknown');
      const iconSpan = h('span', { style: { display: 'inline-flex', color: STATUS_COLORS[status], flex: 'none' } }, svgIcon(iconName, 13));
      const textSpan = h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label);
      if (item.element) {
        const target = item.element;
        wrap.appendChild(h('button', { type: 'button', className: 'fp-result-item', title: t('bubble.locate'), onClick: () => locateField(target) },
          iconSpan, textSpan, h('span', { className: 'fp-result-locate', 'aria-hidden': 'true' }, svgIcon('locate', 12)),
        ));
      } else {
        wrap.appendChild(h('div', { className: 'fp-result-item' }, iconSpan, textSpan));
      }
    }
    if (items.length > shown.length) {
      wrap.appendChild(h('div', { className: 'fp-faint', style: { marginTop: '4px', fontSize: '12px' } }, t('bubble.more', { n: items.length - shown.length })));
    }
    return wrap;
  };

  const style: Partial<CSSStyleDeclaration> = flipDown
    ? { top: '100%', insetInlineStart: '0', marginTop: '8px', minWidth: '232px', maxWidth: '300px' }
    : { bottom: '100%', insetInlineStart: '0', marginBottom: '8px', minWidth: '232px', maxWidth: '300px' };

  const footer = (missing.length > 0 && onOpenProfile) || onRefill
    ? h('div', undefined,
        h('div', { className: 'fp-menu-sep', style: { margin: '10px 0 8px' } }),
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '6px' } },
          onRefill ? h('button', { type: 'button', className: 'fp-btn fp-btn-text', onClick: onRefill }, svgIcon('bolt', 13), t('popup.refill')) : null,
          missing.length > 0 && onOpenProfile
            ? h('button', { type: 'button', className: 'fp-btn fp-btn-primary', onClick: () => onOpenProfile(sectionForResumePath(missing[0]?.resumePath ?? '')) }, t('bubble.fix', { n: result.empty }))
            : null,
        ),
      )
    : null;

  return h('div', { className: 'fp-bubble', style },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' } },
      h('span', { className: 'fp-bubble-title' }, attention > 0 ? t('capsule.needsAttention', { n: attention }) : t('capsule.filledCount', { n: result.filled })),
      h('button', { type: 'button', className: 'fp-icon-btn', style: { width: '22px', height: '22px' }, title: t('import.close'), 'aria-label': t('import.close'), onClick: onClose }, svgIcon('close', 14)),
    ),
    makeGroup('uncertain', uncertain),
    makeGroup('empty', missing),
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
  let filling = false;
  let saving = false;
  let fillResult: FillResult | null = null;
  let showResult = false;
  let dismissing = false;
  let moreOpen = false;
  let confirmDelete = false;
  let toast: Omit<ToastOptions, 'onDismiss' | 'flipDown' | 'closeLabel'> | null = null;
  let cleanupRender: Array<() => void> = [];
  let destroyed = false;

  const scope = h('div', {
    className: 'fp-scope',
    style: { position: 'fixed', left: `${pos.x}px`, bottom: `${pos.y}px`, zIndex: '999999', pointerEvents: 'auto' },
  });
  container.appendChild(scope);

  const clearCleanups = () => {
    for (const fn of cleanupRender) fn();
    cleanupRender = [];
  };

  const doFill = async () => {
    if (filling) return;
    filling = true;
    toast = null;
    moreOpen = false;
    render();
    try {
      const result = await opts.onFill();
      fillResult = result;
      draftCount = null;
      showResult = result.uncertain + result.empty > 0;
    } finally {
      filling = false;
      render();
    }
  };

  const doRestore = async (fn: () => Promise<{ filled: number; total: number }>) => {
    if (filling) return;
    filling = true;
    moreOpen = false;
    render();
    try {
      const { filled, total } = await fn();
      draftCount = null;
      toast = { message: restoredMessage(t, filled, total), variant: filled > 0 ? 'success' : 'warn', persist: true };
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
    render();
    try {
      const res = await opts.onRemember();
      if (res.ok) dirty = false;
      toast = {
        message: res.msg,
        variant: res.ok ? 'success' : 'error',
        actionLabel: res.ok ? (res.canSyncProfile ? t('capsule.syncProfile') : undefined) : t('dialog.retry'),
        onAction: res.ok
          ? (res.canSyncProfile ? () => { void doSyncProfile(); } : undefined)
          : () => { void doRemember(); },
      };
    } finally {
      saving = false;
      render();
    }
  };

  const render = () => {
    if (destroyed) return;
    clearCleanups();
    scope.style.left = `${pos.x}px`;
    scope.style.bottom = `${pos.y}px`;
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
      return;
    }

    const wrap = h('div', { style: { position: 'relative' } });

    if (showResult && fillResult) {
      wrap.appendChild(createResultBubbleElement({
        result: fillResult,
        onClose: () => { showResult = false; render(); },
        onRefill: () => { void doFill(); },
        flipDown,
        t,
        onOpenProfile: (section = 'basic') => window.open(chrome.runtime.getURL('/dashboard.html') + '#' + section, '_blank'),
      }));
    }

    if (toast) {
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
        scope.style.left = `${pos.x}px`;
        scope.style.bottom = `${pos.y}px`;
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
      const total = fillResult.filled + fillResult.uncertain + fillResult.empty;
      const attention = fillResult.uncertain + fillResult.empty;
      bar.append(h('button', {
        type: 'button',
        className: `fp-btn ${attention > 0 ? 'fp-btn-warn' : 'fp-btn-success'}`,
        title: t('toolbar.result'),
        onClick: (e) => { e.stopPropagation(); showResult = !showResult; render(); },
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

    if (dirty && !showingDraft) {
      bar.append(
        h('span', { className: 'fp-divider', 'aria-hidden': 'true' }),
        h('button', {
          type: 'button', className: 'fp-btn fp-btn-tint', disabled: saving, title: t('capsule.remember'),
          onClick: (e) => { e.stopPropagation(); void doRemember(); },
        }, svgIcon('bookmark', 13), h('span', undefined, saving ? t('status.saving') : t('capsule.remember'))),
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
  };

  render();

  return {
    unmount() {
      destroyed = true;
      clearCleanups();
      scope.remove();
    },
    setDraftCount(count) {
      draftCount = count;
      render();
    },
    setDirty(next) {
      dirty = next;
      render();
    },
    setFillResult(result) {
      fillResult = result;
      showResult = result ? result.uncertain + result.empty > 0 : false;
      render();
    },
  };
}

export async function mountToolbar(options: ToolbarMountOptions): Promise<MountedToolbar> {
  const stored = await chrome.storage.local.get('formpilot:locale');
  const locale = resolveLocale(stored['formpilot:locale']);
  const t = await loadT(locale);

  let view: MountedToolbar | null = null;
  let pendingDraft: number | null | undefined = options.initialDraftCount;
  let pendingDirty: boolean | undefined;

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
      if (pendingDirty !== undefined) view.setDirty(pendingDirty);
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
    setDirty(d) { pendingDirty = d; view?.setDirty(d); },
    setFillResult(r) { view?.setFillResult(r); },
  };
}
