import type { FixEdit as Edit } from '@/lib/engine/flow-fixes';
import type { CheckField, CheckStep } from '@/lib/engine/flow-check';
import { applyElementDirection, type Locale, type TranslateFn } from '@/lib/i18n/core';
import { h, svgIcon } from '@/lib/ui/dom-icons';
import { ensureInjectStyles } from '@/lib/ui/inject-css';
import { undoReviewStyles } from './undo-review';

type Destination = { step: CheckStep; field: CheckField };

const hasIssue = (field: CheckField) => field.missing || field.failed || field.invalid;

const styles = undoReviewStyles + `
  .overview, .heading, .counts, article { display:flex; align-items:center; gap:8px }
  .overview, .heading, .counts { flex-wrap:wrap }
  .overview, .heading { justify-content:space-between }
  .overview h2 { margin:0 }
  .counts { font-size:12px; line-height:1.5; color:var(--fp-ink-2) }
  progress { display:block; width:100%; height:8px; margin:6px 0; accent-color:var(--fp-primary) }
  .heading b, .field { flex:1; min-width:0 }
  summary { cursor:pointer; padding:10px 12px; background:var(--fp-sunken); font-size:13px }
  summary::marker { color:var(--fp-ink-2) }
  summary .heading { display:inline-flex; width:calc(100% - 22px); vertical-align:middle }
  .current summary { background:var(--fp-tint); color:var(--fp-link) }
  details + details { border-block-start:1px solid var(--fp-line) }
  article { padding:10px 12px }
  .field { display:grid; gap:3px; font-size:13px }
  .field bdi { white-space:pre-wrap; max-height:6em; overflow:auto }
  .field small { display:flex; align-items:center; gap:5px; flex-wrap:wrap }
  .edited { background:var(--fp-tint); color:var(--fp-link); border-radius:5px; padding:1px 5px }
  .issue svg { color:var(--fp-warning) }
  .ok svg { color:var(--fp-success) }
  article button { max-width:42%; white-space:normal; height:auto }
  .field select, .field input:not([type=checkbox]) {
    width:100%; min-width:0; box-sizing:border-box; border:1px solid var(--fp-line); border-radius:6px;
    font:inherit; color:var(--fp-ink); background:var(--fp-surface); padding:7px; margin-top:4px }
  .field label { min-height:24px }
  .field input:disabled,.field select:disabled { opacity:.55 }
  .field .recommend { color:var(--fp-link) }
  [role=status]:empty, [hidden] { display:none }
  summary:focus-visible { outline:2px solid var(--fp-primary); outline-offset:-2px }
`;

