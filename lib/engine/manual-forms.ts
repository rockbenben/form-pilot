import { widget, widgetAccepts, widgetSafe, writeWidget } from './widget';
import { fieldValue } from './field-value';
import { detectElementKind } from '@/lib/capture/element-value';
import { setNativeValue } from '@/lib/capture/native-set';
import { isSensitiveLabel, MAX_FIELD_SIZE } from '@/lib/capture/sensitive';
import { sameTarget, type FieldTarget, type ManualMatch } from '@/lib/storage/mapping-store';
import { fillMode, type FillPolicy } from '@/lib/storage/fill-policy';
import { bindMapping, fieldCaption, type MappedPage } from './field-mappings';
import { mappingOverlap } from './mapping-diagnostics';
import { ruleEvidence, scanEvidence, stronger, type MatchEvidence } from './match-evidence';
import { isProtected } from './fill-plan';
import { choiceLabel } from './heuristic/choices';

export interface ManualRow extends ManualMatch {
  element: Element;
  /** Placeholder text is only for review, not the rule history. */
  reviewLabel?: string;
  previous?: string;
  cleared?: boolean;
  evidence?: MatchEvidence;
}

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

// Only plain text, date/number controls and native single-selects have a
// reliable empty state. Never infer consent or click custom widgets.
export function eligible(el: Element): el is Control {
  if (!el.isConnected || el.closest('[inert],[hidden],[aria-hidden=true],[aria-disabled=true]') ||
    el.matches(':disabled,[readonly],[aria-readonly=true],[role=combobox]')) return false;
  if (!(el instanceof HTMLTextAreaElement || (el instanceof HTMLSelectElement && !el.multiple) ||
    (el instanceof HTMLInputElement && /^(text|email|tel|url|number|date|month|week|time|datetime-local)$/.test(el.type)))) return false;
  const hints = [el.id, el.name, el.title, el.autocomplete, el.getAttribute('placeholder'),
    el.getAttribute('aria-label'), ...Array.from(el.labels ?? [], l => l.textContent)].join(' ');
  if (isSensitiveLabel(hints) || /cc-|bank.?account|routing.?number|passcode|银行卡|银行账号|动态口令/i.test(hints)) return false;
  if (el.checkVisibility) {
    const box = el.getBoundingClientRect();
    return box.width > 1 && box.height > 1 && box.right + scrollX > 0 && box.bottom + scrollY > 0 &&
      box.left < document.documentElement.clientWidth &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  }
  const style = getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
}

/** Snapshot only for comparison with the next scan, never a storage value. */
export function manualValue(el: Element, includeClear = false): string | null {
  const control = widget(el);
  if (control) {
    if (!widgetSafe(el) || control.value.length > MAX_FIELD_SIZE) return null;
    return control.value || (includeClear ? '' : null);
  }
  if (!eligible(el) || el.validity.badInput || el.value.length > MAX_FIELD_SIZE) return null;
  if (!el.value.trim()) return includeClear && el.value === '' ? '' : null;
  if (!(el instanceof HTMLSelectElement)) return el.value;
  const option = el.selectedOptions[0];
  if (!option || option.matches(':disabled')) return null;
  return JSON.stringify([option.value, choiceLabel(option)]);
}

export function manualRows(page: MappedPage, edited: ReadonlyMap<Element, string>, unknownLabel: string): ManualRow[] {
  const rows: ManualRow[] = [];
  page.plan.forEach((field, id) => {
    const el = field.scan.element;
    const target = page.targets.get(id);
    if (!target || !edited.has(el) || field.protected || isProtected(field.scan, true) ||
      manualValue(el, edited.get(el) === '') !== edited.get(el)) return;
    const control = el as Control;
    const state = widget(el);
    const kind = state ? state.kind === 'custom-select' ? 'select' : state.kind : detectElementKind(control);
    const value = state?.value ?? control.value;
    const caption = target.label ?? fieldCaption(field);
    const reviewLabel = caption ? undefined : field.scan.signals?.placeholder?.trim();
    const label = caption ?? unknownLabel;
    if (!kind || !label || label === value || isSensitiveLabel(label)) return;
    const displayValue = control.value && el instanceof HTMLSelectElement ? choiceLabel(el.selectedOptions[0]) : undefined;
    rows.push({ element: el, target, kind, label, reviewLabel, value, displayValue });
  });
  return rows;
}

export interface Suggestion {
  element: Element;
  target: FieldTarget;
  label: string;
  evidence?: MatchEvidence;
  options: { value: string; site: string; sourceId?: string; evidence?: MatchEvidence }[];
  automatic: boolean;
  ask?: boolean;
}

function canSuggest(el: Element, blocked?: WeakSet<Element>) {
  const state = widget(el);
  if (!blocked) return state ? widgetSafe(el) : eligible(el);
  if (blocked.has(el)) return false;
  if (el.matches(':focus') || fieldValue(el)) {
    blocked.add(el);
    return false;
  }
  if (state) return widgetSafe(el);
  return eligible(el) && !el.validity.badInput && !el.hasAttribute('data-formpilot-restored');
}

