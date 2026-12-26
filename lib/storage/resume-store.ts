import type { FieldCandidate } from '@/lib/capture/candidate';
import { type Resume, type ResumePatch, createEmptyResume } from './types';
import { mergeResumePatch } from './merge-resume-patch';
import { isResumeBackup } from './resume-schema';
import { clearMappings, exportMappingData, importedMappingWrites, parseMappingHistory, parseMappings } from './mapping-store';
import { clearProfileDomainPrefsForResume } from './candidate-store';
import {
  asFiniteNumber,
  asRecord,
  asString,
  asStringArray,
  isRecord,
  normalizeCandidate,
} from './coerce';

export const KEY_RESUMES = 'formpilot:resumes';
export const KEY_ACTIVE_RESUME_ID = 'formpilot:activeResumeId';

export const INVALID_BACKUP_ERROR = 'formpilot:invalid-backup';

export class ResumeNotFoundError extends Error {
  constructor(id: string) {
    super(`Resume not found: ${id}`);
  }
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeSocialLinks(v: unknown): Record<string, string> {
  const rec = asRecord(v);
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(rec)) {
    if (typeof val === 'string') out[k] = val;
  }
  return out;
}

function normalizeCandidates(v: unknown, legacyPrefix: string, fallbackTime: number): FieldCandidate[] {
  if (typeof v === 'string') {
    return v
      ? [{
          id: legacyPrefix,
          value: v,
          label: '',
          hitCount: 0,
          createdAt: fallbackTime,
          updatedAt: fallbackTime,
          lastUrl: '',
        }]
      : [];
  }
  if (!Array.isArray(v)) return [];
  const out: FieldCandidate[] = [];
  for (let i = 0; i < v.length; i++) {
    const cand = normalizeCandidate(v[i], `${legacyPrefix}-${i}`, fallbackTime);
    if (cand) out.push(cand);
  }
  return out;
}

function mapObjects<T>(arr: unknown, fn: (o: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(arr)) return [];
  const out: T[] = [];
  for (const item of arr) {
    if (isRecord(item)) {
      out.push(fn(item));
    }
  }
  return out;
}

async function readAll(): Promise<Resume[]> {
  const result = await chrome.storage.local.get(KEY_RESUMES);
  const raw = result[KEY_RESUMES];
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRecord)
    .map(normalize)
    .filter((r) => r.meta.id.length > 0);
}

/**
 * Upgrade stored records from older schemas and fill missing fields on read.
 *
 * Resumes written by earlier builds can lack fields added later (for example
 * `basic.workStartDate`, `basic.currentSalary`, `basic.jobStatus`,
 * `basic.summary`), store `basic.phone` / `basic.email` as plain strings, carry
 * the dropped `skills.frameworks` bucket, or hold partial array entries written
 * by form write-back. Normalizing here keeps every reader safe without turning
 * reads into storage writes.
 */
