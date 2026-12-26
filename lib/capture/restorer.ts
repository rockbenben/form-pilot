import type { CapturedField } from './types';
import { setNativeValue, setNativeChecked } from './native-set';
import { detectElementKind, readElementValue, MULTI_VALUE_SEPARATOR } from './element-value';
import { cssEscape } from './css-escape';
import { hasProtectedAutocomplete, isProtectedControl } from './sensitive';
import {
  computeSignatureIndexed,
  findLabelTextIndexed,
  indexDocument,
  isCustomSelectSelection,
  textWithoutControls,
} from '@/lib/engine/doc-index';
import {
  dispatchInputEvents,
  fillElement,
  matchSelectOption,
  syncHiddenProxy,
} from '@/lib/engine/heuristic/fillers';
import { detectInputType } from '@/lib/engine/heuristic/signals';

export interface RestoreOptions {
  skipSensitive?: boolean;
  sigMatcher?: (el: Element) => string;
  marker?: string;
  /** Ignore empty non-checkbox fields and unchecked checkboxes that are already unchecked. */
  skipEmpty?: boolean;
  canRestore?: (element: Element) => boolean;
}

export interface RestoreResult {
  restored: number;
  missing: number;
  elements: HTMLElement[];
}

const SKIPPED_INPUT_TYPES = new Set([
  'hidden', 'submit', 'reset', 'button', 'image', 'password', 'file',
]);

function buildSignatureGroups(
  doc: Document,
  sigMatcher?: (el: Element) => string,
): Map<string, Element[]> {
  const index = indexDocument(doc);
  const map = new Map<string, Element[]>();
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

    // Match serializer.ts: emit one representative slot per named radio group.
    if (kind === 'radio') {
      const name = el.getAttribute('name') ?? '';
      if (name) {
        if (seenRadioNames.has(name)) continue;
        seenRadioNames.add(name);
      }
    }

    const sig = sigMatcher ? sigMatcher(el) : computeSignatureIndexed(el, index);
    const arr = map.get(sig);
    if (arr) arr.push(el);
    else map.set(sig, [el]);
  }
  return map;
}

function resolveTargetElement(
  doc: Document,
  f: CapturedField,
  getGroups: () => Map<string, Element[]>,
): Element | null {
  if (f.selector) {
    try {
      const matched = doc.querySelectorAll(f.selector);
      if (matched.length === 1) return matched[0];
    } catch { /* invalid selector */ }
  }
  if (f.signature) {
    return getGroups().get(f.signature)?.[f.index] ?? null;
  }
  return null;
}

function isLegacyEmptyField(f: CapturedField): boolean {
  if (f.kind === 'checkbox') return false;
  return f.value.trim().length === 0;
}

function canRestoreTarget(el: Element, field: CapturedField, opts: RestoreOptions): boolean {
  // Old drafts may predate sensitive-field filtering, and selectors can be reused.
  return !isProtectedControl(el, opts.skipSensitive ?? true, field.label, findLabelTextIndexed(el))
    && (!opts.canRestore || opts.canRestore(el));
}