function selectOption(el: HTMLSelectElement, value: string) {
  const options = Array.from(el.options).filter(o => choiceLabel(o) === value);
  if (options.length === 1 && options[0].value && !options[0].matches(':disabled,[aria-disabled=true]')) {
    return options[0];
  }
}

export function accepts(el: Element, value: string) {
  if (!value.trim() || value.length > MAX_FIELD_SIZE) return false;
  if (widget(el)) return widgetAccepts(el, value);
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) return false;
  if (el instanceof HTMLSelectElement) return !!selectOption(el, value);
  if (el.maxLength >= 0 && value.length > el.maxLength) return false;
  const probe = el.cloneNode(false) as HTMLInputElement | HTMLTextAreaElement;
  probe.value = value;
  return probe.value === value && probe.validity.valid;
}

// Consult all applicable rules, including ties and partial overlaps that have
// no winner in page.matched. A local decision takes priority on its own form.
export function suggestAnswers(page: MappedPage, grants: ReadonlySet<string>, blocked: WeakSet<Element>,
  policies: readonly FillPolicy[] = [], contexts?: ReadonlyMap<string, string[][]>): Suggestion[] {
  return collectSuggestions(page, grants, policies, contexts, blocked);
}

// Preview inspects occupied and focused controls without touching the live
// block list. A matching explanation never grants permission to write.
export function previewEvidence(page: MappedPage, grants: ReadonlySet<string>, policies: readonly FillPolicy[],
  contexts: ReadonlyMap<string, string[][]>, candidates = collectSuggestions(page, grants, policies, contexts)) {
  const result = new Map<number, MatchEvidence>();
  const suggestions = new Map(candidates.map(s => [s.element, s.evidence]));
  page.plan.forEach((field, id) => {
    if (field.protected || isProtected(field.scan, true)) return;
    const target = page.targets.get(id);
    const mode = fillMode(policies, target?.site ?? location.origin, target?.field);
    if (mode === 'never') return;
    const rule = page.matched.get(id);
    const evidence = suggestions.get(field.scan.element) ??
      (target && rule && field.value ? ruleEvidence(target, rule) : undefined) ?? scanEvidence(field);
    result.set(id, mode === 'ask' || field.ask ? { ...evidence, ask: true } : evidence);
  });
  return result;
}

// Keep the displayed value and its explanation together, including learned
// matches that have no independent rule on this site. Never preselect weak matches.
export function explainPreview(page: MappedPage, grants: ReadonlySet<string>, policies: readonly FillPolicy[],
  contexts: ReadonlyMap<string, string[][]>, blocked: WeakSet<Element>) {
  const candidates = collectSuggestions(page, grants, policies, contexts);
  const byElement = new Map(candidates.map(row => [row.element, row]));
  for (const [id, evidence] of previewEvidence(page, grants, policies, contexts, candidates)) {
    let field = page.plan[id];
    const el = field.scan.element;
    const candidate = byElement.get(el);
    const sourceId = candidate?.options.length === 1 && candidate.options[0].sourceId;
    const source = sourceId && page.catalog.get(sourceId);
    if (source && !page.matched.has(id)) {
      field = page.plan[id] = bindMapping(field, source);
      field.match = { ...field.match, binding: source.id };
    }
    const skipBulk = blocked.has(el) || page.occupied.has(el) || !!field.ask ||
      (candidate ? !candidate.automatic : evidence.reason === 'label');
    field.match = { ...field.match, evidence, skipBulk };
  }
}

// An exact site preference still wins unattended fills. The field menu
// also offers approved alternatives, even on an already populated control.
export function inlineSuggestions(page: MappedPage, grants: ReadonlySet<string>, policies: readonly FillPolicy[],
  contexts: ReadonlyMap<string, string[][]>) {
  return collectSuggestions(page, grants, policies, contexts, undefined, true);
}

