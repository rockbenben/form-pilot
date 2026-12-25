import type { CapturedField, CapturedFieldKind } from './types';
import { isSensitiveLabel, MAX_FIELD_SIZE, MAX_TOTAL_SIZE } from './sensitive';
import { detectElementKind, readElementValue as readVal, MULTI_VALUE_SEPARATOR } from './element-value';
import {
  buildSelectorIndexed,
  computeSignatureIndexed,
  findLabelTextIndexed,
  indexDocument,
  textWithoutControls,
  type DocumentIndex,
} from '@/lib/engine/doc-index';

function readDisplayValue(el: Element, kind: CapturedFieldKind, index: DocumentIndex): string | undefined {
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
}

export interface SerializeResult {
  fields: CapturedField[];
  skipped: number;
}

const SKIPPED_INPUT_TYPES = new Set([
  'hidden', 'submit', 'reset', 'button', 'image', 'password', 'file',
]);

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

  for (const el of index.controls) {
    if (el.tagName === 'INPUT') {
      const type = (el.getAttribute('type') ?? 'text').toLowerCase();
      if (SKIPPED_INPUT_TYPES.has(type)) continue;
    }

    const kind = detectElementKind(el);
    if (!kind) continue;

    if ((el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).disabled) continue;

    if (kind === 'radio') {
      const name = el.getAttribute('name') ?? '';
      if (name && checkedRadioByName.get(name) !== el) continue;
    }

    const labelText = findLabelTextIndexed(el, index);
    const name = el.getAttribute('name') ?? '';
    const placeholder = el.getAttribute('placeholder') ?? '';
    const aria = el.getAttribute('aria-label') ?? '';

    if (opts.skipSensitive && isSensitiveLabel(`${labelText} ${name} ${placeholder} ${aria}`)) {
      skipped++;
      continue;
    }

    const value = readVal(el);
    if (value.length > MAX_FIELD_SIZE) {
      skipped++;
      continue;
    }

    const signature = computeSignatureIndexed(el, index, labelText);
    const idx = signatureIndex.get(signature) ?? 0;
    signatureIndex.set(signature, idx + 1);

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
