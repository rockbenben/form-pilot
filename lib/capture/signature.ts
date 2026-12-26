import { computeSignatureIndexed, findLabelTextIndexed } from '@/lib/engine/doc-index';

export function findLabelText(el: Element): string {
  return findLabelTextIndexed(el);
}

export function computeSignatureFor(el: Element): string {
  return computeSignatureIndexed(el);
}
