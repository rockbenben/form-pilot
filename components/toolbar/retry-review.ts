import { MAX_FIELD_SIZE } from '@/lib/capture/sensitive';
import { accepts } from '@/lib/engine/manual-forms';
import type { RetryEdit, RetryRow } from '@/lib/engine/retry-fields';
import { applyElementDirection, type Locale, type TranslateFn } from '@/lib/i18n/core';
import { h, svgIcon } from '@/lib/ui/dom-icons';
import { ensureInjectStyles } from '@/lib/ui/inject-css';
import { describeMatch } from '@/lib/ui/match-description';

const styles = `
  dialog.fp-scope { width:min(500px,94vw); max-height:92dvh; box-sizing:border-box; padding:18px;
    border:0; border-radius:16px; background:var(--fp-surface); box-shadow:var(--fp-shadow);
    text-align:start; overflow-wrap:anywhere }
  dialog[open] { display:flex; flex-direction:column; gap:10px }
  dialog::backdrop { background:rgba(15,23,42,.4) }
  header,footer,label { display:flex; align-items:center; gap:8px }
  header,footer { flex-wrap:wrap; justify-content:space-between }
  header { color:var(--fp-link); font-weight:600 }
  h2,h3,p { margin:0 }
  h2 { font-size:18px }
  p,small { color:var(--fp-ink-2); font-size:12px }
  .groups { min-height:90px; overflow:auto; overscroll-behavior:contain; border:1px solid var(--fp-line);
    border-radius:10px; scroll-padding-block-start:38px }
  h3 { position:sticky; inset-block-start:0; background:var(--fp-sunken); padding:8px 12px; font-size:13px; z-index:1 }
  article { padding:10px 12px }
  article + article { border-block-start:1px solid var(--fp-line) }
  label { font-weight:600; cursor:pointer }
  input[type=checkbox] { margin:0; width:16px; height:16px; flex:none; accent-color:var(--fp-primary) }
  .editor,.fp-scope button.candidate { display:block; width:100%; box-sizing:border-box; margin-block-start:7px;
    border-radius:8px; padding:7px 9px; border:1px solid var(--fp-line); font:inherit;
    background:var(--fp-surface); text-align:start; color:var(--fp-ink) }
  .editor:focus-visible { outline:2px solid var(--fp-primary); outline-offset:1px }
  .editor[aria-invalid=true] { border-color:var(--fp-warning) }
  textarea { resize:vertical; min-height:48px }
  small { display:block; margin-block-start:4px }
  .notice { color:var(--fp-warning) }
  .candidate bdi { white-space:pre-wrap }
  .fp-scope button.candidate[aria-pressed=true] { background:var(--fp-tint); border-color:var(--fp-primary) }
  .fp-scope button.candidate:hover { background:var(--fp-fill-hover) }
  .fp-scope button:disabled,.editor:disabled { opacity:.55; cursor:default }
  footer { justify-content:flex-end }
`;

function display(row: RetryRow, value: string, t: TranslateFn) {
  return row.kind === 'checkbox' ? t('preview.yes') : value;
}

function editorFor(row: RetryRow, t: TranslateFn) {
  const attrs = { className: 'editor', 'aria-label': row.label, autocomplete: 'off', dir: 'auto' };
  if (row.choices) {
    return h('select', attrs, h('option', { value: '' }, t('retry.choose')),
      ...row.choices.map(value => h('option', { value }, display(row, value, t))));
  }
  const placeholder = row.cascade ? 'A / B / C' : row.kind === 'date' ? 'YYYY-MM-DD' : t('retry.placeholder');
  return row.element instanceof HTMLTextAreaElement
    ? h('textarea', { ...attrs, placeholder, rows: '3' })
    : h('input', { ...attrs, type: 'text', placeholder });
}

type Selection = { edits: RetryEdit[]; remember: boolean };