function collectSuggestions(page: MappedPage, grants: ReadonlySet<string>, policies: readonly FillPolicy[],
  contexts?: ReadonlyMap<string, string[][]>, blocked?: WeakSet<Element>, inline = false): Suggestion[] {
  const rows: Suggestion[] = [];
  for (const [id, target] of page.targets) {
    const field = page.plan[id];
    const el = field.scan.element;
    if (target.site !== location.origin || field.protected || isProtected(field.scan, true)) continue;
    const mode = fillMode(policies, target.site, target.field);
    if (mode === 'never') continue;
    const related = page.variants.filter(r => r.field === target.field);
    if (!related.some(r => grants.has(r.sourceId))) continue;
    if (blocked && page.occupied.has(el)) blocked.add(el);
    if (!canSuggest(el, blocked)) continue;
    const local = related.filter(r => r.site === target.site && mappingOverlap(target, { ...r, enabled: true }));
    const exact = local.filter(r => sameTarget(r, target));
    const approved = (r: typeof related[number]) => r.enabled !== false && grants.has(r.sourceId);
    if ((exact.length ? exact : local).some(r => !approved(r))) continue;
    const options = new Map<string, Suggestion['options'][number]>();
    let label = target.label ?? fieldCaption(field);
    const preferred = exact.length ? exact : related;
    const candidates = inline && exact.length ? [...exact, ...related.filter(r => !exact.includes(r))] : preferred;
    for (const rule of candidates) {
      if (!approved(rule)) continue;
      const match = ruleEvidence(target, rule, contexts?.get(rule.sourceId));
      if (!match) continue;
      const source = page.catalog.get(rule.sourceId);
      if (!source || !accepts(el, source.value)) continue;
      label ??= source.label;
      const prior = options.get(source.value);
      // Identical values share a choice, but cannot identify a unique source to teach.
      if (prior) {
        if (!prior.evidence || stronger(match, prior.evidence)) {
          prior.site = rule.site;
          prior.evidence = match;
        }
        if (prior.sourceId !== rule.sourceId) delete prior.sourceId;
      } else {
        options.set(source.value, { value: source.value, site: rule.site, sourceId: rule.sourceId, evidence: match });
      }
    }
    if (label && !isSensitiveLabel(label) && options.size) {
      const choices = Array.from(options.values());
      const evidence: MatchEvidence = choices.length > 1 && !(inline && exact.length) ? { level: 'low', reason: 'conflict' } : choices[0].evidence!;
      const ask = mode === 'ask';
      rows.push({ element: el, target, label, ...(ask && { ask }), automatic: !ask && evidence.level === 'high',
        evidence: ask ? { ...evidence, ask } : evidence, options: choices });
    }
  }
  return rows;
}

// Unlike interactive fill, never focus a control: focus can trigger a page
// default between our empty check and the native setter.
export function fillSuggestions(rows: Suggestion[], blocked: WeakSet<Element>, failed?: Set<Element>): ManualRow[] {
  const filled: ManualRow[] = [];
  for (const { element, target, label, options } of rows) {
    if (options.length !== 1 || target.site !== location.origin || !canSuggest(element, blocked)) continue;
    const { value } = options[0];
    if (!eligible(element) || widget(element)) continue;
    const row = writeAnswer(element, target, label, value, blocked);
    if (row) filled.push(row);
    else failed?.add(element);
  }
  return filled;
}

// Popup-backed controls must finish before another popup can be opened.
export async function fillReviewed(rows: Suggestion[], blocked: WeakSet<Element>, failed?: Set<Element>,
  guard: () => boolean = () => true) {
  const filled: ManualRow[] = [];
  for (const row of rows) {
    if (!guard()) break;
    const { element, label, target, options } = row;
    const state = widget(element);
    if (!state) {
      filled.push(...fillSuggestions([row], blocked, failed));
      continue;
    }
    if (options.length !== 1 || target.site !== location.origin || !canSuggest(element, blocked) ||
        !widgetAccepts(element, options[0].value)) continue;
    blocked.add(element);
    try {
      if (await writeWidget(element, options[0].value, guard)) {
        const value = manualValue(element);
        if (value && guard()) {
          filled.push({ element, label, target, value, kind: state.kind === 'custom-select' ? 'select' : state.kind });
          continue;
        }
      }
    } catch { /* Continue with independent fields after a widget rejects a choice. */ }
    failed?.add(element);
  }
  return filled;
}

// Only an explicit option click may replace an occupied control. Re-resolve
// the source after re-scanning and reject changes since the menu opened.
export function switchInlineAnswer(row: Suggestion, index: number, snapshot: string | null,
  fresh: Suggestion[], blocked: WeakSet<Element>) {
  const { element, target, label } = row;
  const choice = row.options[index];
  const next = fresh.find(r => r.element === element && r.label === label && sameTarget(r.target, target));
  if (!choice || !next?.options.some(o => o.sourceId === choice.sourceId && o.site === choice.site &&
      o.value === choice.value) || snapshot === null || widget(element) || !eligible(element) ||
      manualValue(element, true) !== snapshot) return;
  return writeAnswer(element, target, label, choice.value, blocked);
}

export function writeAnswer(element: Control, target: FieldTarget, label: string, value: string,
  blocked: WeakSet<Element>): ManualRow | undefined {
  const kind = detectElementKind(element);
  if (!kind || target.site !== location.origin || !accepts(element, value)) return;
  blocked.add(element);
  try {
    const option = element instanceof HTMLSelectElement ? selectOption(element, value) : undefined;
    if (element instanceof HTMLSelectElement) {
      if (!option) return;
      element.selectedIndex = option.index;
    } else {
      setNativeValue(element, value);
    }
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    if (!element.isConnected || element.value !== (option?.value ?? value)) return;
    if (element instanceof HTMLSelectElement &&
      (element.selectedOptions[0] !== option || choiceLabel(element.selectedOptions[0]) !== value)) return;
    return { element, target, label, kind, value: element.value, displayValue: option ? value : undefined };
  } catch { /* A rejected control must not stop later fields. */ }
}

export async function applyAutomatic(page: MappedPage, grants: ReadonlySet<string>, blocked: WeakSet<Element>): Promise<number> {
  return (await fillReviewed(suggestAnswers(page, grants, blocked).filter(row => row.automatic), blocked)).length;
}
