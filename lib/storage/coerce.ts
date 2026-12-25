import type { FieldCandidate } from '@/lib/capture/candidate';
import type { CapturedFieldKind } from '@/lib/capture/types';

const CAPTURED_FIELD_KINDS = new Set<CapturedFieldKind>([
  'text',
  'textarea',
  'select',
  'radio',
  'checkbox',
  'date',
  'contenteditable',
]);

export function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function asRecord(v: unknown): Record<string, unknown> {
  return isRecord(v) ? v : {};
}

export function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

export function asFiniteNumber(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function asCapturedFieldKind(v: unknown): CapturedFieldKind {
  return typeof v === 'string' && CAPTURED_FIELD_KINDS.has(v as CapturedFieldKind)
    ? (v as CapturedFieldKind)
    : 'text';
}

export function normalizeCandidate(
  raw: unknown,
  fallbackId: string,
  fallbackTime: number,
): FieldCandidate | null {
  if (!isRecord(raw) || typeof raw.value !== 'string') return null;
  const cand: FieldCandidate = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : fallbackId,
    value: raw.value,
    hitCount: asFiniteNumber(raw.hitCount, 0),
    createdAt: asFiniteNumber(raw.createdAt, fallbackTime),
    updatedAt: asFiniteNumber(raw.updatedAt, fallbackTime),
    lastUrl: asString(raw.lastUrl),
  };
  if (typeof raw.displayValue === 'string') cand.displayValue = raw.displayValue;
  if (typeof raw.label === 'string') cand.label = raw.label;
  return cand;
}
