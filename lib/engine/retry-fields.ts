import { hashSignatureParts } from './doc-index';
import { readElementValue } from '@/lib/capture/element-value';
import { isSensitiveLabel } from '@/lib/capture/sensitive';
import { sameTarget, type FieldTarget } from '@/lib/storage/mapping-store';
import { fieldCaption, type MappedPage } from './field-mappings';
import { isProtected } from './fill-plan';
import type { ResultGroup } from './form-results';
import { choiceLabel } from './heuristic/choices';
import { accepts, eligible, manualValue, writeAnswer, type ManualRow, type Suggestion } from './manual-forms';
import { scanEvidence, type MatchEvidence } from './match-evidence';
import { linkedChoices, widget, widgetSafe, writeWidget, type Widget } from './widget';

export interface RetryRow {
  element: Element;
  form: string;
  label: string;
  target: FieldTarget;
  options: { value: string; site?: string; evidence?: MatchEvidence; sourceId?: string }[];
  choices?: string[];
  kind?: Widget['kind'];
  cascade?: boolean;
}

export interface RetryEdit {
  row: RetryRow;
  value: string;
}

function owner(el: Element) {
  return el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement
    ? el.form : el.closest('form');
}

// Event handlers for earlier writes can repurpose a later control after the
// confirmation scan. Recheck its live identity immediately before writing.
function identity(el: Element) {
  const control = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
  const state = widget(el);
  return JSON.stringify([state?.kind, state?.key, state?.choices, el.id,
    ...['type', 'name', 'role', 'autocomplete', 'title', 'aria-label', 'aria-labelledby', 'placeholder'].map(k => el.getAttribute(k)),
    control && Array.from(el.labels ?? [], label => label.textContent),
    el instanceof HTMLSelectElement && Array.from(el.options, o => [o.value, choiceLabel(o), o.disabled])]);
}

const snapshots = new WeakMap<RetryRow, { owner: HTMLFormElement | null; key: string; replace?: string }>();

function invalidValue(el: Element) {
  if (!eligible(el) || el instanceof HTMLSelectElement || !el.value ||
      !el.matches(':invalid,[aria-invalid=true]') || el.matches('[data-formpilot-restored]')) return;
  return manualValue(el) ?? undefined;
}

export function retryStamp(row: RetryRow) {
  const state = snapshots.get(row)!;
  return hashSignatureParts(state.key, JSON.stringify([row.target.field, row.label, row.choices]),
    JSON.stringify([state.replace, ...['min', 'max', 'step', 'maxlength', 'minlength', 'pattern', 'required', 'aria-required']
      .map(attr => row.element.getAttribute(attr))]));
}

function empty(el: Element) {
  if (el.matches(':focus-within,[data-formpilot-restored]')) return false;
  const state = widget(el);
  if (state) return !state.value && widgetSafe(el);
  return eligible(el) && !el.validity.badInput && !el.value && !readElementValue(el);
}

