import type { ResultGroup } from '@/lib/engine/form-results';
import type { TranslateFn } from '@/lib/i18n/core';
import { h, svgIcon } from '@/lib/ui/dom-icons';

const allFilters = ['all', 'empty', 'uncertain', 'failed', 'unsafe'] as const;

export interface ResultViewState {
  filter: typeof allFilters[number];
  selected: Set<Element>;
  retry: boolean;
  busy?: boolean;
  message?: string;
}

export function initialResultState(): ResultViewState {
  return { filter: 'all', selected: new Set(), retry: false };
}

interface ResultOptions {
  groups: ResultGroup[];
  t: TranslateFn;
  state: ResultViewState;
  onClose: () => void;
  onLocate: (el: Element) => void;
  onEdit: (el: Element) => void;
  onUndo: (elements: Element[]) => void;
  onRecover: (groups: ResultGroup[]) => void;
  onRefill: () => void;
  onRetry?: (elements: Element[]) => Promise<string | undefined>;
  refresh: () => void;
}

const styles = `
  .fp-scope .fp-form-results { width:min(388px, 100vw - 16px); overflow:auto; overscroll-behavior:contain; font-size:12px }
  .fp-form-results :is(header,nav,footer) { display:flex; align-items:center; gap:5px; flex:none }
  .fp-form-results header { justify-content:space-between }
  .fp-form-results nav { margin-block-start:7px; flex-wrap:wrap }
  .fp-form-results .fp-review-filter { display:flex; align-items:center; gap:4px; padding:5px 7px;
    border-radius:8px; background:var(--fp-sunken); color:var(--fp-ink-2) }
  .fp-form-results .fp-review-filter:hover { background:var(--fp-fill-hover) }
  .fp-form-results .fp-review-filter[aria-pressed=true] { color:var(--fp-on-primary); background:var(--fp-primary) }
  .fp-form-results .fp-result-list { min-height:64px; scroll-padding-block-start:38px }
  .fp-form-results .fp-result-heading { min-height:22px }
  .fp-form-results .fp-result-heading bdi { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
  .fp-form-results .fp-result-heading span { margin-inline-start:auto; color:var(--fp-ink-2) }
  .fp-form-results .fp-review-row:not(:has(.fp-review-check)) { padding-inline-start:29px }
  .fp-form-results input { flex:none; width:15px; height:15px; margin:0; accent-color:var(--fp-primary); cursor:pointer }
  .fp-form-results .fp-review-group + .fp-review-group { margin-block-start:6px }
  .fp-form-results .fp-review-row { display:flex; align-items:center; gap:6px; padding:3px 8px; border-radius:7px }
  .fp-form-results .fp-review-row:hover { background:var(--fp-sunken) }
  .fp-form-results .fp-review-row:has(:checked) { background:var(--fp-tint) }
  .fp-form-results .fp-review-locate { display:flex; flex:1; min-width:0; align-items:center; gap:6px; text-align:start; padding:6px 0 }
  .fp-form-results .fp-review-locate:hover { color:var(--fp-link) }
  .fp-form-results .fp-review-locate bdi { flex:1; min-width:0 }
  .fp-form-results .fp-review-locate span { color:var(--fp-ink-2); max-width:45%; font-size:11px }
  .fp-form-results [data-status=filled] span { color:var(--fp-success) }
  .fp-form-results :is([data-status=uncertain],[data-status=unsafe]) span { color:var(--fp-warning) }
  .fp-form-results [data-status=failed] span { color:var(--fp-danger) }
  .fp-form-results [data-status=empty] span { color:var(--fp-link) }
  .fp-form-results .fp-recover-batch[hidden] { display:none }
  .fp-form-results :is(.fp-recover-detail,.fp-candidates) { color:var(--fp-link); background:var(--fp-tint); border-radius:6px;
    font-size:11px; padding:4px 6px; max-width:31%; overflow-wrap:anywhere }
  .fp-form-results .fp-review-message { font-size:12px; margin-block:5px; color:var(--fp-ink-2) }
  .fp-form-results button:disabled { opacity:.55; cursor:default }
  .fp-form-results footer { flex-wrap:wrap; justify-content:flex-end; padding-block-start:8px; border-block-start:1px solid var(--fp-line) }
`;