export async function reviewSteps(scan: () => Promise<CheckStep[]>, locale: Locale,
  t: TranslateFn, signal: AbortSignal, apply: (edits: Edit[]) => Promise<string>): Promise<Destination | null> {
  const initial = await scan();
  if (signal.aborted || !initial.length) return null;
  const host = h('div');
  const root = host.attachShadow({ mode: 'closed' });
  ensureInjectStyles(root);
  const overview = h('div');
  const hint = h('p', undefined, t('flow.snapshot'));
  const list = h('main');
  const message = h('p', { role: 'status' });
  const recheck = h('button', { type: 'button', className: 'fp-btn fp-btn-tint', autofocus: true }, t('recovery.recheck'));
  const close = h('button', { type: 'button', className: 'fp-btn fp-btn-text' }, t('toolbar.close'));
  const start = h('button', { type: 'button', className: 'fp-btn fp-btn-primary' }, t('fix.start'));
  const footer = h('footer');
  const dialog = h('dialog', { className: 'fp-scope', 'aria-labelledby': 'title' },
    h('header', undefined, h('bdi', undefined, location.origin)), overview, hint, list,
    message, footer);
  applyElementDirection(dialog, locale);
  root.append(h('style', undefined, styles), dialog);

  return new Promise(resolve => {
    function finish(result: Destination | null) {
      signal.removeEventListener('abort', dismiss);
      dialog.close();
      host.remove();
      resolve(result);
    }
    function dismiss() { finish(null); }

    const titleOf = (step: CheckStep) => [t('resumeFill.step', { n: step.order }), step.title].filter(Boolean).join(' · ');
    const display = (field: CheckField, value: string) =>
      field.fix?.kind === 'checkbox' && value === 'true' ? t('recovery.checked') : value;
    const editable = (field: CheckField) => field.fix && (field.fix.pending || (!field.fix.locked && hasIssue(field)));

    function edit(steps: CheckStep[]) {
      const all = h('input', { type: 'checkbox' });
      const rows: { input: HTMLInputElement; step: CheckStep; field: CheckField; selected: HTMLInputElement; read: () => string | null }[] = [];
      const editor = h('main');
      const cancel = h('button', { type: 'button', className: 'fp-btn fp-btn-text' }, t('dialog.cancel'));
      const next = h('button', { type: 'button', className: 'fp-btn fp-btn-primary' });
      const back = h('button', { type: 'button', className: 'fp-btn fp-btn-text' }, t('fix.back'));
      const confirm = h('button', { type: 'button', className: 'fp-btn fp-btn-primary' });
      function update() {
        const selected = rows.filter(row => row.selected.checked);
        all.checked = selected.length === rows.length;
        all.indeterminate = !!selected.length && selected.length < rows.length;
        next.disabled = !selected.length;
        next.textContent = t('retry.preview', { n: selected.length });
        message.textContent = '';
      }
      for (const step of steps) {
        const fields = step.fields.filter(editable);
        if (!fields.length) continue;
        editor.append(h('h3', undefined, titleOf(step), step.current && ' · ' + t('resumeFill.here')));
        for (const field of fields) {
          const fix = field.fix!;
          const selected = h('input', { type: 'checkbox' });
          const custom = !fix.choices?.length && fix.kind !== 'checkbox';
          const options = custom ? fix.options : fix.choices?.length ? fix.choices : ['true'];
          const select = h('select', { 'aria-label': t('fix.recommend') + ' · ' + field.label },
            h('option', { value: '' }, custom ? t('retry.custom') : t('retry.choose')),
            ...options.map(value => h('option', { value }, display(field, value))));
          const type = fix.kind && ['email', 'url', 'date', 'month', 'week', 'time', 'datetime-local'].includes(fix.kind) ? fix.kind : 'text';
          const input = h('input', { type, 'aria-label': field.label,
            dir: 'auto', autocomplete: 'off', placeholder: t('retry.placeholder') });
          const remove = h('input', { type: 'checkbox' });
          const initial = fix.pending ?? (fix.options.length === 1 ? fix.options[0] : '');
          input.value = initial;
          if (options.includes(initial)) select.value = initial;
          const read = () => remove.checked ? null : (custom ? input.value : select.value);
          const item = h('div', { className: 'field' }, h('label', undefined, selected, h('bdi', undefined, field.label)),
            !fix.locked && field.invalid && field.filled && h('small', undefined, t('fix.replace'), field.value && h('bdi', undefined, field.value)),
            fix.pending && h('small', undefined, t('fix.pending'), h('bdi', undefined, display(field, fix.pending))),
            !fix.locked && !options.length && h('small', undefined, t('retry.noCandidate')),
            !fix.locked && custom && options.length === 1 && options[0] !== fix.pending && h('small', undefined, t('fix.recommend'), h('bdi', undefined, options[0])),
            !fix.locked && (!custom || options.length > 1) && select, !fix.locked && custom && input,
            fix.pending && h('label', undefined, remove, t('fix.cancel')));
          function sync() {
            input.disabled = select.disabled = remove.checked;
            selected.checked = true;
            update();
          }
          remove.checked = !!fix.locked;
          remove.disabled = !!fix.locked;
          remove.onchange = sync;
          select.onchange = () => {
            input.value = select.value;
            sync();
            if (!select.value && custom) input.focus();
          };
          input.oninput = () => {
            select.value = options.includes(input.value) ? input.value : '';
            sync();
          };
          selected.onchange = update;
          rows.push({ input, step, field, selected, read });
          editor.append(h('article', undefined, item));
        }
      }
      function showEditor() {
        all.onchange = () => {
          for (const row of rows) row.selected.checked = all.checked;
          update();
        };
        overview.replaceChildren(h('div', { className: 'overview' }, h('h2', { id: 'title' }, t('fix.start')),
          rows.length > 1 && h('label', undefined, all, t('preview.all'))));
        hint.hidden = false;
        hint.textContent = t('fix.hint');
        dialog.querySelector('main')!.replaceWith(editor);
        footer.replaceChildren(cancel, next);
        update();
        rows[0].selected.focus();
      }
      cancel.onclick = () => {
        editor.replaceWith(list);
        render(steps);
        message.textContent = '';
        start.focus();
      };
      back.onclick = showEditor;
      next.onclick = () => {
        const preview = h('main');
        const edits: Edit[] = [];
        let group: CheckStep | undefined;
        for (const { input, selected, field, step, read } of rows) {
          if (!selected.checked) continue;
          const value = read();
          if (value !== null && input.isConnected && !input.reportValidity()) return;
          if (value !== null && !value.trim()) {
            message.textContent = t('retry.invalid');
            selected.focus();
            return;
          }
          if (group !== step) {
            preview.append(h('h3', undefined, titleOf(step), step.current && ' · ' + t('resumeFill.here')));
            group = step;
          }
          preview.append(h('article', undefined, h('div', { className: 'field' },
            h('strong', undefined, field.label), value !== null && field.invalid && field.filled &&
              h('small', undefined, t('fix.replace'), field.value && h('bdi', undefined, field.value)),
            value === null ? t('fix.cancel') : h('bdi', undefined, display(field, value)),
            !step.current && value !== null && h('small', undefined, t('fix.pending')))));
          edits.push({ order: step.order, key: field.key, value });
        }
        overview.replaceChildren(h('h2', { id: 'title' }, t('fix.preview')));
        editor.replaceWith(preview);
        confirm.textContent = t('fix.confirm', { n: edits.length });
        confirm.onclick = event => {
          if (event.isTrusted && !signal.aborted && !confirm.disabled) void refresh(edits);
        };
        footer.replaceChildren(back, confirm);
        message.textContent = '';
        back.focus();
      };
      showEditor();
    }

    function render(steps: CheckStep[]) {
      const fields = steps.flatMap(step => step.fields);
      start.hidden = !fields.some(editable);
      start.onclick = () => edit(steps);
      footer.replaceChildren(recheck, start, close);
      hint.textContent = t('flow.snapshot');
      const filled = fields.filter(field => field.filled).length;
      const issues = fields.filter(hasIssue).length;
      const counts = h('div', { className: 'counts' });
      if (issues) {
        counts.append(h('b', { className: 'issue' }, svgIcon('warn', 12), ' ', t('flow.issues'), ' ', String(issues)));
        for (const [key, caption] of [['missing', 'flow.missing'], ['invalid', 'flow.invalid'], ['failed', 'review.failed']] as const) {
          const n = fields.filter(field => field[key]).length;
          if (n) counts.append(h('span', undefined, t(caption), ' ', String(n)));
        }
      } else if (fields.length) {
        counts.append(h('p', { className: 'ok' }, svgIcon('check', 14), t('flow.ready')));
      } else counts.append(t('preview.empty'));
      overview.replaceChildren(h('div', { className: 'overview' }, h('h2', { id: 'title' }, t('flow.check')),
        h('span', undefined, t('flow.progress'), ' ', h('bdi', undefined, filled + ' / ' + fields.length))),
        h('progress', { 'aria-label': t('flow.progress'), max: String(fields.length || 1), value: String(filled) }), counts);
      hint.hidden = steps.every(step => step.current);
      const scroll = list.scrollTop;
      list.replaceChildren();
      for (const step of steps) {
        const title = titleOf(step);
        const n = step.fields.filter(hasIssue).length;
        const done = step.fields.filter(field => field.filled).length;
        const summary = h('summary', undefined, h('span', { className: 'heading' },
          h('b', undefined, h('bdi', undefined, title)),
          h('small', undefined, t(step.current ? 'resumeFill.here' : 'flow.last')),
          n > 0 && h('small', { className: 'issue' }, svgIcon('warn', 12), ' ', t('flow.issues'), ' ', String(n)),
          h('bdi', undefined, done + ' / ' + step.fields.length)));
        const section = h('details', { className: step.current ? 'current' : '', open: step.current || n > 0 || step.fields.some(f => f.fix?.pending) }, summary);
        for (const field of step.fields) {
          const labels = [field.missing && t('flow.missing'), field.invalid && t('flow.invalid'),
            field.failed && t('review.failed')].filter(Boolean);
          const status = h('small', { className: labels.length ? 'issue' : 'ok' },
            labels.length ? svgIcon('warn', 13) : field.filled && svgIcon('check', 13),
            field.unavailable ? t('review.unavailable') : labels.join(' · ') || t(field.filled ? 'review.filled' : 'review.empty'),
            field.edited && h('span', { className: 'edited' }, t('review.edited')));
          const action = h('button', { type: 'button', className: 'fp-btn fp-btn-text',
            'aria-label': title + ' · ' + t('review.locate', { field: field.label }),
            onClick: event => {
              if (event.isTrusted && !signal.aborted && !recheck.disabled) finish({ step, field });
            },
          }, svgIcon('locate', 14), t(step.current ? 'bubble.locate' : 'flow.return'));
          const fix = field.fix;
          const suggestions = fix?.options.filter(value => value !== fix.pending).map(value => display(field, value));
          section.append(h('article', undefined, h('div', { className: 'field' },
            h('strong', undefined, h('bdi', undefined, field.label)),
            step.current && field.value && h('bdi', undefined, field.value), status,
            fix?.pending && h('small', { className: 'recommend' }, t('fix.pending'), h('bdi', undefined, display(field, fix.pending))),
            !!suggestions?.length && h('small', { className: 'recommend' }, t('fix.recommend'), h('bdi', undefined, suggestions.join(' · '))),
            fix?.locked && !field.unavailable && h('small', undefined, t('fix.locked'))), action));
        }
        list.append(section);
      }
      list.scrollTop = scroll;
    }

    dialog.oncancel = event => {
      if (recheck.disabled) event.preventDefault();
      else dismiss();
    };
    close.onclick = dismiss;
    recheck.onclick = event => {
      if (event.isTrusted && !signal.aborted) void refresh();
    };
    async function refresh(edits?: Edit[]) {
      if (recheck.disabled) return;
      recheck.disabled = true;
      footer.inert = list.inert = true;
      try {
        const result = edits ? await apply(edits) : t('recovery.updated');
        if (signal.aborted) return;
        const steps = await scan();
        if (!dialog.open) return;
        if (!steps.length || signal.aborted) return dismiss();
        if (edits) dialog.querySelector('main')!.replaceWith(list);
        render(steps);
        message.textContent = result;
      } catch {
        if (edits) {
          dialog.querySelector('main')!.replaceWith(list);
          footer.replaceChildren(recheck, close);
          list.replaceChildren();
        }
        message.textContent = t('preview.failed');
      } finally {
        footer.inert = list.inert = false;
        recheck.disabled = false;
        if (dialog.open) recheck.focus();
      }
    }
    render(initial);
    signal.addEventListener('abort', dismiss, { once: true });
    document.body.append(host);
    dialog.showModal();
  });
}
