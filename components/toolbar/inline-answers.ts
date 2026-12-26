import { choiceLabel } from '@/lib/engine/heuristic/choices';
import type { Suggestion } from '@/lib/engine/manual-forms';
import { applyElementDirection, type Locale, type TranslateFn } from '@/lib/i18n/core';
import { h, svgIcon } from '@/lib/ui/dom-icons';
import { ensureInjectStyles } from '@/lib/ui/inject-css';
import { describeMatch } from '@/lib/ui/match-description';

interface InlineActions {
  onOpen: (row: Suggestion) => void;
  onChoose: (row: Suggestion, index: number) => void;
  onEdit: (row: Suggestion) => void;
}

const styles = `
  .fp-scope .anchor, .panel { position:fixed; pointer-events:auto; background:var(--fp-surface);
    box-shadow:var(--fp-shadow); border-radius:14px }
  .fp-scope .anchor { display:grid; place-items:center; width:24px; height:24px; color:var(--fp-link) }
  .fp-scope .anchor[hidden] { display:none }
  .fp-scope .anchor.review { color:var(--fp-warning); background:var(--fp-warn-bg) }
  .fp-scope .anchor:hover, .fp-scope .anchor[aria-expanded=true] { background:var(--fp-primary); color:var(--fp-on-primary) }
  .panel { width:min(332px, 94vw); max-height: min(420px, 82vh); overflow:auto;
    padding:12px; box-sizing:border-box; overscroll-behavior:contain; overflow-wrap:anywhere; text-align:start }
  header, footer, .value { display:flex; align-items:center; justify-content:space-between; gap:6px }
  header { font-size:15px; font-weight:600 }
  .panel .close { width:26px; height:26px; flex:none; display:grid; place-items:center; border-radius:50% }
  small { display:block; color:var(--fp-ink-2); font-size:12px; margin-top:3px }
  .basis b, .current { color:var(--fp-link) }
  .basis .low { color:var(--fp-warning) }
  .panel .answer { display:block; text-align:start; width:100%; padding:9px 10px;
    margin-top:8px; border:1px solid var(--fp-line); border-radius:9px }
  .panel .answer[aria-current=true] { background:var(--fp-tint); border-color:var(--fp-primary) }
  .value bdi { font-size:14px; font-weight:600; white-space:pre-wrap }
  .current { flex:none; font-size:12px }
  footer { margin-top:10px }
  .panel .edit { display:flex; align-items:center; gap:6px; color:var(--fp-link); background:var(--fp-tint);
    padding:6px 10px; border-radius:8px }
  .panel button:not(:disabled):hover { background:var(--fp-fill-hover) }
`;

