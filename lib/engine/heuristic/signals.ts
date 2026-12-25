import type { InputType } from '@/lib/engine/adapters/types';
import { findLabelText as captureFindLabelText } from '@/lib/capture/signature';
import { findLabelTextIndexed, type DocumentIndex } from '@/lib/engine/doc-index';

export interface ElementSignals {
  nameAttr: string | null;
  idAttr: string | null;
  placeholder: string | null;
  labelText: string | null;
  ariaLabel: string | null;
  title: string | null;
  surroundingText: string | null;
  inputType: InputType;
}

export function detectInputType(el: Element): InputType {
  const tag = el.tagName.toLowerCase();
  if (tag === 'select') return 'select';
  if (tag === 'textarea') return 'textarea';
  if (tag === 'input') {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    if (type === 'radio') return 'radio';
    if (type === 'checkbox') return 'checkbox';
    if (type === 'date' || type === 'datetime-local' || type === 'month') return 'date';
  }
  const ce = el.getAttribute('contenteditable');
  if (ce === 'true' || ce === '' || ce === 'plaintext-only') return 'contenteditable';
  if ((el as HTMLElement).isContentEditable) return 'contenteditable';
  return 'text';
}

export function normaliseLabel(s: string): string {
  return s.replace(/[\s*＊:：]+$/u, '').replace(/^[\s*＊]+/u, '').trim();
}

export function findSurroundingText(el: Element): string | null {
  let sibling = el.previousSibling;
  while (sibling) {
    const text = sibling.textContent?.trim();
    if (text) return text;
    sibling = sibling.previousSibling;
  }
  return null;
}

export function extractSignals(el: Element, index?: DocumentIndex, rawLabel?: string): ElementSignals {
  const raw = rawLabel ?? (index ? findLabelTextIndexed(el, index) : captureFindLabelText(el));
  const norm = raw ? normaliseLabel(raw) : '';
  return {
    nameAttr: el.getAttribute('name'),
    idAttr: el.getAttribute('id'),
    placeholder: el.getAttribute('placeholder'),
    labelText: norm.length > 0 ? norm : null,
    ariaLabel: el.getAttribute('aria-label'),
    title: el.getAttribute('title'),
    surroundingText: findSurroundingText(el),
    inputType: detectInputType(el),
  };
}
