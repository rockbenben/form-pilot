import type { UndoDetail } from '@/lib/engine/fill-undo';
import type { ResultGroup } from '@/lib/engine/form-results';
import { applyElementDirection, type Locale, type TranslateFn } from '@/lib/i18n/core';
import { h, svgIcon } from '@/lib/ui/dom-icons';
import { ensureInjectStyles } from '@/lib/ui/inject-css';

export const undoReviewStyles = `
  dialog.fp-scope { width:min(580px,94vw); max-height:90dvh; box-sizing:border-box; padding:18px;
    text-align:start; overflow-wrap:anywhere; border:0; border-radius:16px;
    background:var(--fp-surface); box-shadow:var(--fp-shadow) }
  dialog[open] { display:flex; flex-direction:column; gap:12px }
  dialog::backdrop { background:rgba(15,23,42,.42) }
  header,footer,label,p { display:flex; align-items:center; gap:8px }
  header,footer { flex-wrap:wrap; justify-content:space-between }
  header { color:var(--fp-link); font-weight:600 }
  h2,h3,p,dd { margin:0 }
  h2 { font-size:18px; margin-bottom:4px }
  small,dt,p { color:var(--fp-ink-2); font-size:12px; line-height:1.5 }
  main { min-height:94px; overflow:auto; overscroll-behavior:contain; scroll-padding-block-start:40px;
    border-radius:10px; border:1px solid var(--fp-line) }
  h3 { position:sticky; top:0; background:var(--fp-sunken); padding:9px 12px; font-size:13px; z-index:1 }
  article { padding:12px }
  article + article { border-block-start:1px solid var(--fp-line) }
  label { font-weight:600; cursor:pointer }
  label:has(:disabled) { cursor:default }
  input[type=checkbox] { margin:0; width:16px; height:16px; flex:none; accent-color:var(--fp-primary) }
  dl { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:1px; margin:9px 0;
    border-radius:8px; border:1px solid var(--fp-line); background:var(--fp-line); overflow:hidden }
  dl div { background:var(--fp-surface); padding:7px 10px }
  dd { font-size:13px; max-height:7em; overflow:auto; white-space:pre-wrap; margin-top:3px }
  article.ready dl div:first-child { background:var(--fp-tint) }
  p svg { color:var(--fp-warning) }
  .ready p svg { color:var(--fp-success) }
  footer .fp-btn-primary { margin-inline-start:auto }
  .fp-scope button:disabled { opacity:.55; cursor:default }
  @media (max-width:420px) { dl { grid-template-columns:1fr } dl div { display:flex; align-items:baseline; gap:10px } dt { flex:none } }
`;

// Keep the values inside a closed shadow root. The page-facing result list
// only needs field labels and whether the review action is available.
export function reviewUndo(groups: ResultGroup[], inspect: (el: Element) => UndoDetail,
  locale: Locale, t: TranslateFn, signal: AbortSignal): Promise<UndoDetail[] | null> {
  if (signal.aborted || !groups.length) return Promise.resolve(null);
  const host = h('div');
  const root = host.attachShadow({ mode: 'closed' });
  ensureInjectStyles(root);
  const list = h('main');
  const notice = h('small', { role: 'status' });
  const checkAgain = h('button', { type: 'button', className: 'fp-btn fp-btn-tint', autofocus: true }, t('recovery.recheck'));
  const cancel = h('button', { type: 'button', className: 'fp-btn fp-btn-text' }, t('dialog.cancel'));
  const apply = h('button', { type: 'button', className: 'fp-btn fp-btn-primary' });
  const selected = new Set<UndoDetail>();
  function update() {
    apply.disabled = !selected.size;
    apply.replaceChildren(svgIcon('undo', 14), t('recovery.apply', { n: selected.size }));
  }
  function render() {
    const scroll = list.scrollTop;
    selected.clear();
    list.replaceChildren();
    for (const group of groups) {
      const all = h('input', { type: 'checkbox', 'aria-label': t('review.groupSelect', { form: group.label }) });
      const section = h('section', undefined, h('h3', undefined, h('label', undefined, all, h('bdi', undefined, group.label))));
      const inputs = new Map<UndoDetail, HTMLInputElement>();
      function sync() {
        let count = 0;
        for (const [detail, box] of inputs) {
          box.checked = selected.has(detail);
          if (box.checked) count++;
        }
        all.disabled = inputs.size === 0;
        all.checked = count > 0 && count === inputs.size;
        all.indeterminate = count > 0 && count < inputs.size;
        update();
      }
      for (const { element, label } of group.rows) {
        const detail = inspect(element);
        const check = h('input', { type: 'checkbox', disabled: !detail.retryable });
        if (detail.retryable) inputs.set(detail, check);
        check.onchange = () => {
          if (detail.retryable && check.checked) selected.add(detail);
          else selected.delete(detail);
          sync();
        };
        function cell(key: 'before' | 'after' | 'current') {
          const raw = detail[key];
          const value = raw === undefined ? t('recovery.unknown') :
            detail.checkbox ? t(raw === 'true' ? 'recovery.checked' : 'recovery.unchecked') :
            raw || t('recovery.empty');
          return h('div', undefined, h('dt', undefined, t('recovery.' + key)), h('dd', { dir: 'auto' }, value));
        }
        const ok = detail.retryable || detail.reason === 'restored';
        section.append(h('article', { className: ok ? 'ready' : '' },
          h('label', undefined, check, h('bdi', undefined, label)),
          h('dl', undefined, cell('before'), cell('after'), cell('current')),
          h('p', undefined, svgIcon(ok ? 'check' : 'warn', 15), t('recovery.' + detail.reason))));
      }
      all.onchange = () => {
        for (const detail of inputs.keys()) {
          if (all.checked) selected.add(detail);
          else selected.delete(detail);
        }
        sync();
      };
      sync();
      list.append(section);
    }
    list.scrollTop = scroll;
  }
  const dialog = h('dialog', { className: 'fp-scope', 'aria-labelledby': 'title', 'aria-describedby': 'hint' },
    h('header', undefined, h('bdi', undefined, location.origin), notice),
    h('div', undefined, h('h2', { id: 'title' }, t('recovery.title')), h('p', { id: 'hint' }, t('recovery.hint'))),
    list, h('footer', undefined, checkAgain, cancel, apply));
  applyElementDirection(dialog, locale);
  root.append(h('style', undefined, undoReviewStyles), dialog);
  render();
  return new Promise(resolve => {
    function finish(details: UndoDetail[] | null) {
      signal.removeEventListener('abort', dismiss);
      dialog.close();
      host.remove();
      resolve(details);
    }
    function dismiss() { finish(null); }
    dialog.oncancel = cancel.onclick = dismiss;
    checkAgain.onclick = event => {
      if (!event.isTrusted || signal.aborted) return;
      render();
      notice.textContent = t('recovery.updated');
    };
    apply.onclick = event => {
      if (event.isTrusted && !signal.aborted && selected.size) finish([...selected]);
    };
    signal.addEventListener('abort', dismiss, { once: true });
    document.body.append(host);
    dialog.showModal();
  });
}