export function reviewRetries(rows: RetryRow[], profile: string, locale: Locale, t: TranslateFn,
  signal: AbortSignal): Promise<Selection | null> {
  if (!rows.length || signal.aborted) return Promise.resolve(null);
  const host = h('div');
  const root = host.attachShadow({ mode: 'closed' });
  ensureInjectStyles(root);
  const list = h('div', { className: 'groups' });
  const groups = new Map<string, HTMLElement>();
  const remember = h('input', { type: 'checkbox', checked: true });
  const cancel = h('button', { type: 'button', className: 'fp-btn fp-btn-text' }, t('dialog.cancel'));
  const apply = h('button', { type: 'button', className: 'fp-btn fp-btn-primary' });
  const fields = rows.map((row, i) => {
    let section = groups.get(row.form);
    if (!section) {
      section = h('section', undefined, h('h3', undefined, h('bdi', undefined, row.form)));
      groups.set(row.form, section);
      list.append(section);
    }
    const check = h('input', { type: 'checkbox', checked: true, autofocus: i === 0 });
    const editor = editorFor(row, t);
    const values = new Set(row.options.map(option => option.value));
    if (row.kind !== 'checkbox' && values.size === 1 && row.options[0].evidence?.reason !== 'label') editor.value = row.options[0].value;
    const notice = h('small', { className: 'notice', id: 'notice-' + i });
    editor.setAttribute('aria-describedby', notice.id);
    const buttons = row.options.map(({ value, site, evidence }) => {
      const info = evidence && describeMatch(evidence, t);
      return h('button', {
        type: 'button', className: 'candidate',
        onClick: e => {
          if (!e.isTrusted) return;
          editor.value = value;
          update();
          editor.focus();
        },
      }, h('bdi', undefined, display(row, value, t)), site && h('small', undefined, h('bdi', { dir: 'ltr' }, site)),
      info && h('small', undefined, [info.confidence, info.basis, info.detail].filter(Boolean).join(' · ')));
    });
    section.append(h('article', undefined, h('label', undefined, check, h('bdi', undefined, row.label)),
      editor, notice, ...buttons));
    check.onchange = editor.oninput = editor.onchange = update;
    // Validate the draft against the reviewed constraints. Live page changes
    // are checked per field at retry time, so one stale field cannot block others.
    const probe = row.element.cloneNode(false);
    const valid = (value: string) => {
      if (row.choices) return row.choices.includes(value);
      if (row.kind === 'custom-select') return !!value.trim() && value.length <= MAX_FIELD_SIZE;
      if (row.kind === 'date') {
        const date = document.createElement('input');
        date.type = value.length === 7 ? 'month' : 'date';
        date.value = value;
        return !!value && date.value === value;
      }
      return (probe instanceof HTMLInputElement || probe instanceof HTMLTextAreaElement) && accepts(probe, value);
    };
    return { row, check, editor, buttons, notice, values, valid };
  });

  function update() {
    const edits: RetryEdit[] = [];
    let count = 0;
    for (const { row, check, editor, buttons, notice, values, valid } of fields) {
      const value = editor.value;
      editor.disabled = !check.checked;
      buttons.forEach((button, i) => {
        button.disabled = !check.checked;
        button.setAttribute('aria-pressed', String(row.options[i].value === value));
      });
      const invalid = check.checked && !valid(value);
      editor.setAttribute('aria-invalid', String(invalid));
      notice.textContent = !invalid ? '' : value ? t('retry.invalid') :
        values.size || row.choices ? t('retry.choose') : t('retry.noCandidate');
      if (!check.checked) continue;
      count++;
      if (!invalid) edits.push({ row, value });
    }
    apply.disabled = !count || count !== edits.length;
    apply.replaceChildren(svgIcon('bolt', 14), t('retry.apply', { n: count }));
    return edits;
  }

  const dialog = h('dialog', { className: 'fp-scope', 'aria-labelledby': 'title', 'aria-describedby': 'hint' },
    h('header', undefined, h('bdi', undefined, location.origin), profile && h('bdi', undefined, profile)),
    h('h2', { id: 'title' }, t('retry.title')), h('p', { id: 'hint' }, t('retry.hint')), list,
    h('label', undefined, remember, t('retry.remember')), h('footer', undefined, cancel, apply));
  applyElementDirection(dialog, locale);
  root.append(h('style', undefined, styles), dialog);
  update();
  return new Promise(resolve => {
    function finish(selection: Selection | null) {
      signal.removeEventListener('abort', dismiss);
      dialog.close();
      host.remove();
      resolve(selection);
    }
    function dismiss() { finish(null); }
    dialog.oncancel = cancel.onclick = dismiss;
    apply.onclick = event => {
      if (!event.isTrusted || signal.aborted) return;
      const edits = update();
      if (!apply.disabled) finish({ edits, remember: remember.checked });
    };
    signal.addEventListener('abort', dismiss, { once: true });
    document.body.append(host);
    dialog.showModal();
  });
}
