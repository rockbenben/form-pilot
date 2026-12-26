import { expandValueCandidates } from './heuristic/value-match';
import { widget, widgetSafe, writeWidget } from './widget';
import type { FillResult, FillResultItem, FillSource, InputType, PlatformAdapter } from './adapters/types';
import type { ScannedItem } from './scanner';
import { choiceLabel, type ChoiceElement } from './heuristic/choices';
import { fillElement, type FillOptions } from './heuristic/fillers';
import { fieldValue } from '@/lib/engine/field-value';
import { isSensitiveLabel, MAX_FIELD_SIZE } from '@/lib/capture/sensitive';

export interface FillEdit {
  mapping?: { sourceId: string; scope: 'once' | 'site' | 'similar' };
  id: number;
  value: string;
}

export interface MatchInfo {
  evidence?: import('./match-evidence').MatchEvidence;
  skipBulk?: boolean;
  binding?: string;
  remembered?: boolean;
  shared?: boolean;
  canRemember?: boolean;
  matchValues?: Record<string, string>;
}

export interface PreviewRow extends FillEdit, MatchInfo {
  label: string;
  source: FillSource;
  current: string;
  selected: boolean;
  uncertain: boolean;
  kind: InputType;
  options?: { value: string; label: string }[];
}

export interface PlannedField {
  scan: ScannedItem;
  match?: MatchInfo;
  protected?: boolean;
  ask?: boolean;
  value: string;
  options?: FillOptions;
  choices?: ChoiceElement[];
  profileHit?: NonNullable<FillResult['profileHits']>[number];
  formHit?: NonNullable<FillResult['formHits']>[number];
}

export function isProtected(s: ScannedItem, skipSensitive: boolean) {
  const el = s.element;
  if (el.matches('input[type=password],input[type=hidden],input[type=file]')) return true;
  const autocomplete = el.getAttribute('autocomplete') ?? '';
  if (/\b(?:one-time-code|cc-\w+|current-password|new-password)\b/i.test(autocomplete)) return true;
  return skipSensitive && isSensitiveLabel([
    s.label, s.signals?.labelText, el.id, ...['name', 'aria-label', 'placeholder', 'title'].map(k => el.getAttribute(k)),
  ].join(' '));
}

function editable(el: Element, kind: InputType) {
  if (!el.isConnected || el.closest('[inert],[hidden],[aria-disabled=true]') || el.matches(':disabled,[data-formpilot-restored=draft]')) return false;
  if (kind === 'date' || kind === 'custom-select') {
    if (widget(el)) return widgetSafe(el);
  }
  if (el.matches('input[type=search]:not([role=combobox]),input[type=color],input[type=range],select[multiple]')) return false;
  if (kind === 'date' && el.matches('[readonly]') &&
    !el.closest('.el-date-editor, .ant-picker, .ant-c-picker, .ivu-date-picker, .datepicker-wrap')) return false;
  return kind === 'custom-select' || kind === 'date' || !el.matches('[readonly],[aria-readonly=true]');
}

export function checkboxValue(value: string) {
  return /^(true|yes|是|1)$/i.test(value.trim()) ? 'true' : /^(false|no|否|0)$/i.test(value.trim()) ? 'false' : '';
}

export function previewRows(plan: PlannedField[]): PreviewRow[] {
  const rows: PreviewRow[] = [];
  plan.forEach(({ scan, value, choices, options, match, ask, protected: blocked }, id) => {
    const { element, inputType: kind, source, label } = scan;
    if (blocked || !editable(element, kind)) return;
    const uncertain = source === 'heuristic' && scan.confidence < 0.8 && Boolean(value);
    let current = fieldValue(element);
    let suggestion = options?.candidates?.[0] ?? value;
    let items: PreviewRow['options'];
    if (choices) {
      const matched = options?.choice;
      const selected = choices.find(c => c instanceof HTMLOptionElement ? c.selected : c.checked);
      current = selected ? choiceLabel(selected) : '';
      items = choices.map((c, i) => ({ value: String(i), label: choiceLabel(c) }));
      suggestion = matched ? String(choices.indexOf(matched)) : '';
      if (!items.length) return;
    } else if (kind === 'checkbox') {
      current = current === 'true' ? current : '';
      suggestion = checkboxValue(value);
    }
    rows.push({
      ...match, id, label, source, kind, current, uncertain, options: items, value: suggestion,
      selected: !match?.skipBulk && !ask && Boolean(suggestion.trim()) && !current && !uncertain && kind !== 'checkbox',
    });
  });
  return rows;
}