// One isolated overlay for the document. Do not put saved answers or field
// identifiers in the host page, or insert controls into the site's forms.
export function mountInlineAnswers(t: TranslateFn, locale: Locale, actions: InlineActions) {
  const host = h('div');
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483601';
  const root = host.attachShadow({ mode: 'closed' });
  ensureInjectStyles(root);
  const scope = h('div', { className: 'fp-scope' });
  applyElementDirection(scope, locale);
  root.append(h('style', undefined, styles), scope);
  const anchors = new Map<Element, { button: HTMLButtonElement; row: Suggestion }>();
  let active: { button: HTMLButtonElement; panel: HTMLElement } | undefined;
  let frame = 0;

  function close(restoreFocus = false) {
    if (!active) return;
    const { panel, button } = active;
    active = undefined;
    panel.remove();
    button.setAttribute('aria-expanded', 'false');
    if (restoreFocus) button.focus({ preventScroll: true });
  }

  function place() {
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const spots: { x: number; y: number }[] = [];
    const position = new Map<HTMLButtonElement, { x: number; y: number }>();
    // Read layout before moving any anchors. Prefer the outer gutter and
    // keep clear of nearby controls, native select arrows and date buttons.
    for (const [el, { button }] of anchors) {
      const r = el.getBoundingClientRect();
      const y = Math.round(r.top + r.height / 2);
      const x = Math.round(r.left + r.width / 2);
      if (!el.isConnected || r.width < 2 || r.height < 2 || y < 12 || y > height - 12 ||
          x < 0 || x >= width || document.elementsFromPoint(x, y).find(node => node !== host) !== el) continue;
      const sides = [r.right + 18, r.left - 18];
      if (scope.dir === 'rtl') sides.reverse();
      sides.push(r.right - 42);
      const center = sides.find(cx => cx >= 12 && cx <= width - 12 &&
        !spots.some(s => Math.abs(s.x - cx) < 26 && Math.abs(s.y - y) < 26) &&
        !document.elementsFromPoint(cx, y).some(node =>
          node !== el && node.matches('input,select,textarea,button,a,[role=button]')));
      if (center === undefined) continue;
      const spot = { x: center, y };
      spots.push(spot);
      position.set(button, spot);
    }
    for (const { button } of anchors.values()) {
      const spot = position.get(button);
      button.hidden = !spot;
      if (!spot) continue;
      const inlineCenter = scope.dir === 'rtl' ? width - spot.x : spot.x;
      button.style.insetInlineStart = inlineCenter - 12 + 'px';
      button.style.top = spot.y - 12 + 'px';
    }
    if (!active) return;
    const { button, panel } = active;
    if (button.hidden) return close();
    const anchor = button.getBoundingClientRect();
    const inlineEnd = scope.dir === 'rtl' ? width - anchor.x : anchor.right;
    const start = inlineEnd - panel.offsetWidth;
    const below = anchor.bottom + 8;
    const top = below + panel.offsetHeight < height - 8 ? below : anchor.top - panel.offsetHeight - 8;
    panel.style.insetInlineStart = Math.max(8, Math.min(start, width - panel.offsetWidth - 8)) + 'px';
    panel.style.top = Math.max(8, top) + 'px';
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; place(); });
  }

  function basis(evidence: Suggestion['evidence']) {
    if (!evidence) return;
    const description = describeMatch(evidence, t);
    return h('small', { className: 'basis' }, h('b', { className: evidence.level }, description.confidence),
      ' · ', description.basis, description.detail && h('small', undefined, description.detail));
  }

  function open(button: HTMLButtonElement, row: Suggestion) {
    const same = active?.button === button;
    close();
    if (same) return;
    actions.onOpen(row);
    const el = row.element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    const value = el instanceof HTMLSelectElement && el.selectedOptions[0] && el.value
      ? choiceLabel(el.selectedOptions[0]) : el.value;
    const panel = h('div', { className: 'panel', role: 'dialog', 'aria-label': row.label },
      h('header', undefined, h('bdi', undefined, row.label),
        h('button', { type: 'button', className: 'close', 'aria-label': t('dialog.cancel'),
          onClick: () => close(true) }, svgIcon('close', 16))),
      (row.options.length === 1 || row.evidence?.reason === 'conflict' || !!row.ask) && basis(row.evidence),
      ...row.options.map((option, index) => {
        const current = option.value === value;
        return h('button', {
          type: 'button', className: 'answer', disabled: current, 'aria-current': String(current),
          onClick: e => {
            if (!e.isTrusted || !el.isConnected) return;
            close(true);
            actions.onChoose(row, index);
          },
        }, h('span', { className: 'value' }, h('bdi', undefined, option.value),
          current && h('span', { className: 'current' }, t('inline.current'))),
        h('small', undefined, h('bdi', { dir: 'ltr' }, option.site)),
        row.options.length > 1 && basis(option.evidence));
      }),
      h('footer', undefined, h('button', {
        type: 'button', className: 'edit',
        onClick: e => {
          if (!e.isTrusted || !el.isConnected) return;
          close();
          actions.onEdit(row);
          el.focus();
          if (!(el instanceof HTMLSelectElement)) el.select();
        },
      }, svgIcon('edit', 15), t('inline.edit'))),
      h('small', undefined, t('inline.hint')));
    active = { button, panel };
    button.setAttribute('aria-expanded', 'true');
    scope.append(panel);
    place();
    panel.querySelector<HTMLButtonElement>('.answer:not(:disabled), .edit')?.focus({ preventScroll: true });
  }

  const observer = new ResizeObserver(schedule);
  const lifetime = new AbortController();
  const { signal } = lifetime;
  window.addEventListener('scroll', schedule, { capture: true, passive: true, signal });
  window.addEventListener('resize', schedule, { signal });
  document.addEventListener('pointerdown', e => { if (e.target !== host) close(); }, { capture: true, signal });
  document.addEventListener('focusin', e => { if (e.target !== host) close(); }, { capture: true, signal });
  scope.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !active) return;
    e.preventDefault();
    e.stopPropagation();
    close(true);
  });
  scope.addEventListener('click', e => e.stopPropagation());

  return {
    edit(element: Element) {
      const anchor = anchors.get(element);
      if (!anchor || signal.aborted) return false;
      place();
      if (anchor.button.hidden) return false;
      close();
      open(anchor.button, anchor.row);
      return true;
    },
    update(rows: Suggestion[]) {
      if (signal.aborted) return;
      const next = new Set(rows.map(row => row.element));
      for (const [el, { button }] of anchors) {
        if (next.has(el)) continue;
        if (active?.button === button) close();
        observer.unobserve(el);
        button.remove();
        anchors.delete(el);
      }
      for (const row of rows) {
        const el = row.element;
        const existing = anchors.get(el);
        if (existing && JSON.stringify(existing.row, omitElement) === JSON.stringify(row, omitElement)) continue;
        if (active && existing?.button === active.button) close();
        const label = t('inline.open', { field: row.label });
        const button = h('button', {
          type: 'button', className: 'anchor' + (row.automatic ? '' : ' review'),
          title: label, 'aria-label': label, 'aria-haspopup': 'dialog', 'aria-expanded': 'false', hidden: true,
          onClick: e => { if (e.isTrusted && el.isConnected) open(button, row); },
        }, svgIcon(row.automatic ? 'bolt' : 'chevronDown', 16));
        if (existing) existing.button.replaceWith(button);
        else scope.append(button);
        anchors.set(el, { button, row });
        observer.observe(el);
      }
      if (rows.length && !host.isConnected) document.body.append(host);
      schedule();
    },
    destroy() {
      close();
      lifetime.abort();
      observer.disconnect();
      cancelAnimationFrame(frame);
      anchors.clear();
      host.remove();
    },
  };
}

function omitElement(key: string, value: unknown) {
  return key === 'element' ? undefined : value;
}