function normalize(raw: unknown): Resume {
  const r = asRecord(raw);
  const rawMeta = asRecord(r.meta);
  const id = asString(rawMeta.id);
  const createdAt = asFiniteNumber(rawMeta.createdAt, 0);
  const updatedAt = asFiniteNumber(rawMeta.updatedAt, createdAt);

  const rawBasic = asRecord(r.basic);
  const rawSkills = asRecord(r.skills);
  const tools = asStringArray(rawSkills.tools);
  const legacyFrameworks = asStringArray(rawSkills.frameworks);
  const mergedTools = legacyFrameworks.length > 0
    ? [...tools, ...legacyFrameworks.filter((v) => !tools.includes(v))]
    : tools;

  const rawJobPref = asRecord(r.jobPreference);

  return {
    meta: {
      id,
      name: asString(rawMeta.name),
      createdAt,
      updatedAt,
    },
    basic: {
      name: asString(rawBasic.name),
      nameEn: asString(rawBasic.nameEn),
      phone: normalizeCandidates(rawBasic.phone, `legacy:${id}:phone`, createdAt),
      phonePinnedId: typeof rawBasic.phonePinnedId === 'string' ? rawBasic.phonePinnedId : null,
      email: normalizeCandidates(rawBasic.email, `legacy:${id}:email`, createdAt),
      emailPinnedId: typeof rawBasic.emailPinnedId === 'string' ? rawBasic.emailPinnedId : null,
      gender: asString(rawBasic.gender),
      birthday: asString(rawBasic.birthday),
      age: asFiniteNumber(rawBasic.age, 0),
      nationality: asString(rawBasic.nationality),
      ethnicity: asString(rawBasic.ethnicity),
      politicalStatus: asString(rawBasic.politicalStatus),
      location: asString(rawBasic.location),
      workStartDate: asString(rawBasic.workStartDate),
      currentSalary: asString(rawBasic.currentSalary),
      jobStatus: asString(rawBasic.jobStatus),
      summary: asString(rawBasic.summary),
      avatar: asString(rawBasic.avatar),
      socialLinks: normalizeSocialLinks(rawBasic.socialLinks),
    },
    education: mapObjects(r.education, (e) => ({
      school: asString(e.school),
      schoolEn: asString(e.schoolEn),
      degree: asString(e.degree),
      major: asString(e.major),
      majorEn: asString(e.majorEn),
      gpa: asString(e.gpa),
      gpaScale: asString(e.gpaScale),
      startDate: asString(e.startDate),
      endDate: asString(e.endDate),
      honors: asStringArray(e.honors),
    })),
    work: mapObjects(r.work, (w) => ({
      company: asString(w.company),
      companyEn: asString(w.companyEn),
      title: asString(w.title),
      titleEn: asString(w.titleEn),
      department: asString(w.department),
      startDate: asString(w.startDate),
      endDate: asString(w.endDate),
      description: asString(w.description),
      location: asString(w.location),
    })),
    projects: mapObjects(r.projects, (p) => ({
      name: asString(p.name),
      role: asString(p.role),
      startDate: asString(p.startDate),
      endDate: asString(p.endDate),
      description: asString(p.description),
      techStack: asStringArray(p.techStack),
      link: asString(p.link),
    })),
    skills: {
      languages: asStringArray(rawSkills.languages),
      tools: mergedTools,
      certificates: asStringArray(rawSkills.certificates),
    },
    jobPreference: {
      positions: asStringArray(rawJobPref.positions),
      industries: asStringArray(rawJobPref.industries),
      salaryRange: asString(rawJobPref.salaryRange),
      jobType: asString(rawJobPref.jobType),
      availableDate: asString(rawJobPref.availableDate),
    },
    custom: mapObjects(r.custom, (c) => ({
      key: asString(c.key),
      value: asString(c.value),
    })),
  };
}

async function writeAll(resumes: Resume[]): Promise<void> {
  await chrome.storage.local.set({ [KEY_RESUMES]: resumes });
}

// ─── CRUD ─────────────────────────────────────────────────────────────────────

/** Create a new resume with an auto-generated id. */
export async function createResume(name: string): Promise<Resume> {
  const id = generateId();
  const resume = createEmptyResume(id, name);
  const all = await readAll();
  all.push(resume);
  await writeAll(all);
  return resume;
}

/** Return all stored resumes. */
export async function listResumes(): Promise<Resume[]> {
  return readAll();
}

/** Return a resume by id, or null if not found. */
export async function getResume(id: string): Promise<Resume | null> {
  const all = await readAll();
  return all.find((r) => r.meta.id === id) ?? null;
}

/**
 * Merge partial fields into an existing resume and bump updatedAt. Uses the
 * shared {@link mergeResumePatch} rule so `basic` deep-merges (candidate arrays
 * written out-of-band survive a field-edit delta and vice versa).
 */
export async function updateResume(id: string, patch: ResumePatch): Promise<Resume> {
  const all = await readAll();
  const idx = all.findIndex((r) => r.meta.id === id);
  if (idx === -1) throw new ResumeNotFoundError(id);

  const existing = all[idx];
  const updated: Resume = {
    ...mergeResumePatch(existing, patch),
    meta: { ...existing.meta, updatedAt: Date.now() },
  };
  all[idx] = updated;
  await writeAll(all);
  return updated;
}

/**
 * Delete a resume and everything keyed to it.
 *
 * The whole cascade lives here. It used to be split: this function cleared the
 * per-resume domain prefs while the Dashboard separately repointed
 * `activeResumeId`, so calling it from anywhere else left a dangling pointer,
 * and two layers each owned half of one invariant. Storage owns it now, and
 * callers only have to re-read.
 */
export async function deleteResume(id: string): Promise<void> {
  const all = await readAll();
  const remaining = all.filter((r) => r.meta.id !== id);
  await writeAll(remaining);
  await clearProfileDomainPrefsForResume(id);
  await clearMappings(id);

  if ((await getActiveResumeId()) !== id) return;

  // The deleted resume was the active one, so something else has to take over.
  //
  // Storage keeps creation order, so the first survivor is the OLDEST profile —
  // for most people the blank one they made before importing anything. Deleting
  // a profile would silently switch them to it and every fill would come back
  // almost entirely 「missing from your profile」, with nothing on screen saying
  // the active profile had changed. The most recently updated survivor is the
  // one they were actually working in.
  const successor = successorAfterDelete(all, id);
  if (!successor) {
    await chrome.storage.local.remove(KEY_ACTIVE_RESUME_ID);
    return;
  }
  await setActiveResumeId(successor.meta.id);
}

