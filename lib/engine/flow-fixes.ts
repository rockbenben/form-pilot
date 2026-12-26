import { hashSignatureParts } from './doc-index';
import type { MappedPage } from './field-mappings';
import type { CheckField, CheckStep } from './flow-check';
import { accepts, type Suggestion } from './manual-forms';
import { retryRows, retryStamp, type RetryRow } from './retry-fields';
import type { PendingFix } from '@/lib/storage/fill-session';
import { MAX_FIELD_SIZE } from '@/lib/capture/sensitive';

export interface FixEdit { order: number; key: string; value: string | null }
export interface FixContext {
  suggestions: Suggestion[];
  grants: ReadonlySet<string>;
}
const fingerprint = (value: string) => hashSignatureParts('answer', value, '');

export function recommendFixes(page: MappedPage, fields: CheckField[], targets: Map<string, Element | null>,
  context: FixContext) {
  const issues = new Map<Element, CheckField>();
  for (const field of fields) {
    const element = targets.get(field.key);
    if (element && (field.missing || field.invalid || field.failed)) issues.set(element, field);
  }
  const rows = retryRows(page, [{ label: '', rows: Array.from(issues, ([element, field]) => ({
    element, label: field.label, status: 'failed', canUndo: false,
  })) }], context.suggestions, context.grants, true);
  const live = new Map<string, RetryRow>();
  for (const row of rows) {
    const field = issues.get(row.element)!;
    const options = row.options.slice(0, 12);
    // Offer sibling phone/email entries only after a profile field was matched.
    const paths = new Set(options.map(o => page.catalog.get(o.sourceId ?? '')?.profileHit?.resumePath));
    for (const source of page.sources) {
      if (options.length >= 12) break;
      if (!source.profileHit || !paths.has(source.profileHit.resumePath) ||
          options.some(o => o.value === source.value) || !accepts(row.element, source.value) ||
          (row.choices && !row.choices.includes(source.value))) continue;
      options.push({ value: source.value, sourceId: source.id });
    }
    const sources = options.flatMap(option => {
      const id = option.sourceId || page.sources.find(s => s.value === option.value && !s.id.startsWith('form.manual:'))?.id;
      return id && page.catalog.get(id)?.value === option.value ? [{ id, fingerprint: fingerprint(option.value) }] : [];
    });
    const text = row.element instanceof HTMLInputElement || row.element instanceof HTMLTextAreaElement;
    field.fix = {
      stamp: retryStamp(row), options: options.map(o => o.value), sources,
      kind: row.kind ?? (row.element instanceof HTMLInputElement ? row.element.type : undefined),
      choices: row.choices && row.choices.length <= 100 ? row.choices : undefined,
      locked: field.edited || (field.filled && !(field.invalid && text && !row.kind)),
    };
    live.set(field.key, row);
  }
  return live;
}

// Other steps retain source references, not copies of profile answers.
export function resolveOptions(field: CheckField, page: MappedPage, grants: ReadonlySet<string>): CheckField {
  const fix = field.fix;
  if (!fix) return field;
  const options = fix.sources.flatMap(({ id, fingerprint: expected }) => {
    if (id.startsWith('form.manual:') && !grants.has(id)) return [];
    const value = page.catalog.get(id)?.value;
    return value && fingerprint(value) === expected ? [value] : [];
  });
  return { ...field, fix: { ...fix, options } };
}

export function planFixes(edits: FixEdit[], preview: CheckStep[], fresh: CheckStep[], live: Map<string, RetryRow>) {
  const seen = new Set<string>();
  return edits.map(({ order, key, value }) => {
    const token = order + ':' + key;
    if (seen.has(token)) throw new Error('Duplicate selection');
    seen.add(token);
    const find = (steps: CheckStep[]) => steps.find(s => s.order === order)?.fields.find(f => f.key === key);
    const before = find(preview)?.fix;
    const field = find(fresh);
    const now = field?.fix;
    if (!before || !now || before.pending !== now.pending) throw new Error('Stale selection');
    if (value === null) {
      if (!now.pending) throw new Error('Already removed');
      return { order, key, fix: null };
    }
    const current = fresh.find(step => step.order === order)?.current;
    const row = current && live.get(key);
    const candidate = before.options.includes(value);
    if (!value.trim() || value.length > MAX_FIELD_SIZE || before.locked || now.locked ||
        before.stamp !== now.stamp || (candidate && !now.options.includes(value)) ||
        (now.choices && !now.choices.includes(value)) || (current && (!row || !accepts(row.element, value)))) {
      throw new Error('Changed field or invalid answer');
    }
    const fix: PendingFix = { key, label: field.label, value, candidate, stamp: now.stamp, time: Date.now() };
    return { order, key, fix };
  });
}
