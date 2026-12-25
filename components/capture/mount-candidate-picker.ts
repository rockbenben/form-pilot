import type { FieldCandidate } from '@/lib/capture/candidate';
import { applyElementDirection, type Locale, type TranslateFn } from '@/lib/i18n/core';
import { ensureInjectStyles } from '@/lib/ui/inject-css';
import { bindMenuKeys, h, svgIcon } from '@/lib/ui/dom-icons';

export interface CandidatePickerProps {
  candidates: FieldCandidate[];
  pinnedId: string | null;
  currentCandidateId: string | null;
  t: TranslateFn;
  onSelect: (candidateId: string) => void;
  onPinToggle: (candidateId: string) => void;
  onDelete: (candidateId: string) => void;
  onManageAll: () => void;
}

export interface MountCandidatePickerOpts extends CandidatePickerProps {
  target: Element;
  signature: string;
  locale: Locale;
}

export interface MountedCandidatePicker {
  unmount: () => void;
  update: (next: Partial<CandidatePickerProps>) => void;
}

/** Pure Shadow DOM candidate picker — zero React. */
export function mountCandidatePicker(opts: MountCandidatePickerOpts): MountedCandidatePicker {
  const host = document.createElement('div');
  host.setAttribute('data-formpilot-picker', opts.signature);
  host.style.position = 'absolute';
  host.style.zIndex = '2147483600';
  host.style.pointerEvents = 'auto';
  document.body.appendChild(host);
  applyElementDirection(host, opts.locale);

  const shadow = host.attachShadow({ mode: 'open' });
  ensureInjectStyles(shadow);
  const scope = h('div', { className: 'fp-scope', style: { position: 'relative', display: 'inline-block' } });
  shadow.appendChild(scope);

  const reposition = () => {
    const rect = opts.target.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      host.style.display = 'none';
      return;
    }
    host.style.display = '';
    host.style.top = `${rect.top + window.scrollY + rect.height / 2 - 7}px`;
    host.style.left = `${rect.right + window.scrollX + 4}px`;
  };
  reposition();

  window.addEventListener('scroll', reposition, true);
  window.addEventListener('resize', reposition);

  let props: CandidatePickerProps = {
    candidates: opts.candidates,
    pinnedId: opts.pinnedId,
    currentCandidateId: opts.currentCandidateId,
    t: opts.t,
    onSelect: opts.onSelect,
    onPinToggle: opts.onPinToggle,
    onDelete: opts.onDelete,
    onManageAll: opts.onManageAll,
  };
  let open = false;
  let confirmingId: string | null = null;
  let cleanupFns: Array<() => void> = [];

  const clearCleanups = () => {
    for (const fn of cleanupFns) fn();
    cleanupFns = [];
  };

  const render = () => {
    clearCleanups();
    scope.textContent = '';
    const { t } = props;

    scope.appendChild(h('button', {
      type: 'button',
      className: 'fp-icon-btn',
      style: { width: '22px', height: '22px' },
      'aria-label': t('candidate.picker.switch'),
      'aria-expanded': String(open),
      onClick: (e) => { e.stopPropagation(); confirmingId = null; open = !open; render(); },
    }, svgIcon('chevronDown', 14)));

    if (!open) return;

    const panel = h('div', {
      className: 'fp-picker-panel',
      role: 'menu',
      'aria-label': t('candidate.picker.switch'),
      style: { top: '26px', insetInlineStart: '0' },
      onClick: (e) => e.stopPropagation(),
    });

    for (const c of props.candidates) {
      const isCurrent = c.id === props.currentCandidateId;
      const isPinned = c.id === props.pinnedId;
      panel.appendChild(h('div', { className: 'fp-picker-row' },
        h('button', {
          type: 'button', role: 'menuitem', className: 'fp-picker-main',
          onClick: () => { confirmingId = null; open = false; render(); props.onSelect(c.id); },
        },
          h('div', { className: 'fp-picker-value' },
            h('span', { className: isCurrent ? 'fp-dot fp-dot-on' : 'fp-dot' }),
            h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, c.displayValue ?? c.value),
          ),
          c.label ? h('div', { className: 'fp-picker-sub' }, c.label) : null,
        ),
        h('div', { className: 'fp-picker-actions' },
          h('button', {
            type: 'button',
            className: 'fp-mini-btn' + (isPinned ? ' fp-mini-star' : ''),
            title: isPinned ? t('candidate.picker.unpin') : t('candidate.picker.pin'),
            onClick: () => { confirmingId = null; props.onPinToggle(c.id); },
          }, svgIcon('star', 14, { filled: isPinned })),
          h('button', {
            type: 'button', className: 'fp-mini-btn fp-mini-warn', title: t('candidate.picker.delete'),
            onClick: () => { confirmingId = c.id; render(); },
          }, svgIcon('trash', 14)),
        ),
      ));

      if (confirmingId === c.id) {
        panel.appendChild(h('div', {
          style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: '6px', padding: '2px 12px 6px', fontSize: '12px' },
        },
          h('span', { style: { color: 'var(--fp-ink-2)' } }, t('resume.delete.confirm')),
          h('button', { type: 'button', className: 'fp-btn fp-btn-text', style: { color: 'var(--fp-danger)' }, onClick: () => { confirmingId = null; props.onDelete(c.id); } }, t('resume.delete.confirmBtn')),
          h('button', { type: 'button', className: 'fp-btn fp-btn-text', onClick: () => { confirmingId = null; render(); } }, t('dialog.cancel')),
        ));
      }
    }

    panel.append(
      h('div', { className: 'fp-menu-sep', role: 'presentation', style: { margin: '6px 0 0' } }),
      h('div', { style: { padding: '5px 12px' } },
        h('button', {
          type: 'button', className: 'fp-link-btn',
          style: { background: 'none', border: 'none', cursor: 'pointer', padding: '0' },
          onClick: () => props.onManageAll(),
        }, `${t('candidate.picker.manage')} `, svgIcon('arrowForward', 12, { className: 'fp-arrow' })),
      ),
    );

    const onDown = (ev: MouseEvent) => {
      if (!ev.composedPath().includes(scope)) {
        open = false;
        confirmingId = null;
        render();
      }
    };
    window.addEventListener('mousedown', onDown, true);
    cleanupFns.push(() => window.removeEventListener('mousedown', onDown, true));
    cleanupFns.push(bindMenuKeys(scope, () => { open = false; confirmingId = null; render(); }));
    scope.appendChild(panel);
  };

  render();

  return {
    unmount() {
      clearCleanups();
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
      host.remove();
    },
    update(next) {
      props = { ...props, ...next };
      render();
    },
  };
}
