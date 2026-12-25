// lib/storage/page-memory-store.ts
import type { CapturedField, PageMemoryEntry } from '@/lib/capture/types';
import { asCapturedFieldKind, asFiniteNumber, asString, isRecord } from './coerce';

const KEY = 'formpilot:pageMemory';

function normalizeEntry(raw: unknown): PageMemoryEntry | null {
  if (!isRecord(raw)) return null;
  const signature = asString(raw.signature);
  if (!signature) return null;
  return {
    signature,
    index: asFiniteNumber(raw.index, 0),
    kind: asCapturedFieldKind(raw.kind),
    value: asString(raw.value),
    updatedAt: asFiniteNumber(raw.updatedAt, 0),
  };
}

async function readAll(): Promise<Record<string, PageMemoryEntry[]>> {
  const res = await chrome.storage.local.get(KEY);
  const raw = res[KEY];
  if (!isRecord(raw)) return {};
  const out: Record<string, PageMemoryEntry[]> = {};
  for (const [url, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    const entries: PageMemoryEntry[] = [];
    for (const item of list) {
      const normalized = normalizeEntry(item);
      if (normalized) entries.push(normalized);
    }
    if (entries.length > 0) out[url] = entries;
  }
  return out;
}

async function writeAll(all: Record<string, PageMemoryEntry[]>): Promise<void> {
  await chrome.storage.local.set({ [KEY]: all });
}

function toEntry(f: CapturedField, now: number): PageMemoryEntry {
  return {
    signature: f.signature,
    index: f.index,
    kind: f.kind,
    value: f.value,
    updatedAt: now,
  };
}

/** Merge-save: same (signature, index) overwrites; others preserved; new ones appended. */
export async function savePageMemory(
  url: string,
  fields: CapturedField[],
): Promise<number> {
  const all = await readAll();
  const existing = all[url] ?? [];
  const now = Date.now();

  const byKey = new Map<string, PageMemoryEntry>();
  for (const e of existing) byKey.set(`${e.signature}|${e.index}`, e);
  for (const f of fields) byKey.set(`${f.signature}|${f.index}`, toEntry(f, now));

  all[url] = Array.from(byKey.values());
  await writeAll(all);
  return fields.length;
}

export async function getPageMemory(url: string): Promise<PageMemoryEntry[]> {
  const all = await readAll();
  return all[url] ?? [];
}

export async function deletePageMemory(url: string): Promise<void> {
  const all = await readAll();
  if (url in all) {
    delete all[url];
    await writeAll(all);
  }
}

export async function listPageMemory(): Promise<Record<string, PageMemoryEntry[]>> {
  return readAll();
}