export function createFormResults(opts: ResultOptions): HTMLElement {
  const { groups, state, t } = opts;
  const rows = groups.flatMap(group => group.rows);
  const unsafe = groups.map(group => ({ ...group, rows: group.rows.filter(row => row.status === 'unsafe') }))
    .filter(group => group.rows.length);
  const filters = allFilters.filter(key => key !== 'unsafe' || unsafe.length);
  if (!filters.includes(state.filter)) state.filter = 'all';
  const hasRetry = !!opts.onRetry && rows.some(row => row.retryCount !== undefined);
  if (!hasRetry) state.retry = false;
  const retry = state.retry;
  const eligible = new Set(rows.filter(row => retry ? row.retryCount !== undefined : row.canUndo).map(row => row.element));
  for (const el of state.selected) if (!eligible.has(el)) state.selected.delete(el);

  const list = h('div', { className: 'fp-result-list', tabindex: '0' });
  async function preview(elements: Element[]) {
    if (state.busy || !opts.onRetry) return;
    state.busy = true;
    state.message = undefined;
    try {
      const outcome = await opts.onRetry(elements);
      if (outcome) {
        state.message = outcome;
        state.retry = false;
        state.selected.clear();
      }
    } finally {
      state.busy = false;
      opts.refresh();
    }
  }
  const action = h('button', {
    type: 'button', className: 'fp-btn fp-btn-primary ' + (retry ? 'fp-retry-preview' : 'fp-review-undo'),
    onClick: event => {
      if (!event.isTrusted || state.busy || !state.selected.size) return;
      const elements = [...state.selected];
      if (retry) return void preview(elements);
      state.selected.clear();
      state.message = undefined;
      opts.onUndo(elements);
    },
  });
  const switchMode = hasRetry && h('button', {
    type: 'button', className: 'fp-btn fp-btn-tint fp-retry-start',
    onClick: () => {
      if (state.busy) return;
      state.selected.clear();
      state.message = undefined;
      state.retry = !retry;
      opts.refresh();
    },
  }, retry ? t('dialog.cancel') : t('retry.start'));
  const batch = unsafe.length > 0 && h('button', {
    type: 'button', className: 'fp-btn fp-btn-tint fp-recover-batch', disabled: !!state.busy,
    onClick: event => { if (event.isTrusted && !state.busy) opts.onRecover(unsafe); },
  }, svgIcon('undo', 14), t('recovery.batch'));
  const tabs = filters.map(filter => {
    const count = filter === 'all' ? rows.length : rows.filter(row => row.status === filter).length;
    return h('button', {
      type: 'button', className: 'fp-review-filter', 'data-filter': filter,
      onClick: () => {
        if (state.filter === filter) return;
        state.filter = filter;
        // A selection hidden by a filter must never be undone by surprise.
        state.selected.clear();
        renderList();
        list.scrollTop = 0;
      },
    }, t('review.' + filter), h('b', undefined, String(count)));
  });

  function renderList() {
    tabs.forEach((tab, index) => tab.setAttribute('aria-pressed', String(filters[index] === state.filter)));
    if (batch) batch.hidden = state.filter !== 'all' && state.filter !== 'unsafe';
    list.replaceChildren();
    const checks = new Map<Element, HTMLInputElement>();
    const groupChecks = new Map<HTMLInputElement, Element[]>();
    function sync() {
      for (const [el, input] of checks) input.checked = state.selected.has(el);
      for (const [input, elements] of groupChecks) {
        const n = elements.filter(el => state.selected.has(el)).length;
        input.checked = n === elements.length;
        input.indeterminate = n > 0 && n < elements.length;
      }
      action.disabled = state.busy || !state.selected.size;
      action.replaceChildren(svgIcon(retry ? 'edit' : 'undo', 14), t(retry ? 'retry.preview' : 'review.undo', { n: state.selected.size }));
    }
    function checkbox(elements: Element[], title: string, className: string) {
      const input = h('input', { type: 'checkbox', disabled: !!state.busy, className, title, 'aria-label': title });
      input.onchange = () => {
        for (const el of elements) {
          if (input.checked) state.selected.add(el);
          else state.selected.delete(el);
        }
        sync();
      };
      return input;
    }
    for (const group of groups) {
      const visible = group.rows.filter(row => state.filter === 'all' || row.status === state.filter);
      if (!visible.length) continue;
      const elements = visible.filter(row => eligible.has(row.element)).map(row => row.element);
      const heading = h('div', { className: 'fp-result-heading', role: 'heading', 'aria-level': '3' },
        h('bdi', { title: group.label }, group.label), h('span', undefined, String(visible.length)));
      if (elements.length) {
        const check = checkbox(elements, retry ? t('retry.group') + ' · ' + group.label : t('review.groupSelect', { form: group.label }), 'fp-review-group-check');
        groupChecks.set(check, elements);
        heading.prepend(check);
      }
      const section = h('section', { className: 'fp-review-group', 'aria-label': group.label }, heading);
      for (const { element, label, status, retryCount } of visible) {
        const locate = t('review.locate', { field: label });
        const edit = t('review.edit', { field: label });
        const check = eligible.has(element) && checkbox([element], t(retry ? 'retry.select' : 'review.select', { field: label }), 'fp-review-check');
        if (check) checks.set(element, check);
        section.append(h('div', { className: 'fp-review-row', 'data-status': status },
          check, h('button', {
            type: 'button', className: 'fp-review-locate', title: locate,
            'aria-label': locate + ' · ' + t('review.' + status), onClick: () => opts.onLocate(element),
          }, svgIcon('locate', 13), h('bdi', undefined, label), h('span', undefined, t('review.' + status))),
          status === 'unsafe' && h('button', {
            type: 'button', className: 'fp-recover-detail', disabled: !!state.busy,
            'aria-label': t('recovery.open') + ' · ' + label,
            onClick: event => {
              if (event.isTrusted && !state.busy) opts.onRecover([{ label: group.label, rows: visible.filter(row => row.element === element) }]);
            },
          }, t('recovery.open')),
          retryCount !== undefined && h('button', {
            type: 'button', className: 'fp-candidates', title: t('retry.title'),
            onClick: event => { if (event.isTrusted) void preview([element]); },
          }, retryCount ? t('retry.candidates', { n: retryCount }) : t('retry.custom')),
          h('button', {
            type: 'button', className: 'fp-icon-btn fp-review-edit', title: edit, 'aria-label': edit,
            onClick: () => opts.onEdit(element),
          }, svgIcon('edit', 14))));
      }
      list.append(section);
    }
    if (!list.childElementCount) list.append(h('p', { role: 'status' }, t('review.none')));
    for (const el of state.selected) if (!checks.has(el)) state.selected.delete(el);
    sync();
  }

  renderList();
  return h('div', {
    className: 'fp-bubble fp-form-results', tabindex: '-1', role: 'region', 'aria-label': t('review.title'),
    onKeyDown: event => {
      if (!(event instanceof KeyboardEvent) || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      opts.onClose();
    },
  }, h('style', undefined, styles),
    h('header', undefined, h('span', { className: 'fp-bubble-title' }, t('review.title')),
      h('button', { type: 'button', className: 'fp-icon-btn', 'aria-label': t('dialog.cancel'), onClick: opts.onClose },
        svgIcon('close', 15))),
    h('nav', { 'aria-label': t('review.title') }, ...tabs), list,
    state.message && h('div', { className: 'fp-review-message', role: 'status' }, state.message),
    h('footer', undefined,
      !retry && h('button', { type: 'button', className: 'fp-btn fp-btn-text', onClick: opts.onRefill },
        svgIcon('bolt', 13), t('review.refill')), switchMode, !retry && batch, (eligible.size > 0 || retry) && action));
}
