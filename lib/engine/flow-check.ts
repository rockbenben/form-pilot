import { fieldCaption, type MappedPage } from './field-mappings';
import { isProtected } from './fill-plan';
import { hashSignatureParts } from './doc-index';
import { fieldValue } from './field-value';
import { radios, visible, widget } from './widget';
import { isSensitiveLabel } from '@/lib/capture/sensitive';
import type { FormResults } from './form-results';

export interface CheckField {
  unavailable?: boolean;
  fix?: {
    options: string[];
    choices?: string[];
    kind?: string;
    locked?: boolean;
    pending?: string;
    stamp: string;
    sources: { id: string; fingerprint: string }[];
  };
  key: string;
  label: string;
  filled: boolean;
  missing: boolean;
  invalid: boolean;
  failed: boolean;
  edited: boolean;
  value?: string;
}
export interface CheckStep {
  order: number;
  title: string;
  current: boolean;
  fields: CheckField[];
}

export interface CheckSnapshot {
  time: number;
  fields: Omit<CheckField, 'value'>[];
}

export function checkFields(page: MappedPage, report: FormResults, previous: CheckSnapshot | undefined,
  touched: (element: Element) => boolean) {
  const fields: CheckField[] = [];
  const targets = new Map<string, Element | null>();
  const known = new Map(previous?.fields.map(field => [field.key, field]));
  const seen = new Set<Element>();
  for (const item of page.plan) {
    const { element: el, inputType } = item.scan;
    if (item.protected || isProtected(item.scan, true) || !el.isConnected ||
        el.closest('[inert],[hidden],[aria-hidden=true],[aria-disabled=true]') ||
        el.matches(':disabled,input[type=search],input[type=button],input[type=submit]')) continue;
    const control = widget(el);
    if (!control && el.matches('[readonly]')) continue;
    if (!visible(el) && !(el instanceof HTMLInputElement && Array.from(el.labels ?? []).some(visible))) continue;
    const group = control?.kind === 'radio' ? radios(el) : [el];
    if (seen.has(el)) continue;
    group.forEach(node => seen.add(node));
    const label = (fieldCaption(item) || item.scan.label || '').trim().replace(/\s+/g, ' ');
    if (!label || label.length > 100 || /@|\d{6}/.test(label) || isSensitiveLabel(label)) continue;
    const owner = (el as HTMLInputElement).form ?? el.closest('form,[role=form]');
    const key = hashSignatureParts(inputType, label, JSON.stringify([owner?.id, owner?.getAttribute('name'),
      el.getAttribute('name'), el.id, el.closest('fieldset')?.querySelector('legend')?.textContent]));
    const prior = known.get(key);
    const status = report.status(el);
    const edited = group.some(touched) || status === 'edited' || (!!prior?.edited && status !== 'filled');
    const required = group.some(node => node.matches('[required],[aria-required=true]')) ||
      !!el.closest('[role=radiogroup][aria-required=true]') || /^\s*[*＊]|[*＊]\s*$/.test(label);
    const raw = control?.value ?? fieldValue(el);
    const filled = !!raw.trim();
    const missing = required && !filled;
    const invalid = !missing && (group.some(node => node.matches(':invalid,[aria-invalid=true]')) ||
      !!el.closest('[role=radiogroup][aria-invalid=true]'));
    const failed = status === 'failed' ? !(edited && filled)
      : !filled && !edited && status !== 'undone' && !!prior?.failed;
    const value = el instanceof HTMLSelectElement ? el.selectedOptions[0]?.label : raw;
    fields.push({ key, label, filled, missing, invalid, failed, edited,
      value: filled && control?.kind !== 'checkbox' ? value : undefined });
    targets.set(key, targets.has(key) ? null : el);
  }
  return { fields, targets };
}

export function snapshot(fields: CheckField[]): CheckSnapshot {
  return { time: Date.now(), fields: fields.map(({ value: _, fix, ...flags }) =>
    fix ? { ...flags, fix: { ...fix, options: [] } } : flags) };
}

export function progress(steps: CheckStep[]) {
  const fields = steps.flatMap(step => step.fields);
  const filled = fields.filter(field => field.filled).length;
  const issues = fields.filter(field => field.missing || field.failed || field.invalid).length;
  return fields.length ? { filled, total: fields.length, issues } : undefined;
}
