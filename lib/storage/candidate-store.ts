import type { CapturedField, CapturedFieldKind, PageMemoryEntry } from '@/lib/capture/types';
import {
  WEAK_CANDIDATE_AGE_MS,
  WEAK_CANDIDATE_HIT_THRESHOLD,
} from '@/lib/capture/constants';
import {
  type FieldCandidate,
  candidateMatches,
  resolveCandidate,
} from '@/lib/capture/candidate';
import { applyWriteback, type WriteBackPair } from '@/lib/capture/writeback';
import { getResume, resolveActiveResume, updateResume } from './resume-store';
import { getPageMemory } from './page-memory-store';
import type { Resume } from './types';
import {
  asCapturedFieldKind,
  asFiniteNumber,
  asString,
  isRecord,
  normalizeCandidate,
} from './coerce';

export type { FieldCandidate } from '@/lib/capture/candidate';
export { resolveCandidate } from '@/lib/capture/candidate';

export const KEY_FORM_ENTRIES = 'formpilot:formEntries';
const KEY_FIELD_DOMAIN_PREFS = 'formpilot:fieldDomainPrefs';
const KEY_PROFILE_DOMAIN_PREFS = 'formpilot:profileDomainPrefs';

export type FieldDomainPrefs = Record<string, Record<string, string>>;
export type ProfileCandidatePath = 'basic.phone' | 'basic.email';
export type ProfileDomainPrefs = Record<string, Record<string, Record<string, string>>>;

export interface FormEntry {
  signature: string;
  /** Original saved answer behind an independent approved copy. */
  linkedSignature?: string;
  kind: CapturedFieldKind;
  label: string;
  candidates: FieldCandidate[];
  pinnedId: string | null;
}

export type FormEntriesMap = Record<string, FormEntry>;

// ─── Per-key serialized write queue ───────────────────────────────────────────

const keyQueues = new Map<string, Promise<unknown>>();

export function serializeKey<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = keyQueues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  keyQueues.set(key, next);
  return next.finally(() => {
    if (keyQueues.get(key) === next) keyQueues.delete(key);
  });
}

async function writeKey(key: string, value: unknown): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

export function normalizeFieldDomainPrefs(raw: unknown): FieldDomainPrefs {
  if (!isRecord(raw)) return {};
  const out: FieldDomainPrefs = {};
  for (const [sig, domains] of Object.entries(raw)) {
    if (!isRecord(domains)) continue;
    const clean: Record<string, string> = {};
    for (const [domain, candId] of Object.entries(domains)) {
      if (typeof candId === 'string') clean[domain] = candId;
    }
    if (Object.keys(clean).length > 0) out[sig] = clean;
  }
  return out;
}

export function normalizeProfileDomainPrefs(raw: unknown): ProfileDomainPrefs {
  if (!isRecord(raw)) return {};
  const out: ProfileDomainPrefs = {};
  for (const [resumeId, paths] of Object.entries(raw)) {
    if (!isRecord(paths)) continue;
    const cleanPaths: Record<string, Record<string, string>> = {};
    for (const [path, domains] of Object.entries(paths)) {
      if (!isRecord(domains)) continue;
      const cleanDomains: Record<string, string> = {};
      for (const [domain, candId] of Object.entries(domains)) {
        if (typeof candId === 'string') cleanDomains[domain] = candId;
      }
      if (Object.keys(cleanDomains).length > 0) cleanPaths[path] = cleanDomains;
    }
    if (Object.keys(cleanPaths).length > 0) out[resumeId] = cleanPaths;
  }
  return out;
}

