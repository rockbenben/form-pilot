import { describeMatch } from '@/lib/ui/match-description';
import type { MatchEvidence } from '@/lib/engine/match-evidence';
import type { ManualRow, Suggestion } from '@/lib/engine/manual-forms';
import { applyElementDirection, type Locale, type TranslateFn } from '@/lib/i18n/core';
import { h, svgIcon } from '@/lib/ui/dom-icons';
import { ensureInjectStyles } from '@/lib/ui/inject-css';

function explanation(evidence: MatchEvidence | undefined, t: TranslateFn) {
  if (!evidence) return;
  const { confidence, basis, detail } = describeMatch(evidence, t);
  return h('span', { className: 'basis' }, h('b', { className: evidence.level }, confidence), ' · ', basis,
    detail && h('span', { className: 'detail' }, detail));
}

export function reviewManualRows(rows: ManualRow[], profile: string, locale: Locale, t: TranslateFn,
  signal: AbortSignal) {
  const auto = h('input', { type: 'checkbox', checked: true });
  const cross = h('input', { type: 'checkbox' });
  auto.onchange = () => {
    cross.disabled = !auto.checked;
    if (!auto.checked) cross.checked = false;
  };
  const checks = rows.map(() => h('input', { type: 'checkbox', checked: true }));
  const list = h('div', { className: 'answers' }, ...rows.map((row, i) =>
    h('label', undefined, checks[i], h('span', undefined,
      h('bdi', undefined, row.reviewLabel || row.label),
      row.previous !== undefined && h('span', { className: 'before' }, t('match.previous'), ' · ',
        h('bdi', undefined, row.previous)),
      row.cleared ? h('strong', { className: 'clear' }, t('match.clear')) :
        h('strong', undefined, row.previous !== undefined && t('match.changed') + ' · ',
          h('bdi', undefined, row.displayValue || row.value)),
      explanation(row.evidence, t)))));
  const settings = h('div', { className: 'automatic' },
    rows.some(row => row.cleared) && h('p', undefined, t('match.clearHint')),
    rows.some(row => !row.cleared) && h('div', undefined,
    h('label', undefined, auto, h('span', undefined, h('strong', undefined, t('toolbar.manualAuto')),
      t('toolbar.contextHint'))),
    h('label', undefined, cross, h('span', undefined, h('strong', undefined, t('toolbar.crossAuto')),
      t('toolbar.crossHint')))));
  return showReview(profile, locale, t, signal, {
    title: t('toolbar.manualTitle'), hint: t('toolbar.manualHint'), action: t('toolbar.manualSave'),
    list, settings, selection: () => ({
      rows: rows.filter((_, i) => checks[i].checked), auto: auto.checked, cross: cross.checked,
    }),
  });
}

export function chooseAnswers(rows: Suggestion[], profile: string, locale: Locale, t: TranslateFn,
  signal: AbortSignal) {
  const remember = h('input', { type: 'checkbox', checked: true });
  const settings = h('label', { className: 'automatic' }, remember,
    h('span', undefined, h('strong', undefined, t(rows.some(row => row.ask) ? 'policy.remember' : 'toolbar.rememberChoice')),
      t('toolbar.contextHint')));
  const groups = rows.map((row, i) => {
    const name = 'answer-' + i;
    const choices = row.options.map(() => h('input', { type: 'radio', name }));
    const group = h('fieldset', undefined, h('legend', undefined, row.label, explanation(row.evidence, t)),
      ...row.options.map((option, j) => h('label', undefined, choices[j],
        h('span', undefined, h('strong', { dir: 'auto' }, option.value), h('bdi', undefined, option.site),
          row.options.length > 1 && explanation(option.evidence, t)))),
      h('label', undefined, h('input', { type: 'radio', name, checked: true, autofocus: i === 0 }), t('toolbar.skipAnswer')));
    return { group, choices };
  });
  return showReview(profile, locale, t, signal, {
    cancel: t('dialog.cancel'), title: t('toolbar.choiceTitle'), hint: t('toolbar.choiceHint'), action: t('toolbar.applyChoice'),
    list: h('div', { className: 'answers' }, ...groups.map(g => g.group)), settings,
    selection: () => ({
      rows: rows.flatMap((row, i) => {
        const chosen = groups[i].choices.findIndex(input => input.checked);
        return chosen < 0 ? [] : [{ ...row, options: [row.options[chosen]] }];
      }),
      remember: remember.checked,
    }),
  });
}

