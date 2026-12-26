import { cssEscape } from '@/lib/capture/css-escape';
import { textWithoutControls } from '../doc-index';
import { expandValueCandidates } from './value-match';

export type ChoiceElement = HTMLInputElement | HTMLOptionElement;

export function radioGroup(el: HTMLInputElement): HTMLInputElement[] {
  const name = el.name;
  const root = name ? el.ownerDocument : el.closest('div, fieldset, form') ?? el.parentElement;
  if (!root) return [];
  const selector = name ? 'input[type="radio"][name="' + cssEscape(name) + '"]' : 'input[type="radio"]:not([name])';
  return Array.from(root.querySelectorAll<HTMLInputElement>(selector))
    .filter(r => r.form === el.form);
}

export function choiceLabel(el: ChoiceElement): string {
  if (el instanceof HTMLOptionElement) return el.label.trim() || el.value;
  const text = el.labels?.[0] && textWithoutControls(el.labels[0]);
  if (text) return text;
  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) return aria;
  const next = el.nextSibling;
  if (next && (next.nodeType === 3 || next.nodeName === 'SPAN') && next.textContent?.trim()) {
    return next.textContent.trim();
  }
  return el.value;
}

const normalize = (s: string) => s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

export function matchChoice<T extends ChoiceElement>(options: T[], value: string, path?: string): T | undefined {
  const choices = options.filter(el => !el.matches(':disabled,[aria-disabled="true"]'))
    .map(el => ({ el, label: normalize(choiceLabel(el)), code: normalize(el.value) }));
  const candidates = expandValueCandidates(value, path).map(normalize);
  for (const candidate of candidates) {
    const byLabel = choices.filter(c => c.label === candidate);
    if (byLabel.length === 1) return byLabel[0].el;
    const byCode = choices.filter(c => c.code === candidate);
    if (byCode.length === 1) return byCode[0].el;
  }
  // Accept a unique complete term in a bilingual label, never e.g. "male" in "female".
  for (const candidate of candidates) {
    if (candidate.length < 2 || /^(?:yes|no|true|false|on|off)$/.test(candidate)) continue;
    const matches = choices.filter(c => !/^(?:not|no|non|without)\b/.test(c.label) && c.label.split(/[\s/|()·,，]+/).includes(candidate));
    if (matches.length === 1) return matches[0].el;
  }
}
