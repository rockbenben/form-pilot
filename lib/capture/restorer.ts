import type { CapturedField } from './types';
import { setNativeValue, setNativeChecked } from './native-set';
import { MULTI_VALUE_SEPARATOR } from './element-value';
import { cssEscape } from './css-escape';
import { computeSignatureIndexed, indexDocument } from '@/lib/engine/doc-index';
import { dispatchInputEvents, matchSelectOption, syncHiddenProxy } from '@/lib/engine/heuristic/fillers';

export interface RestoreOptions {
  sigMatcher?: (el: Element) => string;
  marker?: string;
}

export interface RestoreResult {
  restored: number;
  missing: number;
  elements: HTMLElement[];
}

function buildSignatureGroups(doc: Document, sigMatcher?: (el: Element) => string): Map<string, Element[]> {
  const index = indexDocument(doc);
  const map = new Map<string, Element[]>();
  for (const el of index.controls) {
    const tag = el.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') continue;
    const sig = sigMatcher ? sigMatcher(el) : computeSignatureIndexed(el, index);
    const arr = map.get(sig);
    if (arr) arr.push(el);
    else map.set(sig, [el]);
  }
  return map;
}

export function restoreFields(
  doc: Document,
  fields: CapturedField[],
  opts: RestoreOptions = {},
): RestoreResult {
  const marker = opts.marker ?? 'draft';
  let groups: Map<string, Element[]> | null = null;
  let restored = 0;
  let missing = 0;
  const elements: HTMLElement[] = [];

  for (const f of fields) {
    let el: Element | null = null;
    try {
      const matched = doc.querySelectorAll(f.selector);
      if (matched.length === 1) el = matched[0];
    } catch { /* invalid selector */ }

    if (!el && f.signature) {
      groups ??= buildSignatureGroups(doc, opts.sigMatcher);
      el = groups.get(f.signature)?.[f.index] ?? null;
    }
    if (!el) { missing++; continue; }

    const targetEl = restoreOne(el, f);
    if (!targetEl) { missing++; continue; }

    targetEl.setAttribute('data-formpilot-restored', marker);
    elements.push(targetEl);
    restored++;
  }

  return { restored, missing, elements };
}

function restoreOne(el: Element, f: CapturedField): HTMLElement | null {
  switch (f.kind) {
    case 'text':
    case 'textarea':
    case 'date':
      setNativeValue(el as HTMLInputElement | HTMLTextAreaElement, f.value);
      dispatchInputEvents(el);
      return el as HTMLElement;

    case 'select':
      return restoreSelect(el as HTMLSelectElement, f.value);

    case 'radio':
      return restoreRadio(el as HTMLInputElement, f.value);

    case 'checkbox': {
      const c = el as HTMLInputElement;
      const want = f.value === 'true';
      const prior = c.checked;
      setNativeChecked(c, want);
      dispatchInputEvents(c);
      if (prior !== want) syncHiddenProxy(c);
      return c;
    }
    case 'contenteditable': {
      const h = el as HTMLElement;
      h.textContent = f.value;
      dispatchInputEvents(h);
      return h;
    }
  }
}

function restoreSelect(el: HTMLSelectElement, value: string): HTMLElement {
  if (el.multiple) {
    const wanted = new Set(
      value.split(MULTI_VALUE_SEPARATOR).filter(Boolean).map((s) => s.toLowerCase()),
    );
    for (const opt of Array.from(el.options)) {
      opt.selected = wanted.has(opt.value.toLowerCase()) || wanted.has(opt.text.trim().toLowerCase());
    }
    dispatchInputEvents(el);
    return el;
  }
  const matched = matchSelectOption(el, value);
  setNativeValue(el, matched ? matched.value : value);
  dispatchInputEvents(el);
  return el;
}

function restoreRadio(el: HTMLInputElement, value: string): HTMLElement {
  let target: HTMLInputElement | null = el.value === value ? el : null;
  if (!target) {
    const name = el.getAttribute('name');
    const root = name ? (el.closest('form') ?? el.ownerDocument) : null;
    if (name && root) {
      target =
        Array.from(
          root.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${cssEscape(name)}"]`),
        ).find((r) => r.value === value) ?? null;
    }
  }

  if (!target) {
    setNativeChecked(el, false);
    dispatchInputEvents(el);
    return el;
  }
  setNativeChecked(target, true);
  dispatchInputEvents(target);
  syncHiddenProxy(target);
  return target;
}
