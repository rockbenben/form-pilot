import type { Settings } from './types';
import { isRecord } from './coerce';
import { isResumeBackup } from './resume-schema';
import { exportMappingData, mergeUnassignedMappings } from './mapping-store';
import {
  getActiveResumeId,
  importResume,
  importResumesBatch,
  INVALID_BACKUP_ERROR,
  listResumes,
  type MappingBackup,
  parseMappingBackup,
  type ProfileBackup,
  withFieldMappings,
} from './resume-store';
import { getSettings, normalizeSettings, updateSettings } from './settings-store';
import {
  type FieldDomainPrefs,
  type FormEntriesMap,
  type ProfileDomainPrefs,
  listAllProfileDomainPrefs,
  listFieldDomainPrefs,
  listFormEntries,
  mergeFieldDomainPrefs,
  mergeFormEntries,
  mergeProfileDomainPrefs,
  normalizeFieldDomainPrefs,
  normalizeFormEntriesMap,
  normalizeProfileDomainPrefs,
} from './candidate-store';

export const FULL_BACKUP_FORMAT = 'formpilot-backup' as const;

/** Top-level matches and history belong to the unassigned collection. */
export interface FullBackup extends MappingBackup {
  format: typeof FULL_BACKUP_FORMAT;
  version: 1;
  exportedAt: number;
  resumes: ProfileBackup[];
  activeResumeId: string | null;
  settings: Settings;
  formEntries: FormEntriesMap;
  fieldDomainPrefs: FieldDomainPrefs;
  profileDomainPrefs: ProfileDomainPrefs;
}

const OPTIONAL_RECORD_KEYS = [
  'settings',
  'formEntries',
  'fieldDomainPrefs',
  'profileDomainPrefs',
] as const;

function hasBackupShape(v: unknown): v is Record<string, unknown> & { resumes: unknown[] } {
  if (!isRecord(v)) return false;
  if (v.format !== FULL_BACKUP_FORMAT) return false;
  if (!Array.isArray(v.resumes)) return false;
  if (
    'activeResumeId' in v &&
    v.activeResumeId !== undefined &&
    v.activeResumeId !== null &&
    typeof v.activeResumeId !== 'string'
  ) {
    return false;
  }
  for (const key of OPTIONAL_RECORD_KEYS) {
    if (key in v && v[key] !== undefined && !isRecord(v[key])) {
      return false;
    }
  }
  return true;
}

export function isFullBackup(v: unknown): v is Record<string, unknown> {
  return hasBackupShape(v) && !!parseMappingBackup(v) &&
    v.resumes.every(item => isResumeBackup(item) && !!parseMappingBackup(item));
}

export async function exportFullBackup(): Promise<string> {
  const [
    resumes,
    unassigned,
    activeResumeId,
    settings,
    formEntries,
    fieldDomainPrefs,
    profileDomainPrefs,
  ] = await Promise.all([
    listResumes().then((all) => Promise.all(all.map(withFieldMappings))),
    exportMappingData(null),
    getActiveResumeId(),
    getSettings(),
    listFormEntries(),
    listFieldDomainPrefs(),
    listAllProfileDomainPrefs(),
  ]);

  const payload: FullBackup = {
    format: FULL_BACKUP_FORMAT,
    version: 1,
    exportedAt: Date.now(),
    resumes,
    ...unassigned,
    activeResumeId,
    settings,
    formEntries,
    fieldDomainPrefs,
    profileDomainPrefs,
  };
  return JSON.stringify(payload, null, 2);
}

export async function importBackupJson(json: string): Promise<{ kind: 'full' | 'single' }> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error(INVALID_BACKUP_ERROR);
  }

  if (isRecord(raw) && raw.format === FULL_BACKUP_FORMAT) {
    // Validate the envelope and unassigned history first. importResumesBatch
    // validates each profile before any writes, decoding large histories once.
    if (!hasBackupShape(raw)) throw new Error(INVALID_BACKUP_ERROR);
    const unassigned = parseMappingBackup(raw);
    if (!unassigned) throw new Error(INVALID_BACKUP_ERROR);
    const activeOldId = typeof raw.activeResumeId === 'string' ? raw.activeResumeId : null;
    const { mappings, history } = unassigned;
    const { idMap } = await importResumesBatch(raw.resumes, activeOldId);
    if (mappings.length || history.length) await mergeUnassignedMappings(mappings, history);

    if (raw.formEntries !== undefined) {
      await mergeFormEntries(normalizeFormEntriesMap(raw.formEntries));
    }
    if (raw.fieldDomainPrefs !== undefined) {
      await mergeFieldDomainPrefs(normalizeFieldDomainPrefs(raw.fieldDomainPrefs));
    }
    if (raw.profileDomainPrefs !== undefined) {
      const normalized = normalizeProfileDomainPrefs(raw.profileDomainPrefs);
      const remapped: ProfileDomainPrefs = {};
      for (const [oldResumeId, paths] of Object.entries(normalized)) {
        const newResumeId = idMap[oldResumeId];
        if (newResumeId) remapped[newResumeId] = paths;
      }
      await mergeProfileDomainPrefs(remapped);
    }
    if (raw.settings !== undefined) {
      const incoming = normalizeSettings(raw.settings);
      const current = await getSettings();
      await updateSettings({
        ...incoming,
        siteOverrides: {
          ...incoming.siteOverrides,
          ...current.siteOverrides,
        },
      });
    }

    return { kind: 'full' };
  }

  await importResume(json);
  return { kind: 'single' };
}