export function validateEdits(original: PlannedField[], rows: PreviewRow[], fresh: PlannedField[], edits: FillEdit[]) {
  if (!Array.isArray(edits) || !edits.length || edits.length > rows.length) return false;
  const before = new Map(rows.map(r => [r.id, r]));
  const after = new Map(previewRows(fresh).map(r => [r.id, r]));
  for (const edit of edits) {
    if (!edit || typeof edit.value !== 'string' || !edit.value.trim() || edit.value.length > MAX_FIELD_SIZE) return false;
    const row = before.get(edit.id);
    const next = after.get(edit.id);
    if (!row || !next || original[edit.id].scan.element !== fresh[edit.id].scan.element ||
      original[edit.id].scan.signature !== fresh[edit.id].scan.signature ||
      JSON.stringify(row) !== JSON.stringify(next)) return false;
    if (row.options) {
      if (!row.options.some(option => option.value === edit.value)) return false;
      const i = Number(edit.value);
      if (original[edit.id].choices?.[i] !== fresh[edit.id].choices?.[i]) return false;
    }
    if (row.kind === 'checkbox' && !['true', 'false'].includes(edit.value)) return false;
    before.delete(edit.id);
  }
  return true;
}

export async function applyFillPlan(
  plan: PlannedField[], adapter: PlatformAdapter | null, edits?: FillEdit[],
  canWrite?: (element: Element) => boolean,
  onWritten?: (element: Element, value: string) => void,
  active: () => boolean = () => true,
): Promise<FillResult> {
  const selected = edits && new Map(edits.map(e => [e.id, e.value]));
  const items: FillResultItem[] = [];
  const profileHits: NonNullable<FillResult['profileHits']> = [];
  const formHits: NonNullable<FillResult['formHits']> = [];

  // A change handler for an earlier answer can populate a later control synchronously.
  const initial = selected && new Map([...selected.keys()].map(id => [id, fieldValue(plan[id].scan.element)]));
  for (const [id, field] of plan.entries()) {
    if (!active()) break;
    if (selected && !selected.has(id)) continue;
    const { scan, choices, profileHit, formHit } = field;
    const { element, label, source, resumePath, inputType, confidence } = scan;
    const control = widget(element);
    if (control?.value || (inputType === 'date' && fieldValue(element))) continue;
    if ((!selected && field.ask) || (canWrite && !canWrite(element))) continue;
    const edit = selected?.get(id);
    const choice = choices && edit !== undefined ? choices[Number(edit)] : field.options?.choice;
    const value = choice ? choiceLabel(choice) : edit ?? field.value;
    const changed = choice ? choice !== field.options?.choice :
      edit !== undefined && edit !== (field.options?.candidates?.[0] ?? field.value);
    const opts = changed ? { choice, resumePath } : field.options;
    let filled = false;
    if (!field.protected && value && editable(element, inputType) && (!choices || choice) &&
      (!initial || initial.get(id) === fieldValue(element)) &&
      !element.matches('input[type=password],input[type=hidden],input[type=file]')) {
      try {
        if (control) {
          filled = await writeWidget(element, inputType === 'checkbox' ? checkboxValue(value) : value,
            active, opts?.candidates ?? expandValueCandidates(value, opts?.resumePath));
        } else {
          filled = source === 'adapter' && adapter && !choice
            ? await adapter.fill(element, value, inputType)
            : await fillElement(element, value, inputType, opts);
        }
      } catch { /* A rejected widget must not stop subsequent fields. */ }
    }
    if (filled && onWritten) {
      onWritten(element, control ? fieldValue(element) : choice instanceof HTMLOptionElement ? choice.value : value);
    }
    if (filled && !changed) {
      if (profileHit) profileHits.push(profileHit);
      if (formHit) formHits.push(formHit);
    }
    const status = !value ? (resumePath ? 'empty' : 'unrecognized')
      : filled && (selected || source !== 'heuristic' || confidence >= 0.8) ? 'filled' : 'uncertain';
    items.push({ element, label, source, resumePath, confidence, status, formSignature: formHit?.signature,
      ...(!filled && value && !field.protected && { failed: true }) });
  }
  return {
    items,
    filled: items.filter(i => i.status === 'filled').length,
    uncertain: items.filter(i => i.status === 'uncertain').length,
    empty: items.filter(i => i.status === 'empty').length,
    unrecognized: items.filter(i => i.status === 'unrecognized').length,
    formHits: formHits.length ? formHits : undefined,
    profileHits: profileHits.length ? profileHits : undefined,
  };
}
