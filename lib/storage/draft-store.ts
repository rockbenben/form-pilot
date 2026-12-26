// lib/storage/draft-store.ts
import type { CapturedField, DraftSnapshot } from '@/lib/capture/types';
import { asCapturedFieldKind, asFiniteNumber, asString, isRecord } from './coerce';

const KEY = 'formpilot:drafts';

/** 30 days in milliseconds. */
export const DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function normalizeField(raw: unknown): CapturedField | null {
  if (!isRecord(raw)) return null;
  const field: CapturedField = {
    selector: asString(raw.selector),
    index: asFiniteNumber(raw.index, 0),
    kind: asCapturedFieldKind(raw.kind),
    value: asString(raw.value),
    signature: asString(raw.signature),
    label: asString(raw.label),
  };
  if (typeof raw.displayValue === 'string') field.displayValue = raw.displayValue;
  return field;
}

async function readAll(): Promise<Record<string, DraftSnapshot>> {
  const res = await chrome.storage.local.get(KEY);
  const raw = res[KEY];
  if (!isRecord(raw)) return {};
  const out: Record<string, DraftSnapshot> = {};
  for (const [key, item] of Object.entries(raw)) {
    if (!isRecord(item)) continue;
    if (typeof item.url !== 'string' || item.url.length === 0) continue;
    if (typeof item.savedAt !== 'number' || !Number.isFinite(item.savedAt)) continue;
    if (!Array.isArray(item.fields)) continue;
    const fields: CapturedField[] = [];
    for (const f of item.fields) {
      const normalized = normalizeField(f);
      if (normalized) fields.push(normalized);
    }
    out[key] = { url: item.url, savedAt: item.savedAt, fields };
  }
  return out;
}

async function writeAll(all: Record<string, DraftSnapshot>): Promise<void> {
  await chrome.storage.local.set({ [KEY]: all });
}

function isExpired(snap: DraftSnapshot, now = Date.now()): boolean {
  return now - snap.savedAt > DRAFT_TTL_MS;
}

/**
 * Explicit saves replace the snapshot. Autosaves pass the last draft written
 * by this page (null after navigation), never a draft merely read for display.
 * Refuse to replace an outstanding draft or another page's newer revision.
 */
export async function saveDraft(
  url: string, fields: CapturedField[], previous?: DraftSnapshot | null,
): Promise<DraftSnapshot | null> {
  const all = await readAll();
  const now = Date.now();
  for (const [u, snap] of Object.entries(all)) {
    if (isExpired(snap, now)) delete all[u];
  }
  const current = all[url];
  if (previous !== undefined && current &&
      (previous?.url !== url || previous.savedAt !== current.savedAt)) return null;
  // Two commits can land within the same millisecond.
  const savedAt = current ? Math.max(now, current.savedAt + 1) : now;
  all[url] = { url, savedAt, fields };
  await writeAll(all);
  return all[url];
}

/** Return the non-expired draft for a URL, or null. */
export async function getDraft(url: string): Promise<DraftSnapshot | null> {
  const all = await readAll();
  const d = all[url];
  if (!d) return null;
  if (isExpired(d)) return null;
  return d;
}

/** A slow restore must not consume a draft saved while it was filling controls. */
export async function deleteDraft(url: string, restored?: DraftSnapshot): Promise<void> {
  const all = await readAll();
  if (restored && (restored.url !== url || all[url]?.savedAt !== restored.savedAt)) return;
  if (url in all) {
    delete all[url];
    await writeAll(all);
  }
}

/** List all non-expired drafts. */
export async function listDrafts(): Promise<DraftSnapshot[]> {
  const all = await readAll();
  return Object.values(all).filter((d) => !isExpired(d));
}