function findMatchingRadio(
  el: HTMLInputElement,
  value: string,
  displayValue?: string,
): HTMLInputElement | null {
  const name = el.getAttribute('name');
  const root = name ? (el.closest('form') ?? el.ownerDocument) : null;
  const group = name && root
    ? Array.from(root.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${cssEscape(name)}"]`))
    : [el];

  const byValue = group.find((r) => !r.disabled && r.value === value);
  if (byValue) return byValue;

  if (displayValue) {
    const lower = displayValue.trim().toLowerCase();
    if (lower) {
      const byLabel = group.find((r) => {
        if (r.disabled) return false;
        const id = r.getAttribute('id');
        if (id) {
          try {
            const lbl = r.ownerDocument?.querySelector(`[for="${cssEscape(id)}"]`);
            if (lbl?.textContent?.trim().toLowerCase() === lower) return true;
          } catch { /* ignore */ }
        }
        const wrap = r.closest('label');
        if (wrap && textWithoutControls(wrap).toLowerCase() === lower) return true;
        return false;
      });
      if (byLabel) return byLabel;
    }
  }
  return null;
}

function canRestoreElementDiff(el: Element, f: CapturedField): boolean {
  if ((el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).disabled) return false;

  if (f.kind === 'checkbox') {
    const want = f.value === 'true';
    return (el as HTMLInputElement).checked !== want;
  }

  if (f.value.trim().length === 0) return false;

  if (f.kind === 'radio') {
    const target = findMatchingRadio(el as HTMLInputElement, f.value, f.displayValue);
    return Boolean(target && !target.checked);
  }

  const inputType = detectInputType(el);
  if (inputType === 'custom-select') {
    const targetText = (f.displayValue || f.value).trim();
    return targetText.length > 0 && readElementValue(el).trim() !== targetText;
  }

  if (f.kind === 'select' && el.tagName === 'SELECT') {
    const s = el as HTMLSelectElement;
    if (s.multiple) {
      const wanted = new Set(
        f.value.split(MULTI_VALUE_SEPARATOR).filter(Boolean).map((v) => v.toLowerCase()),
      );
      if (wanted.size === 0) return false;
      let matchedAny = false;
      let differs = false;
      for (const opt of Array.from(s.options)) {
        const wantOpt = wanted.has(opt.value.toLowerCase()) || wanted.has(opt.text.trim().toLowerCase());
        if (wantOpt) matchedAny = true;
        if (opt.selected !== wantOpt) differs = true;
      }
      return matchedAny && differs;
    }
    const matched = matchSelectOption(s, f.value)
      ?? (f.displayValue ? matchSelectOption(s, f.displayValue) : undefined);
    return Boolean(matched && s.value !== matched.value);
  }

  if (f.kind === 'contenteditable') {
    return readElementValue(el).trim() !== f.value.trim();
  }

  const inp = el as HTMLInputElement | HTMLTextAreaElement;
  if (inp.readOnly && inputType !== 'date') return false;
  return readElementValue(el).trim() !== f.value.trim();
}

/**
 * Lightweight pre-check: count how many fields in a saved draft currently
 * resolve to a live, writable control in `doc` whose value actually differs
 * from the saved snapshot. Returns 0 when nothing meaningful can be restored.
 */
export function countRestorableDraftFields(
  doc: Document,
  fields: CapturedField[],
  opts: RestoreOptions = {},
): number {
  if (fields.length === 0) return 0;
  let groups: Map<string, Element[]> | null = null;
  const getGroups = () => (groups ??= buildSignatureGroups(doc, opts.sigMatcher));
  let count = 0;

  for (const f of fields) {
    if (isLegacyEmptyField(f)) continue;
    const el = resolveTargetElement(doc, f, getGroups);
    if (!el) continue;
    if (canRestoreTarget(el, f, opts) && canRestoreElementDiff(el, f)) count += 1;
  }
  return count;
}

export function restoreFields(
  doc: Document,
  fields: CapturedField[],
  opts: RestoreOptions = {},
): RestoreResult {
  const marker = opts.marker ?? 'draft';
  let groups: Map<string, Element[]> | null = null;
  const getGroups = () => (groups ??= buildSignatureGroups(doc, opts.sigMatcher));
  let restored = 0;
  let missing = 0;
  const elements: HTMLElement[] = [];

  for (const f of fields) {
    if (opts.skipEmpty && isLegacyEmptyField(f)) continue;

    const el = resolveTargetElement(doc, f, getGroups);
    // A legacy OTP or card entry can never be restored. Don't leave the
    // entire draft pending once all its ordinary fields have been restored.
    if (el && hasProtectedAutocomplete(el)) continue;
    if (!el || !canRestoreTarget(el, f, opts)) { missing++; continue; }

    if (opts.skipEmpty && f.kind === 'checkbox' && f.value !== 'true' && !(el as HTMLInputElement).checked) {
      continue;
    }

    const targetEl = restoreOne(el, f);
    if (!targetEl) { missing++; continue; }

    targetEl.setAttribute('data-formpilot-restored', marker);
    elements.push(targetEl);
    restored++;
  }

  return { restored, missing, elements };
}

/**
 * Async restore that additionally drives custom-select dropdowns (Ant Design,
 * Element UI, iView, BOSS) and read-only JS datepickers via `fillElement`.
 */
export async function restoreFieldsAsync(
  doc: Document,
  fields: CapturedField[],
  opts: RestoreOptions = {},
): Promise<RestoreResult> {
  const marker = opts.marker ?? 'draft';
  let groups: Map<string, Element[]> | null = null;
  const getGroups = () => (groups ??= buildSignatureGroups(doc, opts.sigMatcher));
  let restored = 0;
  let missing = 0;
  const elements: HTMLElement[] = [];

  for (const f of fields) {
    if (opts.skipEmpty && isLegacyEmptyField(f)) continue;

    const el = resolveTargetElement(doc, f, getGroups);
    if (el && hasProtectedAutocomplete(el)) continue;
    if (!el || !canRestoreTarget(el, f, opts)) { missing++; continue; }

    if (opts.skipEmpty && f.kind === 'checkbox' && f.value !== 'true' && !(el as HTMLInputElement).checked) {
      continue;
    }

    const inputType = detectInputType(el);
    const needsAsyncWidget =
      inputType === 'custom-select'
      || (inputType === 'date' && (el as HTMLInputElement).readOnly);

    let targetEl: HTMLElement | null = null;
    if (needsAsyncWidget) {
      const valueToFill = (f.displayValue && f.displayValue.trim()) || f.value;
      if (valueToFill) {
        try {
          const ok = await fillElement(el, valueToFill, inputType);
          if (ok) targetEl = el as HTMLElement;
        } catch {
          targetEl = null;
        }
      }
    } else {
      targetEl = restoreOne(el, f);
    }

    if (!targetEl) { missing++; continue; }

    targetEl.setAttribute('data-formpilot-restored', marker);
    elements.push(targetEl);
    restored++;
  }

  return { restored, missing, elements };
}

function dispatchTextInputEvents(el: Element, value: string): void {
  const inputEvt = typeof InputEvent === 'function'
    ? new InputEvent('input', { bubbles: true, cancelable: true, data: value, inputType: 'insertText' })
    : new Event('input', { bubbles: true, cancelable: true });
  el.dispatchEvent(inputEvt);
  el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new FocusEvent('blur', { bubbles: true, cancelable: true }));
}

