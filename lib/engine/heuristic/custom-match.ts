import type { CustomField } from '@/lib/storage/types';
import { isSensitiveLabel } from '@/lib/capture/sensitive';
import { extractSignals, type ElementSignals } from './signals';

export function normalizeCustomKey(value: string): string {
  return value
    .replace(/^[\s*＊]+/u, '')
    .replace(/[\s*＊:：?？]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function matchCustomField(
  el: Element,
  custom: CustomField[],
  skipSensitive: boolean,
  precomputedSignals?: ElementSignals,
): CustomField | null {
  if (custom.length === 0) return null;
  const signals = precomputedSignals ?? extractSignals(el);
  const texts = [
    signals.labelText,
    signals.ariaLabel,
    signals.placeholder,
    signals.nameAttr,
    signals.idAttr,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map(normalizeCustomKey);
  if (texts.length === 0) return null;
  if (skipSensitive && texts.some((text) => isSensitiveLabel(text))) return null;

  for (const field of custom) {
    if (typeof field?.key !== 'string' || typeof field?.value !== 'string') continue;
    if (!field.key.trim() || !field.value.trim()) continue;
    if (texts.includes(normalizeCustomKey(field.key))) return field;
  }
  return null;
}