/**
 * Which profile takes over if `id` is deleted, or null if it was the last one.
 *
 * Exported so the confirmation dialog can name the successor before the user
 * commits, using the same rule the delete itself applies. Re-deriving it in the
 * UI is how the two halves of this invariant drifted apart the first time.
 */
export function successorAfterDelete(resumes: Resume[], id: string): Resume | null {
  const remaining = resumes.filter((r) => r.meta.id !== id);
  return remaining.length > 0 ? pickMostRecent(remaining) : null;
}

/**
 * Rename a resume. Trims whitespace; empty names throw instead of silently
 * clearing the label. Bumps updatedAt.
 */
export async function renameResume(id: string, newName: string): Promise<Resume> {
  const trimmed = newName.trim();
  if (!trimmed) throw new Error('Resume name cannot be empty');
  const all = await readAll();
  const idx = all.findIndex((r) => r.meta.id === id);
  if (idx === -1) throw new Error(`Resume not found: ${id}`);
  const existing = all[idx];
  const updated: Resume = {
    ...existing,
    meta: { ...existing.meta, name: trimmed, updatedAt: Date.now() },
  };
  all[idx] = updated;
  await writeAll(all);
  return updated;
}

// ─── Active resume ────────────────────────────────────────────────────────────

export async function getActiveResumeId(): Promise<string | null> {
  const result = await chrome.storage.local.get(KEY_ACTIVE_RESUME_ID);
  const raw = result[KEY_ACTIVE_RESUME_ID];
  return typeof raw === 'string' && raw.length > 0 ? raw : null;
}

export async function setActiveResumeId(id: string): Promise<void> {
  await chrome.storage.local.set({ [KEY_ACTIVE_RESUME_ID]: id });
}

/**
 * Resolve the resume that reads should use, repairing a missing or stale
 * selection on the way.
 *
 * `activeResumeId` is updated on explicit switches, creation, import, and
 * deletion. It can be absent while resumes exist.
 *
 * The popup used to paper over that with a display-only fallback to the first
 * resume, while the fill path had no fallback at all and silently ran against
 * an empty profile. The result was the worst possible pairing: a popup showing
 * a healthy completion bar next to fills that produced almost nothing.
 *
 * Every caller now goes through here, and the repaired id is persisted, so the
 * display and the fill can no longer disagree about which resume is active.
 *
 * Returns null only when the user genuinely has no resumes yet.
 */
export async function resolveActiveResume(): Promise<Resume | null> {
  const all = await readAll();
  if (all.length === 0) return null;

  const id = await getActiveResumeId();
  const selected = id ? all.find((r) => r.meta.id === id) : undefined;
  if (selected) return selected;

  // Absent or dangling selection — adopt the most recently updated profile and
  // write it back, so the next read is a plain hit rather than another repair.
  // Storage keeps creation order, so taking the first would hand the user their
  // oldest profile, which is usually the blank one from before they imported.
  const best = pickMostRecent(all);
  await setActiveResumeId(best.meta.id);
  return best;
}

/**
 * The profile a user would expect to land on when the choice is made for them.
 *
 * Creation order says nothing about which profile someone actually works in;
 * `updatedAt` does.
 */
function pickMostRecent(resumes: Resume[]): Resume {
  return resumes.reduce((best, r) => (r.meta.updatedAt > best.meta.updatedAt ? r : best));
}

// ─── Import / Export ─────────────────────────────────────────────────────────

// Nest rules only in the portable representation. On disk they remain keyed
// separately, so a later profile edit cannot overwrite a remembered correction.
export type MappingBackup = Awaited<ReturnType<typeof exportMappingData>>;
export type ProfileBackup = Resume & MappingBackup;

export async function withFieldMappings(resume: Resume): Promise<ProfileBackup> {
  return { ...resume, ...await exportMappingData(resume.meta.id) };
}

export function parseMappingBackup(raw: Record<string, unknown>) {
  const mappings = parseMappings(raw.fieldMappings);
  if (!mappings) return null;
  const history = parseMappingHistory(raw.mappingHistory, mappings);
  return history ? { mappings, history } : null;
}

