import type { CustomField } from '@/lib/storage/types';
import { isSensitiveLabel } from '@/lib/capture/sensitive';
import { extractSignals } from './signals';

/**
 * Compare a custom-field key with everything a form gives us for a field.
 * Labels in the wild arrive with a trailing colon, a required asterisk, or
 * stray whitespace; the user's key should not have to reproduce those.
 */
export function normalizeCustomKey(value: string): string {
  return value
    .replace(/^[\s*＊]+/u, '')
    .replace(/[\s*＊:：?？]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Find the user-defined answer for an unrecognized field.
 *
 * This is deliberately only called for fields the adapter/heuristic couldn't
 * identify: a custom key must not override a standard resume mapping. A
 * sensitive label is skipped while the user has the default "skip sensitive
 * fields" setting on, even if they typed that key themselves.
 */
export function matchCustomField(
  el: Element,
  custom: CustomField[],
  skipSensitive: boolean,
): CustomField | null {
  if (custom.length === 0) return null;
  const signals = extractSignals(el);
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
    if (!field.key.trim() || !field.value.trim()) continue;
    if (texts.includes(normalizeCustomKey(field.key))) return field;
  }
  return null;
}