export function normalizeFormEntriesMap(raw: unknown): FormEntriesMap {
  if (!isRecord(raw)) return {};
  const out: FormEntriesMap = {};
  for (const [sig, item] of Object.entries(raw)) {
    if (!isRecord(item)) continue;
    let candidates: FieldCandidate[] = [];
    let pinnedId: string | null = null;
    if (Array.isArray(item.candidates)) {
      for (let i = 0; i < item.candidates.length; i++) {
        const cand = normalizeCandidate(item.candidates[i], `legacy:${sig}-${i}`, 0);
        if (cand) candidates.push(cand);
      }
      pinnedId = typeof item.pinnedId === 'string' ? item.pinnedId : null;
    } else if (
      typeof item.value === 'string' &&
      (item.value.length > 0 || (typeof item.displayValue === 'string' && item.displayValue.length > 0))
    ) {
      const updatedAt = asFiniteNumber(item.updatedAt, 0);
      const legacyCand: FieldCandidate = {
        id: `legacy:${sig}`,
        value: item.value,
        hitCount: asFiniteNumber(item.hitCount, 0),
        createdAt: updatedAt,
        updatedAt,
        lastUrl: asString(item.lastUrl),
      };
      if (typeof item.displayValue === 'string') legacyCand.displayValue = item.displayValue;
      candidates = [legacyCand];
      pinnedId = null;
    }
    if (candidates.length === 0) continue;
    out[sig] = {
      signature: sig,
      ...(sig.startsWith('manual:linked:') && typeof item.linkedSignature === 'string' && item.linkedSignature
        ? { linkedSignature: item.linkedSignature } : {}),
      kind: asCapturedFieldKind(item.kind),
      label: asString(item.label),
      candidates,
      pinnedId,
    };
  }
  return out;
}

async function readFieldDomainPrefs(): Promise<FieldDomainPrefs> {
  const res = await chrome.storage.local.get(KEY_FIELD_DOMAIN_PREFS);
  return normalizeFieldDomainPrefs(res[KEY_FIELD_DOMAIN_PREFS]);
}

async function readProfileDomainPrefs(): Promise<ProfileDomainPrefs> {
  const res = await chrome.storage.local.get(KEY_PROFILE_DOMAIN_PREFS);
  return normalizeProfileDomainPrefs(res[KEY_PROFILE_DOMAIN_PREFS]);
}

async function readFormEntries(): Promise<FormEntriesMap> {
  const res = await chrome.storage.local.get(KEY_FORM_ENTRIES);
  return normalizeFormEntriesMap(res[KEY_FORM_ENTRIES]);
}

// ─── Shared pure helpers ──────────────────────────────────────────────────────

