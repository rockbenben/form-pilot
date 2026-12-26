import type { CapturedField, CapturedFieldKind } from './types';
import { isSensitiveLabel, MAX_FIELD_SIZE, MAX_TOTAL_SIZE } from './sensitive';
import { detectElementKind, readElementValue as readVal, MULTI_VALUE_SEPARATOR } from './element-value';
import {
  buildSelectorIndexed,
  computeSignatureIndexed,
  findLabelTextIndexed,
  indexDocument,
  isCustomSelectSelection,
  textWithoutControls,
  type DocumentIndex,
} from '@/lib/engine/doc-index';

function readDisplayValue(el: Element, kind: CapturedFieldKind, index: DocumentIndex): string | undefined {
  if (isCustomSelectSelection(el)) {
    const val = readVal(el);
    return val || undefined;
  }
  if (kind === 'radio') {
    const r = el as HTMLInputElement;
    if (!r.checked) return undefined;
    const id = r.getAttribute('id');
    if (id) {
      const t = index.forMap.get(id);
      if (t) return t;
    }
    const wrap = r.closest('label');
    if (wrap) {
      const t = textWithoutControls(wrap);
      if (t) return t;
    }
    return r.value;
  }
  if (kind === 'select') {
    const s = el as HTMLSelectElement;
    if (s.multiple) {
      return Array.from(s.options)
        .filter((opt) => opt.selected)
        .map((opt) => opt.text.trim() || opt.value)
        .join(MULTI_VALUE_SEPARATOR);
    }
    const opt = s.options[s.selectedIndex];
    return opt?.text?.trim() || s.value;
  }
  return undefined;
}

export interface SerializeOptions {
  skipSensitive: boolean;
  /** Skip empty text/select/radio/date/contenteditable fields and unchecked checkboxes. */
  nonEmptyOnly?: boolean;
}

export interface SerializeResult {
  fields: CapturedField[];
  skipped: number;
}

const SKIPPED_INPUT_TYPES = new Set([
  'hidden', 'submit', 'reset', 'button', 'image', 'password', 'file',
]);

export function isNonEmptyValue(kind: CapturedFieldKind, value: string): boolean {
  if (kind === 'checkbox') return value === 'true';
  return value.trim().length > 0;
}

export function serializeFields(doc: Document, opts: SerializeOptions): SerializeResult {
  const index = indexDocument(doc);
  let skipped = 0;

  // Keep only the checked radio per named group
  const checkedRadioByName = new Map<string, HTMLInputElement>();
  for (const el of index.controls) {
    if (el.tagName === 'INPUT' && (el.getAttribute('type') ?? '').toLowerCase() === 'radio') {
      const name = el.getAttribute('name') ?? '';
      if (name && (el as HTMLInputElement).checked) checkedRadioByName.set(name, el as HTMLInputElement);
    }
  }

  const preliminary: CapturedField[] = [];
  const signatureIndex = new Map<string, number>();
  const seenRadioNames = new Set<string>();

  for (const el of index.controls) {
    if (el.tagName === 'INPUT') {
      const type = (el.getAttribute('type') ?? 'text').toLowerCase();
      if (SKIPPED_INPUT_TYPES.has(type)) continue;
    }

    const customSelect = isCustomSelectSelection(el);
    const kind = customSelect ? 'select' : detectElementKind(el);
    if (!kind) continue;

    if ((el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).disabled) continue;

    if (kind === 'radio') {
      const name = el.getAttribute('name') ?? '';
      if (name) {
        const checked = checkedRadioByName.get(name);
        if (checked) {
          if (checked !== el) continue;
        } else {
          if (seenRadioNames.has(name)) continue;
          seenRadioNames.add(name);
        }
      }
    }

    const labelText = findLabelTextIndexed(el, index);
    const name = el.getAttribute('name') ?? '';
    const placeholder = el.getAttribute('placeholder') ?? '';
    const aria = el.getAttribute('aria-label') ?? '';

    const signature = computeSignatureIndexed(el, index, labelText);
    const idx = signatureIndex.get(signature) ?? 0;
    signatureIndex.set(signature, idx + 1);

    if (kind === 'radio' && name && !checkedRadioByName.has(name)) {
      continue;
    }

    if (opts.skipSensitive && isSensitiveLabel(`${labelText} ${name} ${placeholder} ${aria}`)) {
      skipped++;
      continue;
    }

    const value = readVal(el);
    if (opts.nonEmptyOnly && !isNonEmptyValue(kind, value)) {
      continue;
    }
    if (value.length > MAX_FIELD_SIZE) {
      skipped++;
      continue;
    }

    preliminary.push({
      selector: buildSelectorIndexed(el, index),
      index: idx,
      kind,
      value,
      displayValue: readDisplayValue(el, kind, index),
      signature,
      label: labelText || aria || placeholder || name,
    });
  }

  let totalSize = preliminary.reduce((sum, f) => sum + f.value.length, 0);
  if (totalSize > MAX_TOTAL_SIZE) {
    const order = preliminary
      .map((f, i) => ({ i, len: f.value.length }))
      .sort((a, b) => b.len - a.len);
    const dropped = new Set<number>();
    for (const { i, len } of order) {
      if (totalSize <= MAX_TOTAL_SIZE) break;
      dropped.add(i);
      totalSize -= len;
      skipped++;
    }
    return { fields: preliminary.filter((_, i) => !dropped.has(i)), skipped };
  }

  return { fields: preliminary, skipped };
}