function selectLabels(el: HTMLSelectElement) {
  const options = Array.from(el.options);
  const counts = new Map<string, number>();
  for (const option of options) {
    const label = choiceLabel(option);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return options.filter(o => o.value && !o.matches(':disabled,[aria-disabled=true]'))
    .map(choiceLabel).filter(label => counts.get(label) === 1);
}

export function retryRows(page: MappedPage, groups: ResultGroup[], suggestions: Suggestion[],
  grants: ReadonlySet<string> = new Set(), check = false): RetryRow[] {
  const ids = new Map(page.plan.map((field, id) => [field.scan.element, id]));
  const approved = new Map(suggestions.map(s => [s.element, s]));
  const result: RetryRow[] = [];
  for (const group of groups) {
    for (const { element, label, status } of group.rows) {
      if (status !== 'empty' && status !== 'uncertain' && status !== 'failed') continue;
      const id = ids.get(element);
      if (id === undefined) continue;
      if (check ? manualValue(element, true) === null : page.occupied.has(element) || !empty(element)) continue;
      const field = page.plan[id];
      const target = page.targets.get(id);
      if (!target || target.site !== location.origin || field.protected || isProtected(field.scan, true) ||
          !label.trim() || isSensitiveLabel(label)) continue;
      const caption = fieldCaption(field) || field.scan.label;
      if (caption && caption !== label) continue;
      const state = widget(element);
      const choices = element instanceof HTMLSelectElement ? selectLabels(element) :
        state?.kind === 'custom-select' && !state.cascade ? linkedChoices(element) : state?.choices;
      if (choices && !choices.length) continue;
      const valid = (value: string) => (!choices || choices.includes(value)) && accepts(element, value);
      const suggestion = approved.get(element);
      const options: RetryRow['options'] = suggestion && sameTarget(target, suggestion.target)
        ? suggestion.options.filter(o => valid(o.value)) : [];
      // Manual answers are eligible only through the current grant-filtered
      // suggestions. A plan may still carry a binding after sharing was revoked.
      const rule = page.matched.get(id);
      const sourceId = rule?.sourceId ?? field.match?.binding;
      const value = field.options?.choice ? choiceLabel(field.options.choice) :
        field.options?.candidates?.[0] ?? field.value;
      if (!sourceId?.startsWith('form.manual:') && !field.formHit?.signature.startsWith('manual:') &&
          valid(value) && !options.some(o => o.value === value)) {
        options.push({ value, sourceId, site: rule?.site, evidence: scanEvidence(field) });
      }
      // A shared label alone can help a person choose in review. Never feed
      // these weak alternatives into automatic fill or override a local rule.
      if (!options.length && target.field.startsWith('label:') && grants.size &&
          !page.variants.some(r => r.field === target.field && r.site === target.site)) {
        for (const r of page.variants) {
          if (r.field !== target.field || r.scope !== 'similar' || r.enabled === false || !grants.has(r.sourceId)) continue;
          const source = page.catalog.get(r.sourceId);
          if (!source || !valid(source.value)) continue;
          const prior = options.find(o => o.value === source.value);
          if (!prior) options.push({ value: source.value, sourceId: r.sourceId, site: r.site,
            evidence: { level: 'low', reason: 'label', site: r.site } });
          else if (prior.sourceId !== r.sourceId) delete prior.sourceId;
        }
      }
      const row = { element, label, target, options, choices, form: group.label, kind: state?.kind, cascade: state?.cascade };
      snapshots.set(row, { owner: owner(element), key: identity(element),
        replace: check ? invalidValue(element) : undefined });
      result.push(row);
    }
  }
  return result;
}

export async function retrySelected(edits: RetryEdit[], fresh: RetryRow[], blocked: WeakSet<Element>,
  guard: () => boolean = () => true, untouched: (el: Element) => boolean = () => true) {
  const current = new Map(fresh.map(row => [row.element, row]));
  const failed = new Set<Element>();
  const skipped = new Set<Element>();
  const writes: ManualRow[] = [];
  for (const { row, value } of edits) {
    const { element, target, label } = row;
    const next = current.get(element);
    const before = snapshots.get(row);
    const choice = row.options.find(o => o.value === value);
    const live = () => guard() && untouched(element) && element.isConnected && owner(element) === before?.owner && target.site === location.origin;
    const writable = before?.replace !== undefined
      ? !element.matches(':focus-within') && invalidValue(element) === before.replace
      : empty(element);
    if (!next || !before || !live() || !writable || identity(element) !== before.key ||
        next.label !== label || next.form !== row.form || JSON.stringify(next.choices) !== JSON.stringify(row.choices) ||
        !sameTarget(target, next.target) || (choice && !next.options.some(o =>
          o.value === value && o.sourceId === choice.sourceId && o.site === choice.site))) {
      skipped.add(element);
      continue;
    }
    // An explicit retry may revisit a rejected control in the automatic block
    // list. Keep it blocked against any further unattended fills.
    if (row.kind) {
      blocked.add(element);
      try {
        const ok = await writeWidget(element, value, live);
        const state = widget(element);
        if (!live()) skipped.add(element);
        else if (ok && state?.value && state.kind === row.kind) {
          writes.push({ element, target, label, kind: state.kind === 'custom-select' ? 'select' : state.kind, value: state.value });
        } else failed.add(element);
      } catch { failed.add(element); }
      continue;
    }
    const written = eligible(element) && writeAnswer(element, target, label, value, blocked);
    if (written) writes.push(written);
    else failed.add(element);
  }
  const filled = writes.filter(({ element, value, displayValue }) => {
    if (!guard() || !element.isConnected) {
      skipped.add(element);
      return false;
    }
    if (manualValue(element) === (displayValue === undefined ? value : JSON.stringify([value, displayValue]))) return true;
    failed.add(element);
    return false;
  });
  return { filled, failed, skipped };
}