function showReview<T extends { rows: unknown[] }>(profile: string, locale: Locale, t: TranslateFn,
  signal: AbortSignal, model: {
    title: string; hint: string; action: string; cancel?: string;
    list: HTMLElement; settings: HTMLElement; selection: () => T;
  }): Promise<T | null> {
  const host = h('div');
  const root = host.attachShadow({ mode: 'closed' });
  ensureInjectStyles(root);
  const save = h('button', { type: 'button', className: 'fp-btn fp-btn-primary' },
    svgIcon('check', 15), model.action);
  const cancel = h('button', { type: 'button', className: 'fp-btn fp-btn-text' }, model.cancel ?? t('toolbar.manualCancel'));
  const update = () => { save.disabled = !model.selection().rows.length; };
  model.list.onchange = update;
  update();
  const dialog = h('dialog', { className: 'fp-scope', 'aria-labelledby': 'title', 'aria-describedby': 'hint' },
    h('header', undefined, h('bdi', undefined, location.origin), profile && h('bdi', undefined, profile)),
    h('h2', { id: 'title' }, model.title), h('p', { id: 'hint' }, model.hint), model.list, model.settings,
    h('footer', undefined, cancel, save));
  applyElementDirection(dialog, locale);
  root.append(h('style', undefined, `
    dialog.fp-scope { border:0; border-radius:16px; background:var(--fp-surface); box-shadow:var(--fp-shadow);
      width:min(400px, 92vw); max-height:90dvh; box-sizing:border-box; padding:20px; overflow-wrap:anywhere; text-align:start; }
    dialog::backdrop { background:rgba(15,23,42,.38) }
    header, footer, label { display:flex; align-items:center; gap:10px }
    header { justify-content:space-between; color:var(--fp-link); font-weight:600 }
    h2 { margin:10px 0 4px; font-size:19px }
    p { color:var(--fp-ink-2); margin:0 0 14px }
    .answers { overflow:auto; max-height:42dvh; border:1px solid var(--fp-line); border-radius:10px; overscroll-behavior:contain }
    fieldset { padding:0; min-width:0; border:0; margin:0 }
    legend { box-sizing:border-box; width:100%; padding:9px 12px; background:var(--fp-sunken); font-weight:600 }
    fieldset label:has(input:checked) { background:var(--fp-tint) }
    fieldset label:not(:has(:checked)) strong { color:var(--fp-ink) }
    .basis,.detail,.before { display:block; margin-top:3px; line-height:1.45 }
    .basis b { color:var(--fp-link) }
    .basis .low,.answers .clear { color:var(--fp-warning,#a35400) }
    .automatic p { margin:0; padding:10px 12px; font-size:12px }
    .automatic label:has(:disabled) { opacity:.55; cursor:default }
    .automatic strong { font-size:13px; margin-bottom:3px }
    .automatic label:not(:has(:checked)) strong { color:var(--fp-ink) }
    label { padding:10px 12px; cursor:pointer }
    label + label { border-top:1px solid var(--fp-line) }
    label:hover { background:var(--fp-sunken) }
    input { accent-color:var(--fp-primary); height:16px; width:16px; margin:0; flex:none }
    span { min-width:0; color:var(--fp-ink-2); font-size:12px }
    strong { display:block; white-space:pre-wrap; color:var(--fp-ink); font-size:14px; font-weight:500 }
    label:not(:has(:checked)) strong { color:var(--fp-ink-3) }
    .automatic { margin:12px 0 18px; background:var(--fp-tint); border-radius:9px }
    footer .fp-btn-primary:disabled { opacity:.5 }
    footer { justify-content:flex-end; flex-wrap:wrap }
  `), dialog);
  return new Promise(resolve => {
    function finish(selection: T | null) {
      signal.removeEventListener('abort', dismiss);
      dialog.close();
      host.remove();
      resolve(selection);
    }
    function dismiss() { finish(null); }
    dialog.oncancel = cancel.onclick = dismiss;
    save.onclick = e => {
      if (!e.isTrusted || save.disabled) return;
      finish(model.selection());
    };
    signal.addEventListener('abort', dismiss, { once: true });
    document.body.append(host);
    dialog.showModal();
  });
}
