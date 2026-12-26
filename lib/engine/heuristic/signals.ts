import type { InputType } from '@/lib/engine/adapters/types';
import { DATE_HOST, SELECT_HOST, findLabelTextIndexed, isCustomSelectSelection, type DocumentIndex } from '@/lib/engine/doc-index';

export interface ElementSignals {
  nameAttr: string | null;
  idAttr: string | null;
  placeholder: string | null;
  labelText: string | null;
  ariaLabel: string | null;
  title: string | null;
  surroundingText: string | null;
  inputType: InputType;
  /** True when the input (or its immediate wrapper) directly follows a range separator like 「至」 or 「-」. */
  afterRangeSep?: boolean;
}

export function detectInputType(el: Element): InputType {
  const tag = el.tagName.toLowerCase();
  if (tag === 'select') return 'select';
  if (tag === 'textarea') return 'textarea';
  if (el.matches('[role=radio]')) return 'radio';
  if (el.matches('[role=checkbox]')) return 'checkbox';
  if (el.matches('[aria-haspopup=grid]')) return 'date';
  if (tag === 'input') {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    if (type === 'radio') return 'radio';
    if (type === 'checkbox') return 'checkbox';
    if (type === 'date' || type === 'datetime-local' || type === 'month') return 'date';
    const isReadOnly = (el as HTMLInputElement).readOnly || el.getAttribute('aria-readonly') === 'true';
    if (el.closest(DATE_HOST)) return 'date';
    // Preserve free-text search with an unlinked autocomplete popup.
    if (type === 'search' && !isReadOnly && el.matches('[role=combobox]:not([aria-controls],[aria-owns])')) return 'text';
    if (el.closest(SELECT_HOST)) return 'custom-select';
  }
  if (isCustomSelectSelection(el) || el.matches(SELECT_HOST)) return 'custom-select';
  const ce = el.getAttribute('contenteditable');
  if (ce === 'true' || ce === '' || ce === 'plaintext-only') return 'contenteditable';
  if ((el as HTMLElement).isContentEditable) return 'contenteditable';
  return 'text';
}

export function normaliseLabel(s: string): string {
  return s
    .replace(/[【\[（(]\s*(必填项?|选填|可选|非必填|optional|required)\s*[）)】\]]/giu, '')
    .replace(/\s+(optional|required|必填项?|选填)\s*$/iu, '')
    .replace(/[\s*＊:：]+$/u, '')
    .replace(/^[\s*＊]+/u, '')
    .trim();
}

const RANGE_SEP_RE = /^(?:至|到|~|～|-|–|—|to)$/i;

function isAfterRangeSeparator(el: Element): boolean {
  let cur: Element | null = el;
  for (let depth = 0; depth < 6 && cur; depth++) {
    let sib: Node | null = cur.previousSibling;
    while (sib) {
      const txt = sib.textContent?.trim() ?? '';
      if (txt) return RANGE_SEP_RE.test(txt);
      sib = sib.previousSibling;
    }
    cur = cur.parentElement;
  }
  return false;
}

export function findSurroundingText(el: Element): string | null {
  let sibling = el.previousSibling;
  while (sibling) {
    if (sibling.nodeType === 1) {
      const previous = sibling as Element;
      if (previous.matches('label[for],input,select,textarea,button,form,script,style') ||
          previous.querySelector('input,select,textarea,[contenteditable]')) return null;
    }
    const text = sibling.textContent?.trim();
    if (text) return text;
    sibling = sibling.previousSibling;
  }
  return null;
}

export function extractSignals(el: Element, index?: DocumentIndex, rawLabel?: string): ElementSignals {
  const raw = rawLabel ?? findLabelTextIndexed(el, index);
  const norm = raw ? normaliseLabel(raw) : '';
  const placeholder =
    el.getAttribute('placeholder')
    ?? (isCustomSelectSelection(el)
      ? (el.querySelector('.ivu-select-placeholder, .ui-select-placeholder')?.textContent?.trim() || null)
      : null);
  return {
    nameAttr: el.getAttribute('name'),
    idAttr: el.getAttribute('id'),
    placeholder,
    labelText: norm.length > 0 ? norm : null,
    ariaLabel: el.matches('[role=radio]') && norm ? null : el.getAttribute('aria-label'),
    title: el.getAttribute('title'),
    surroundingText: findSurroundingText(el),
    inputType: detectInputType(el),
    afterRangeSep: isAfterRangeSeparator(el),
  };
}