/** Serialize a resume to a JSON string for export. */
export async function exportResume(id: string): Promise<string> {
  const resume = await getResume(id);
  if (!resume) throw new Error(`Resume not found: ${id}`);
  return JSON.stringify(await withFieldMappings(resume), null, 2);
}

function buildImportedResume(
  raw: Record<string, unknown>,
  existingIds: Set<string>,
): { oldId: string | null; resume: Resume } {
  const rawMeta = isRecord(raw.meta) ? raw.meta : {};
  const oldId = typeof rawMeta.id === 'string' && rawMeta.id.length > 0 ? rawMeta.id : null;
  const name = typeof rawMeta.name === 'string' ? rawMeta.name : 'Imported';

  let id = generateId();
  while (existingIds.has(id)) id = generateId();
  existingIds.add(id);

  // Legacy single-value schema compatibility: wrap string phone/email into
  // single-candidate arrays so old JSONs remain importable without mutating input.
  const rawBasic = isRecord(raw.basic) ? { ...raw.basic } : {};
  const now = Date.now();
  if (typeof rawBasic.phone === 'string') {
    const v = rawBasic.phone;
    rawBasic.phone = v
      ? [{ id: crypto.randomUUID(), value: v, label: '', hitCount: 0, createdAt: now, updatedAt: now, lastUrl: '(imported)' }]
      : [];
    rawBasic.phonePinnedId = null;
  }
  if (typeof rawBasic.email === 'string') {
    const v = rawBasic.email;
    rawBasic.email = v
      ? [{ id: crypto.randomUUID(), value: v, label: '', hitCount: 0, createdAt: now, updatedAt: now, lastUrl: '(imported)' }]
      : [];
    rawBasic.emailPinnedId = null;
  }

  const base = createEmptyResume(id, name);
  const resume = normalize({
    ...base,
    basic: { ...base.basic, ...rawBasic },
    education: Array.isArray(raw.education) ? raw.education : [],
    work: Array.isArray(raw.work) ? raw.work : [],
    projects: Array.isArray(raw.projects) ? raw.projects : [],
    skills: { ...base.skills, ...(isRecord(raw.skills) ? raw.skills : {}) },
    jobPreference: { ...base.jobPreference, ...(isRecord(raw.jobPreference) ? raw.jobPreference : {}) },
    custom: Array.isArray(raw.custom) ? raw.custom : [],
    meta: { ...base.meta, name },
  });
  return { oldId, resume };
}

/**
 * Import a batch of resumes from a full backup.
 * Validates every element before writing anything to storage.
 */
export async function importResumesBatch(
  rawList: unknown[],
  activeOldId: string | null,
): Promise<{ idMap: Record<string, string>; imported: Resume[] }> {
  if (!Array.isArray(rawList)) throw new Error(INVALID_BACKUP_ERROR);
  const profiles = rawList.map((item) => {
    if (!isResumeBackup(item)) throw new Error(INVALID_BACKUP_ERROR);
    const data = parseMappingBackup(item);
    if (!data) throw new Error(INVALID_BACKUP_ERROR);
    return { item, ...data };
  });
  const resumes = await readAll();
  const existingIds = new Set(resumes.map((r) => r.meta.id));
  const idMap: Record<string, string> = Object.create(null);
  const imported: Resume[] = [];
  const mappingWrites: Record<string, unknown> = {};

  for (const { item, mappings, history } of profiles) {
    const { oldId, resume } = buildImportedResume(item, existingIds);
    if (oldId) idMap[oldId] = resume.meta.id;
    if (mappings.length || history.length) {
      Object.assign(mappingWrites, importedMappingWrites(resume.meta.id, mappings, history));
    }
    imported.push(resume);
  }

  if (imported.length > 0) {
    await chrome.storage.local.set({
      [KEY_RESUMES]: [...resumes, ...imported],
      [KEY_ACTIVE_RESUME_ID]: (activeOldId && idMap[activeOldId]) || imported[0].meta.id,
      ...mappingWrites,
    });
  }

  return { idMap, imported };
}

/**
 * Import a resume from a JSON string.
 * A new id is assigned so it never collides with existing entries.
 * Missing top-level fields are filled in from a blank resume so that
 * partial exports don't crash the popup.
 *
 * Anything that isn't recognisably a FormPilot backup (invalid JSON, a random
 * object, a known section with the wrong type) is rejected before it can touch
 * storage or the active-profile pointer. The dialog maps the sentinel to a
 * translated instruction instead of showing the JSON parser's raw English.
 */
export async function importResume(json: string): Promise<Resume> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error(INVALID_BACKUP_ERROR);
  }
  const { imported } = await importResumesBatch([raw], null);
  return imported[0];
}