function candidateId(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function makeCandidate(
  value: string,
  opts: { displayValue?: string; label?: string; lastUrl: string; hitCount: number; now?: number },
): FieldCandidate {
  const now = opts.now ?? Date.now();
  return {
    id: candidateId(),
    value,
    ...(opts.displayValue !== undefined ? { displayValue: opts.displayValue } : {}),
    ...(opts.label !== undefined ? { label: opts.label } : {}),
    hitCount: opts.hitCount,
    createdAt: now,
    updatedAt: now,
    lastUrl: opts.lastUrl,
  };
}

function removePrefCandidate(bucket: Record<string, string> | undefined, candidateId: string): boolean {
  if (!bucket) return false;
  let changed = false;
  for (const [domain, id] of Object.entries(bucket)) {
    if (id === candidateId) {
      delete bucket[domain];
      changed = true;
    }
  }
  return changed;
}

export function normalizeDomain(hostname: string): string {
  return hostname.replace(/^www\./, '');
}

// ─── Field domain prefs (Phase A) ─────────────────────────────────────────────

export async function listFieldDomainPrefs(): Promise<FieldDomainPrefs> {
  return readFieldDomainPrefs();
}

export function setDomainPref(signature: string, domain: string, candidateId: string): Promise<void> {
  return serializeKey(KEY_FIELD_DOMAIN_PREFS, async () => {
    const all = await listFieldDomainPrefs();
    (all[signature] ??= {})[domain] = candidateId;
    await writeKey(KEY_FIELD_DOMAIN_PREFS, all);
  });
}

export function clearDomainPref(signature: string, domain: string): Promise<void> {
  return serializeKey(KEY_FIELD_DOMAIN_PREFS, async () => {
    const all = await listFieldDomainPrefs();
    if (!all[signature]) return;
    delete all[signature][domain];
    if (Object.keys(all[signature]).length === 0) delete all[signature];
    await writeKey(KEY_FIELD_DOMAIN_PREFS, all);
  });
}

export function clearDomainPrefsForSignature(signature: string): Promise<void> {
  return serializeKey(KEY_FIELD_DOMAIN_PREFS, async () => {
    const all = await listFieldDomainPrefs();
    if (!(signature in all)) return;
    delete all[signature];
    await writeKey(KEY_FIELD_DOMAIN_PREFS, all);
  });
}

export function clearPrefsPointingToCandidate(signature: string, candidateId: string): Promise<void> {
  return serializeKey(KEY_FIELD_DOMAIN_PREFS, async () => {
    const all = await listFieldDomainPrefs();
    if (!removePrefCandidate(all[signature], candidateId)) return;
    if (Object.keys(all[signature]).length === 0) delete all[signature];
    await writeKey(KEY_FIELD_DOMAIN_PREFS, all);
  });
}

export function clearAllFieldDomainPrefs(): Promise<void> {
  return serializeKey(KEY_FIELD_DOMAIN_PREFS, () => writeKey(KEY_FIELD_DOMAIN_PREFS, {}));
}

export function mergeFieldDomainPrefs(incoming: FieldDomainPrefs): Promise<void> {
  if (Object.keys(incoming).length === 0) return Promise.resolve();
  return serializeKey(KEY_FIELD_DOMAIN_PREFS, async () => {
    const all = await readFieldDomainPrefs();
    for (const [sig, domains] of Object.entries(incoming)) {
      const target = (all[sig] ??= {});
      for (const [domain, candId] of Object.entries(domains)) {
        if (!(domain in target)) target[domain] = candId;
      }
    }
    await writeKey(KEY_FIELD_DOMAIN_PREFS, all);
  });
}

// ─── Profile domain prefs (Phase B) ───────────────────────────────────────────

export async function listAllProfileDomainPrefs(): Promise<ProfileDomainPrefs> {
  return readProfileDomainPrefs();
}

export async function listForResume(resumeId: string): Promise<Record<string, Record<string, string>>> {
  const all = await readProfileDomainPrefs();
  return all[resumeId] ?? {};
}

export function mergeProfileDomainPrefs(incoming: ProfileDomainPrefs): Promise<void> {
  if (Object.keys(incoming).length === 0) return Promise.resolve();
  return serializeKey(KEY_PROFILE_DOMAIN_PREFS, async () => {
    const all = await readProfileDomainPrefs();
    for (const [resumeId, paths] of Object.entries(incoming)) {
      const resumeTarget = (all[resumeId] ??= {});
      for (const [path, domains] of Object.entries(paths)) {
        const pathTarget = (resumeTarget[path] ??= {});
        for (const [domain, candId] of Object.entries(domains)) {
          if (!(domain in pathTarget)) pathTarget[domain] = candId;
        }
      }
    }
    await writeKey(KEY_PROFILE_DOMAIN_PREFS, all);
  });
}

export function setProfileDomainPref(
  resumeId: string,
  path: ProfileCandidatePath,
  domain: string,
  candidateId: string,
): Promise<void> {
  return serializeKey(KEY_PROFILE_DOMAIN_PREFS, async () => {
    const all = await readProfileDomainPrefs();
    ((all[resumeId] ??= {})[path] ??= {})[domain] = candidateId;
    await writeKey(KEY_PROFILE_DOMAIN_PREFS, all);
  });
}

export function clearProfileDomainPref(
  resumeId: string,
  path: ProfileCandidatePath,
  domain: string,
): Promise<void> {
  return serializeKey(KEY_PROFILE_DOMAIN_PREFS, async () => {
    const all = await readProfileDomainPrefs();
    const pathMap = all[resumeId]?.[path];
    if (!pathMap) return;
    delete pathMap[domain];
    if (Object.keys(pathMap).length === 0) delete all[resumeId][path];
    if (Object.keys(all[resumeId]).length === 0) delete all[resumeId];
    await writeKey(KEY_PROFILE_DOMAIN_PREFS, all);
  });
}

export function clearProfileDomainPrefsForPath(
  resumeId: string,
  path: ProfileCandidatePath,
): Promise<void> {
  return serializeKey(KEY_PROFILE_DOMAIN_PREFS, async () => {
    const all = await readProfileDomainPrefs();
    if (!all[resumeId]?.[path]) return;
    delete all[resumeId][path];
    if (Object.keys(all[resumeId]).length === 0) delete all[resumeId];
    await writeKey(KEY_PROFILE_DOMAIN_PREFS, all);
  });
}

export function clearProfileDomainPrefsForResume(resumeId: string): Promise<void> {
  return serializeKey(KEY_PROFILE_DOMAIN_PREFS, async () => {
    const all = await readProfileDomainPrefs();
    if (!(resumeId in all)) return;
    delete all[resumeId];
    await writeKey(KEY_PROFILE_DOMAIN_PREFS, all);
  });
}

export function clearPrefsPointingToProfileCandidate(
  resumeId: string,
  path: ProfileCandidatePath,
  candidateId: string,
): Promise<void> {
  return serializeKey(KEY_PROFILE_DOMAIN_PREFS, async () => {
    const all = await readProfileDomainPrefs();
    const pathMap = all[resumeId]?.[path];
    if (!removePrefCandidate(pathMap, candidateId)) return;
    if (Object.keys(pathMap).length === 0) delete all[resumeId][path];
    if (Object.keys(all[resumeId]).length === 0) delete all[resumeId];
    await writeKey(KEY_PROFILE_DOMAIN_PREFS, all);
  });
}

// ─── Cross-URL form entries (Phase A) ─────────────────────────────────────────

function gcEntry(entry: FormEntry | undefined, now: number): void {
  if (!entry || entry.candidates.length <= 1) return;
  const survivors = entry.candidates.filter((c) => {
    const weak = c.hitCount < WEAK_CANDIDATE_HIT_THRESHOLD;
    const stale = now - c.updatedAt > WEAK_CANDIDATE_AGE_MS;
    return !(weak && stale && c.id !== entry.pinnedId);
  });
  entry.candidates = survivors.length > 0
    ? survivors
    : [[...entry.candidates].sort((a, b) => b.updatedAt - a.updatedAt)[0]];
  if (entry.pinnedId && !entry.candidates.some((c) => c.id === entry.pinnedId)) {
    entry.pinnedId = null;
  }
}

export async function saveFormEntries(fields: CapturedField[], sourceUrl: string): Promise<number> {
  const bySignature = new Map<string, CapturedField>();
  for (const f of fields) {
    if (f.signature && (f.value || f.displayValue)) bySignature.set(f.signature, f);
  }
  if (bySignature.size === 0) return 0;

  return serializeKey(KEY_FORM_ENTRIES, async () => {
    const all = await readFormEntries();
    const now = Date.now();
    for (const [sig, f] of bySignature) {
      const entry = all[sig];
      if (!entry) {
        all[sig] = {
          signature: sig,
          kind: asCapturedFieldKind(f.kind),
          label: asString(f.label),
          candidates: [makeCandidate(f.value, { displayValue: f.displayValue, lastUrl: sourceUrl, hitCount: 1, now })],
          pinnedId: null,
        };
      } else {
        if (typeof f.label === 'string' && f.label.length > 0) {
          entry.label = f.label;
        }
        if (f.kind === 'checkbox') {
          const only = entry.candidates[0];
          if (only && candidateMatches(only, f.value, f.displayValue)) {
            only.hitCount++;
            only.updatedAt = now;
            only.lastUrl = sourceUrl;
          } else {
            entry.candidates = [makeCandidate(f.value, { displayValue: f.displayValue, lastUrl: sourceUrl, hitCount: 1, now })];
            entry.pinnedId = null;
          }
        } else {
          const match = entry.candidates.find((c) => candidateMatches(c, f.value, f.displayValue));
          if (match) {
            match.hitCount++;
            match.updatedAt = now;
            match.lastUrl = sourceUrl;
          } else {
            entry.candidates.push(makeCandidate(f.value, { displayValue: f.displayValue, lastUrl: sourceUrl, hitCount: 1, now }));
          }
        }
      }
      gcEntry(all[sig], now);
      if (all[sig]?.candidates.length === 0) delete all[sig];
    }
    await writeKey(KEY_FORM_ENTRIES, all);
    return bySignature.size;
  });
}

export async function listFormEntries(): Promise<FormEntriesMap> {
  return readFormEntries();
}

export function mergeFormEntries(incoming: FormEntriesMap): Promise<void> {
  if (Object.keys(incoming).length === 0) return Promise.resolve();
  return serializeKey(KEY_FORM_ENTRIES, async () => {
    const all = await readFormEntries();
    for (const [sig, entry] of Object.entries(incoming)) {
      if (entry.candidates.length === 0) continue;
      const existing = all[sig];
      if (!existing) {
        all[sig] = {
          signature: sig,
          kind: entry.kind,
          ...(entry.linkedSignature && { linkedSignature: entry.linkedSignature }),
          label: entry.label,
          candidates: entry.candidates.map((c) => ({ ...c })),
          pinnedId: entry.pinnedId && entry.candidates.some((c) => c.id === entry.pinnedId)
            ? entry.pinnedId
            : null,
        };
        continue;
      }
      if (!existing.label && entry.label) existing.label = entry.label;
      if (!existing.linkedSignature && entry.linkedSignature) existing.linkedSignature = entry.linkedSignature;
      const usedIds = new Set(existing.candidates.map((c) => c.id));
      for (const c of entry.candidates) {
        const match = existing.candidates.find((e) => candidateMatches(e, c.value, c.displayValue));
        if (match) {
          match.hitCount = Math.max(match.hitCount, c.hitCount);
          match.updatedAt = Math.max(match.updatedAt, c.updatedAt);
          continue;
        }
        const id = usedIds.has(c.id) ? candidateId() : c.id;
        usedIds.add(id);
        existing.candidates.push({ ...c, id });
      }
      if (
        existing.pinnedId === null &&
        entry.pinnedId &&
        existing.candidates.some((c) => c.id === entry.pinnedId)
      ) {
        existing.pinnedId = entry.pinnedId;
      }
    }
    await writeKey(KEY_FORM_ENTRIES, all);
  });
}

export async function getFormEntry(signature: string): Promise<FormEntry | null> {
  const all = await listFormEntries();
  return all[signature] ?? null;
}

export async function deleteFormEntry(signature: string): Promise<void> {
  const removed = await serializeKey(KEY_FORM_ENTRIES, async () => {
    const all = await readFormEntries();
    if (!(signature in all)) return false;
    delete all[signature];
    await writeKey(KEY_FORM_ENTRIES, all);
    return true;
  });
  if (removed) await clearDomainPrefsForSignature(signature);
}

export async function clearAllFormEntries(): Promise<void> {
  await serializeKey(KEY_FORM_ENTRIES, () => writeKey(KEY_FORM_ENTRIES, {}));
  await clearAllFieldDomainPrefs();
}

export function setFormPin(signature: string, candidateId: string | null): Promise<void> {
  return serializeKey(KEY_FORM_ENTRIES, async () => {
    const all = await readFormEntries();
    const entry = all[signature];
    if (!entry) return;
    if (candidateId !== null && !entry.candidates.some((c) => c.id === candidateId)) return;
    entry.pinnedId = candidateId;
    await writeKey(KEY_FORM_ENTRIES, all);
  });
}

export async function deleteCandidate(signature: string, candidateId: string): Promise<void> {
  const mode = await serializeKey(KEY_FORM_ENTRIES, async () => {
    const all = await readFormEntries();
    const entry = all[signature];
    if (!entry) return 'none' as const;
    entry.candidates = entry.candidates.filter((c) => c.id !== candidateId);
    if (entry.candidates.length === 0) {
      delete all[signature];
      await writeKey(KEY_FORM_ENTRIES, all);
      return 'entry' as const;
    }
    if (entry.pinnedId === candidateId) entry.pinnedId = null;
    await writeKey(KEY_FORM_ENTRIES, all);
    return 'candidate' as const;
  });
  if (mode === 'entry') await clearDomainPrefsForSignature(signature);
  else if (mode === 'candidate') await clearPrefsPointingToCandidate(signature, candidateId);
}

export function addCandidate(
  signature: string,
  value: string,
  displayValue: string | undefined,
): Promise<string | null> {
  return serializeKey(KEY_FORM_ENTRIES, async () => {
    const all = await readFormEntries();
    const entry = all[signature];
    if (!entry || entry.candidates.some((c) => candidateMatches(c, value, displayValue))) return null;
    const c = makeCandidate(value, { displayValue, lastUrl: '(manual)', hitCount: 0 });
    entry.candidates.push(c);
    await writeKey(KEY_FORM_ENTRIES, all);
    return c.id;
  });
}

export function updateCandidate(
  signature: string,
  candidateId: string,
  value: string,
  displayValue: string | undefined,
): Promise<void> {
  return serializeKey(KEY_FORM_ENTRIES, async () => {
    const all = await readFormEntries();
    const entry = all[signature];
    const c = entry?.candidates.find((x) => x.id === candidateId);
    if (!entry || !c) return;
    if (entry.candidates.some((o) => o.id !== candidateId && candidateMatches(o, value, displayValue))) return;
    c.value = value;
    c.displayValue = displayValue;
    c.updatedAt = Date.now();
    await writeKey(KEY_FORM_ENTRIES, all);
  });
}

export function bumpFormHitsBatch(
  hits: Array<{ signature: string; candidateId: string }>,
  sourceUrl: string,
): Promise<void> {
  if (hits.length === 0) return Promise.resolve();
  return serializeKey(KEY_FORM_ENTRIES, async () => {
    const all = await readFormEntries();
    const now = Date.now();
    let changed = false;
    for (const { signature, candidateId } of hits) {
      const c = all[signature]?.candidates.find((x) => x.id === candidateId);
      if (!c) continue;
      c.hitCount++;
      c.updatedAt = now;
      c.lastUrl = sourceUrl;
      changed = true;
    }
    if (changed) await writeKey(KEY_FORM_ENTRIES, all);
  });
}

export function bumpCandidateHit(signature: string, candidateId: string, sourceUrl: string): Promise<void> {
  return bumpFormHitsBatch([{ signature, candidateId }], sourceUrl);
}

// ─── Profile candidates (Phase B) ─────────────────────────────────────────────

const pathKeys = (path: ProfileCandidatePath) =>
  path === 'basic.phone'
    ? ({ arr: 'phone', pin: 'phonePinnedId' } as const)
    : ({ arr: 'email', pin: 'emailPinnedId' } as const);

async function mutateProfile<T>(
  resumeId: string,
  fn: (resume: Resume) => { changed: boolean; result: T },
): Promise<T | undefined> {
  return serializeKey('formpilot:resumes', async () => {
    const resume = await getResume(resumeId);
    if (!resume) return undefined;
    const { changed, result } = fn(resume);
    if (changed) await updateResume(resumeId, { basic: resume.basic });
    return result;
  });
}

export async function upsertProfileCandidate(
  resumeId: string,
  path: ProfileCandidatePath,
  value: string,
  sourceUrl: string,
): Promise<{ candidateId: string; bumped: boolean }> {
  const out = await mutateProfile(resumeId, (resume) => {
    const list = resume.basic[pathKeys(path).arr];
    const match = list.find((c) => candidateMatches(c, value, undefined));
    if (match) {
      match.hitCount++;
      match.updatedAt = Date.now();
      match.lastUrl = sourceUrl;
      return { changed: true, result: { candidateId: match.id, bumped: true } };
    }
    const fresh = makeCandidate(value, { label: '', lastUrl: sourceUrl, hitCount: 1 });
    list.push(fresh);
    return { changed: true, result: { candidateId: fresh.id, bumped: false } };
  });
  if (!out) throw new Error(`Resume not found: ${resumeId}`);
  return out;
}

export async function addProfileCandidate(
  resumeId: string,
  path: ProfileCandidatePath,
  value: string,
  label: string,
): Promise<string | null> {
  const out = await mutateProfile<string | null>(resumeId, (resume) => {
    const list = resume.basic[pathKeys(path).arr];
    if (list.some((c) => candidateMatches(c, value, undefined))) return { changed: false, result: null };
    const fresh = makeCandidate(value, { label, lastUrl: '(manual)', hitCount: 0 });
    list.push(fresh);
    return { changed: true, result: fresh.id };
  });
  return out ?? null;
}

export async function updateProfileCandidate(
  resumeId: string,
  path: ProfileCandidatePath,
  candidateId: string,
  value: string,
  label: string,
): Promise<void> {
  await mutateProfile(resumeId, (resume) => {
    const list = resume.basic[pathKeys(path).arr];
    const c = list.find((x) => x.id === candidateId);
    if (!c || list.some((x) => x.id !== candidateId && candidateMatches(x, value, undefined))) {
      return { changed: false, result: undefined };
    }
    c.value = value;
    c.label = label;
    c.updatedAt = Date.now();
    return { changed: true, result: undefined };
  });
}

export async function deleteProfileCandidate(
  resumeId: string,
  path: ProfileCandidatePath,
  candidateId: string,
): Promise<void> {
  const deleted = await mutateProfile(resumeId, (resume) => {
    const { arr, pin } = pathKeys(path);
    const before = resume.basic[arr].length;
    resume.basic[arr] = resume.basic[arr].filter((c) => c.id !== candidateId);
    if (resume.basic[arr].length === before) return { changed: false, result: false };
    if (resume.basic[pin] === candidateId) resume.basic[pin] = null;
    return { changed: true, result: true };
  });
  if (deleted) await clearPrefsPointingToProfileCandidate(resumeId, path, candidateId);
}

export async function setProfilePin(
  resumeId: string,
  path: ProfileCandidatePath,
  candidateId: string | null,
): Promise<void> {
  await mutateProfile(resumeId, (resume) => {
    const { arr, pin } = pathKeys(path);
    if (candidateId !== null && !resume.basic[arr].some((c) => c.id === candidateId)) {
      return { changed: false, result: undefined };
    }
    resume.basic[pin] = candidateId;
    return { changed: true, result: undefined };
  });
}

export async function bumpProfileHitsBatch(
  resumeId: string,
  hits: Array<{ resumePath: ProfileCandidatePath; candidateId: string }>,
  sourceUrl: string,
): Promise<void> {
  if (hits.length === 0) return;
  await mutateProfile(resumeId, (resume) => {
    const now = Date.now();
    let changed = false;
    for (const { resumePath, candidateId } of hits) {
      const c = resume.basic[pathKeys(resumePath).arr].find((x) => x.id === candidateId);
      if (!c) continue;
      c.hitCount++;
      c.updatedAt = now;
      c.lastUrl = sourceUrl;
      changed = true;
    }
    return { changed, result: undefined };
  });
}

export function bumpProfileCandidateHit(
  resumeId: string,
  path: ProfileCandidatePath,
  candidateId: string,
  sourceUrl: string,
): Promise<void> {
  return bumpProfileHitsBatch(resumeId, [{ resumePath: path, candidateId }], sourceUrl);
}

// ─── Atomic write-back & single-shot fill context ─────────────────────────────

export async function writeBackToResume(
  resumeId: string,
  pairs: WriteBackPair[],
  sourceUrl = '',
): Promise<{ ok: true; data: { updated: number; name: string } } | { ok: false; error: string }> {
  if (!resumeId) return { ok: false, error: 'missing resume id' };
  return serializeKey('formpilot:resumes', async () => {
    const resume = await getResume(resumeId);
    if (!resume) return { ok: false, error: 'resume not found' };

    const profilePaths = new Set<string>(['basic.phone', 'basic.email']);
    const legacyPairs = pairs.filter((p) => !profilePaths.has(p.resumePath));
    const profilePairs = pairs.filter((p) => profilePaths.has(p.resumePath) && p.value);

    const next = legacyPairs.length > 0 ? applyWriteback(resume, legacyPairs) : {
      ...resume,
      basic: {
        ...resume.basic,
        phone: [...resume.basic.phone],
        email: [...resume.basic.email],
      },
    };
    const now = Date.now();
    for (const { resumePath, value } of profilePairs) {
      const list = next.basic[pathKeys(resumePath as ProfileCandidatePath).arr];
      const match = list.find((c) => candidateMatches(c, value, undefined));
      if (match) {
        match.hitCount++;
        match.updatedAt = now;
        match.lastUrl = sourceUrl;
      } else {
        list.push(makeCandidate(value, { label: '', lastUrl: sourceUrl, hitCount: 1, now }));
      }
    }
    if (legacyPairs.length > 0 || profilePairs.length > 0) {
      const { meta: _m, ...patch } = next;
      await updateResume(resumeId, patch);
    }
    return { ok: true, data: { updated: pairs.length, name: resume.meta.name } };
  });
}

export interface FillContext {
  resume: Resume | null;
  memory: PageMemoryEntry[];
  formEntries: FormEntriesMap;
  domainPrefs: FieldDomainPrefs;
  currentDomain: string;
  profileDomainPrefs: Record<string, Record<string, string>>;
}

export async function loadFillContext(memoryUrl: string, pageDomain: string): Promise<FillContext> {
  const resume = await resolveActiveResume();
  const id = resume?.meta.id ?? null;
  const [memory, formEntries, domainPrefs, profileDomainPrefs] = await Promise.all([
    memoryUrl ? getPageMemory(memoryUrl) : Promise.resolve([]),
    listFormEntries(),
    listFieldDomainPrefs(),
    id ? listForResume(id) : Promise.resolve({}),
  ]);
  return {
    resume,
    memory,
    formEntries,
    domainPrefs,
    currentDomain: pageDomain,
    profileDomainPrefs,
  };
}