function restoreOne(el: Element, f: CapturedField): HTMLElement | null {
  if ((el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).disabled) return null;

  switch (f.kind) {
    case 'text':
    case 'textarea':
    case 'date': {
      const input = el as HTMLInputElement | HTMLTextAreaElement;
      if (input.readOnly) return null;
      // Focus BEFORE mutating `.value` so React/AntD controlled inputs that
      // re-render on focus do not overwrite the restored value back to stale state.
      try { input.focus?.(); } catch { /* ignore */ }
      input.dispatchEvent(new FocusEvent('focus', { bubbles: true, cancelable: true }));
      setNativeValue(input, f.value);
      dispatchTextInputEvents(input, f.value);
      return input.value === f.value ? input : null;
    }

    case 'select':
      if (el.tagName !== 'SELECT') return null;
      return restoreSelect(el as HTMLSelectElement, f.value, f.displayValue);

    case 'radio':
      return restoreRadio(el as HTMLInputElement, f.value, f.displayValue);

    case 'checkbox': {
      const c = el as HTMLInputElement;
      const want = f.value === 'true';
      const prior = c.checked;
      setNativeChecked(c, want);
      dispatchInputEvents(c);
      if (prior !== want) syncHiddenProxy(c);
      return c.checked === want ? c : null;
    }
    case 'contenteditable': {
      const h = el as HTMLElement;
      try { h.focus?.(); } catch { /* ignore */ }
      h.dispatchEvent(new FocusEvent('focus', { bubbles: true, cancelable: true }));
      h.textContent = f.value;
      dispatchTextInputEvents(h, f.value);
      return (h.textContent ?? '').trim() === f.value.trim() ? h : null;
    }
  }
}

function restoreSelect(
  el: HTMLSelectElement,
  value: string,
  displayValue?: string,
): HTMLElement | null {
  if (el.multiple) {
    const wanted = new Set(
      value.split(MULTI_VALUE_SEPARATOR).filter(Boolean).map((s) => s.toLowerCase()),
    );
    let matchedAny = false;
    for (const opt of Array.from(el.options)) {
      const hit = wanted.has(opt.value.toLowerCase()) || wanted.has(opt.text.trim().toLowerCase());
      opt.selected = hit;
      if (hit) matchedAny = true;
    }
    if (wanted.size > 0 && !matchedAny) return null;
    dispatchInputEvents(el);
    return el;
  }
  const matched = matchSelectOption(el, value)
    ?? (displayValue ? matchSelectOption(el, displayValue) : undefined);
  if (!matched) {
    setNativeValue(el, value);
    dispatchInputEvents(el);
    if (value && el.value !== value) return null;
    return el;
  }
  setNativeValue(el, matched.value);
  dispatchInputEvents(el);
  return el.value === matched.value ? el : null;
}

function restoreRadio(
  el: HTMLInputElement,
  value: string,
  displayValue?: string,
): HTMLElement | null {
  const target = findMatchingRadio(el, value, displayValue);
  if (!target) return null;
  setNativeChecked(target, true);
  dispatchInputEvents(target);
  syncHiddenProxy(target);
  return target.checked ? target : null;
}
