import type { CustomField } from '@/lib/storage/types';
import { OTHER_PERSON } from '../doc-index';
import { isSensitiveLabel } from '@/lib/capture/sensitive';
import { extractSignals, normaliseLabel, type ElementSignals } from './signals';

export function normalizeCustomKey(value: string): string {
  return normaliseLabel(value.normalize('NFKC'))
    .replace(/[?？]+$/u, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[\s_-]+/g, ' ')
    .trim()
    .toLowerCase();
}

const equivalents = [
  ['邮政编码', '邮编', 'zip', 'zip code', 'postal code', 'postcode'],
  ['省份', '所在省份', 'province', 'address level1'],
  ['街道地址', 'street address'],
  ['收件地址', '收货地址', 'shipping address', 'delivery address'],
  ['开票抬头', '发票抬头', 'invoice title'],
  ['纳税人识别号', '税号', 'tax id'],
  ['饮食要求', '餐饮要求', '饮食偏好', 'dietary preferences'],
  ['姓', '姓氏', 'last name', 'family name', 'surname'],
  ['名', 'first name', 'given name'],
];

export function canonicalLabel(label: string): string {
  const key = normalizeCustomKey(label).replace(/^(?:请(?:输入|填写|选择)|please (?:enter|select) )\s*/i, '');
  return equivalents.find(group => group.includes(key))?.[0] ?? key;
}

export function matchCustomField(
  el: Element,
  custom: CustomField[],
  skipSensitive: boolean,
  precomputedSignals?: ElementSignals,
): CustomField | null {
  if (custom.length === 0) return null;
  const signals = precomputedSignals ?? extractSignals(el);
  const { labelText, ariaLabel, placeholder, title, nameAttr, idAttr } = signals;
  const visible = labelText && OTHER_PERSON.test(labelText) ? [labelText] : [labelText, ariaLabel].filter(Boolean);
  const token = el.getAttribute('autocomplete')?.trim().split(/\s+/).at(-1);
  const fallback = [placeholder, title, token, nameAttr, idAttr];
  if (skipSensitive && [...visible, ...fallback].some((text) => text && isSensitiveLabel(text))) return null;

  const candidates = visible.length ? visible : fallback;
  for (const text of candidates) {
    if (!text) continue;
    const key = normalizeCustomKey(text);
    if (!key) continue;
    const match = custom.find((field) =>
      typeof field?.key === 'string' && typeof field.value === 'string' && field.value.trim() &&
      normalizeCustomKey(field.key) === key);
    if (match) return match;
  }
  const primary = candidates.find(Boolean);
  if (!primary) return null;
  const key = normalizeCustomKey(primary);
  const group = equivalents.find(keys => keys.includes(key));
  if (!group) return null;
  const matches = custom.filter(field =>
    typeof field?.key === 'string' && typeof field.value === 'string' && field.value.trim() &&
    group.includes(normalizeCustomKey(field.key)));
  return matches.length === 1 ? matches[0] : null;
}
