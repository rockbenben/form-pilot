import { safeFieldHint, type PreviousField } from '@/lib/engine/fill-history';
import type { UndoDetail } from '@/lib/engine/fill-undo';
import { applyElementDirection, type Locale, type TranslateFn } from '@/lib/i18n/core';
import { ensureInjectStyles } from '@/lib/ui/inject-css';
import { h, svgIcon } from '@/lib/ui/dom-icons';
import { undoReviewStyles } from './undo-review';

export interface ReviewedField {
  row: PreviousField;
  detail: UndoDetail;
}

export async function reviewPrevious(scan: () => Promise<PreviousField[]>, locale: Locale,
  t: TranslateFn, signal: AbortSignal): Promise<ReviewedField[] | null> {
  const rows = await scan();
  if (!rows.length || signal.aborted) return null;
  const host = h('div');
  const root = host.attachShadow({ mode: 'closed' });
  ensureInjectStyles(root);
  const list = h('main');
  const message = h('p', { role: 'status' });
  const recheck = h('button', { type: 'button', className: 'fp-btn fp-btn-tint', autofocus: true }, t('recovery.recheck'));
  const cancel = h('button', { type: 'button', className: 'fp-btn fp-btn-text' }, t('dialog.cancel'));
  const apply = h('button', { type: 'button', className: 'fp-btn fp-btn-primary' });
  const selected = new Map<PreviousField, UndoDetail>();
  function update() {
    const conflict = new Set([...selected.values()].map(d => d.element)).size !== selected.size;
    message.textContent = conflict ? t('resumeFill.conflict') : '';
    apply.disabled = conflict || !selected.size || recheck.disabled;
    apply.replaceChildren(svgIcon('undo', 14), t('review.undo', { n: selected.size }));
  }
  function render(items: PreviousField[]) {
    selected.clear();
    const scroll = list.scrollTop;
    list.replaceChildren();
    let group: HTMLElement = list;
    let lastOrder: number | undefined;
    for (const row of items) {
      const step = row.step;
      const away = step && !step.current;
      if (step && lastOrder !== step.order) {
        lastOrder = step.order;
        const summary = h('summary', undefined,
          [t('resumeFill.step', { n: step.order }), step.title, step.current && t('resumeFill.here')].filter(Boolean).join(' · '));
        const section = h('details', { className: step.current ? 'active' : '' }, summary);
        section.open = step.current || !items.some(item => item.step?.current);
        if (away) section.append(h('p', undefined, t('resumeFill.away')));
        list.append(section);
        group = section;
      }
      const { original, options, confident } = row;
      const { saved } = original;
      const check = h('input', { type: 'checkbox' });
      const title = [original.form !== step?.title && original.form, original.label].filter(Boolean).join(' · ');
      const article = h('article', undefined, h('label', undefined, check, h('bdi', undefined, title)));
      const compare = h('dl');
      const reason = h('p');
      const choose = h('select', { 'aria-label': t('resumeFill.match') + ' · ' + title },
        h('option', { value: '' }, t('resumeFill.confirm')),
        ...options.map(({ field }, i) => h('option', { value: String(i) },
          [String(i + 1), field.form, field.label, safeFieldHint(field.element.getAttribute('name') || field.element.id)].filter(Boolean).join(' · '))));
      if (confident) choose.value = '0';
      else if (options.length) article.append(choose);
      function cell(key: string, value?: string) {
        const text = value === undefined ? t('recovery.unknown') : saved.kind === 'checkbox'
          ? t(value === 'true' ? 'recovery.checked' : 'recovery.unchecked') : value || t('recovery.empty');
        return h('div', undefined, h('dt', undefined, t('recovery.' + key)), h('dd', { dir: 'auto' }, text));
      }
      function show() {
        selected.delete(row);
        const option = choose.value ? options[Number(choose.value)] : undefined;
        const detail = option?.detail;
        check.checked = false;
        check.disabled = !detail?.retryable;
        check.onchange = () => {
          if (check.checked && detail?.retryable) selected.set(row, detail);
          else selected.delete(row);
          update();
        };
        article.className = detail?.retryable ? 'ready' : '';
        compare.replaceChildren(cell('before', saved.before), cell('after', saved.after), cell('current', detail?.current ?? option?.current));
        const key = original.edited || option?.edited ? 'resumeFill.edited' : away ? undefined : !options.length ? 'resumeFill.absent' :
          !option ? 'resumeFill.confirm' : 'recovery.' + (detail?.reason ?? 'unavailable');
        if (key) reason.replaceChildren(svgIcon(detail?.retryable ? 'check' : 'warn', 14), t(key));
        update();
      }
      choose.onchange = show;
      show();
      article.append(compare, reason);
      group.append(article);
    }
    list.scrollTop = scroll;
    update();
  }
  const dialog = h('dialog', { className: 'fp-scope', 'aria-labelledby': 'title' },
    h('header', undefined, h('bdi', undefined, location.origin), h('small', undefined, t('resumeFill.expiry'))),
    h('div', undefined, h('h2', { id: 'title' }, t(rows.some(row => row.step) ? 'resumeFill.steps' : 'resumeFill.title')), h('p', undefined, t('resumeFill.hint'))),
    list, message, h('footer', undefined, recheck, cancel, apply));
  applyElementDirection(dialog, locale);
  root.append(h('style', undefined, undoReviewStyles + `
    select { width:100%; margin-top:8px; padding:6px; border:1px solid var(--fp-line); border-radius:6px;
      font:inherit; background:var(--fp-surface); color:var(--fp-ink) }
    [role=status]:empty, article p:empty { display:none }
    summary { cursor:pointer; padding:10px 12px; background:var(--fp-sunken); font-weight:600 }
    .active summary { background:var(--fp-tint); color:var(--fp-link) }
    details + details { border-block-start:1px solid var(--fp-line) }
    details > p { padding:10px 12px 0 }
  `), dialog);
  render(rows);
  return new Promise(resolve => {
    function finish(result: ReviewedField[] | null) {
      signal.removeEventListener('abort', dismiss);
      dialog.close();
      host.remove();
      resolve(result);
    }
    function dismiss() { finish(null); }
    dialog.oncancel = cancel.onclick = dismiss;
    recheck.onclick = async event => {
      if (!event.isTrusted || signal.aborted) return;
      recheck.disabled = apply.disabled = true;
      try {
        const next = await scan();
        if (!next.length || signal.aborted) return dismiss();
        render(next);
        message.textContent = t('recovery.updated');
      } catch { dismiss(); }
      finally { recheck.disabled = false; }
    };
    apply.onclick = event => {
      if (event.isTrusted && !signal.aborted && !apply.disabled) finish(Array.from(selected, ([row, detail]) => ({ row, detail })));
    };
    signal.addEventListener('abort', dismiss, { once: true });
    document.body.append(host);
    dialog.showModal();
  });
}
