import { describe, expect, it } from 'vitest';
import {
  exportFullBackup,
  FULL_BACKUP_FORMAT,
  importBackupJson,
  isFullBackup,
} from '@/lib/storage/backup';
import {
  createResume,
  exportResume,
  getActiveResumeId,
  INVALID_BACKUP_ERROR,
  listResumes,
  setActiveResumeId,
  updateResume,
} from '@/lib/storage/resume-store';
import { getSettings, setSiteOverride, updateSettings } from '@/lib/storage/settings-store';
import {
  addProfileCandidate,
  listAllProfileDomainPrefs,
  listFieldDomainPrefs,
  listFormEntries,
  saveFormEntries,
  setDomainPref,
  setFormPin,
  setProfileDomainPref,
} from '@/lib/storage/candidate-store';

describe('full backup export and auto-detect import', () => {
  it('round-trips resumes, active selection, settings, form entries, and domain prefs', async () => {
    const r1 = await createResume('Primary');
    const r2 = await createResume('Secondary');
    await updateResume(r1.meta.id, { basic: { name: 'Alice' } });
    await updateResume(r2.meta.id, { basic: { name: 'Bob' } });
    const phoneId = (await addProfileCandidate(r2.meta.id, 'basic.phone', '13900001111', 'Work'))!;
    await setProfileDomainPref(r2.meta.id, 'basic.phone', 'jobs.example.com', phoneId);
    await setActiveResumeId(r2.meta.id);

    await updateSettings({ triggerMode: 'manual', skipSensitive: false, autoDraft: false });
    await setSiteOverride('blocked.example.com', 'never');
    await setSiteOverride('always.example.com', 'always');

    await saveFormEntries(
      [{ signature: 'q:work_auth', kind: 'text', label: 'Work Auth', value: 'Yes', selector: '#work_auth', index: 0 }],
      'https://jobs.example.com/apply',
    );
    const entriesBefore = await listFormEntries();
    const candId = entriesBefore['q:work_auth'].candidates[0].id;
    await setFormPin('q:work_auth', candId);
    await setDomainPref('q:work_auth', 'jobs.example.com', candId);

    const exported = await exportFullBackup();
    const parsed = JSON.parse(exported);
    expect(parsed.format).toBe(FULL_BACKUP_FORMAT);
    expect(isFullBackup(parsed)).toBe(true);

    // Clear storage completely before restoring
    await chrome.storage.local.clear();
    expect(await listResumes()).toHaveLength(0);

    const result = await importBackupJson(exported);
    expect(result).toEqual({ kind: 'full' });

    const restoredResumes = await listResumes();
    expect(restoredResumes.map((r) => r.basic.name)).toEqual(['Alice', 'Bob']);

    const activeId = await getActiveResumeId();
    const restoredBob = restoredResumes.find((r) => r.basic.name === 'Bob')!;
    expect(activeId).toBe(restoredBob.meta.id);

    const settings = await getSettings();
    expect(settings.triggerMode).toBe('manual');
    expect(settings.skipSensitive).toBe(false);
    expect(settings.autoDraft).toBe(false);
    expect(settings.siteOverrides).toEqual({
      'blocked.example.com': 'never',
      'always.example.com': 'always',
    });

    const restoredEntries = await listFormEntries();
    expect(restoredEntries['q:work_auth'].candidates[0].value).toBe('Yes');
    expect(restoredEntries['q:work_auth'].pinnedId).toBe(candId);

    const restoredFieldPrefs = await listFieldDomainPrefs();
    expect(restoredFieldPrefs['q:work_auth']['jobs.example.com']).toBe(candId);

    const restoredProfilePrefs = await listAllProfileDomainPrefs();
    expect(restoredProfilePrefs[restoredBob.meta.id]?.['basic.phone']?.['jobs.example.com']).toBe(phoneId);
  });

  it('merges into non-empty storage without destroying existing resumes, entries, or site overrides', async () => {
    // Build a backup to import
    const src = await createResume('Imported');
    await updateResume(src.meta.id, { basic: { name: 'Imported User' } });
    await setSiteOverride('imported.example.com', 'always');
    await saveFormEntries(
      [{ signature: 'q:shared', kind: 'text', label: 'Shared', value: 'Imported Answer', selector: '#shared', index: 0 }],
      'https://imported.example.com',
    );
    const backupJson = await exportFullBackup();

    // Reset to a different non-empty state
    await chrome.storage.local.clear();
    const existing = await createResume('Existing');
    await updateResume(existing.meta.id, { basic: { name: 'Existing User' } });
    await setActiveResumeId(existing.meta.id);
    await setSiteOverride('existing.example.com', 'never');
    await saveFormEntries(
      [{ signature: 'q:shared', kind: 'text', label: 'Shared', value: 'Existing Answer', selector: '#shared', index: 0 }],
      'https://existing.example.com',
    );
    const existingEntry = (await listFormEntries())['q:shared'];
    const existingPin = existingEntry.candidates[0].id;
    await setFormPin('q:shared', existingPin);

    const result = await importBackupJson(backupJson);
    expect(result).toEqual({ kind: 'full' });

    const resumes = await listResumes();
    expect(resumes.map((r) => r.basic.name)).toEqual(['Existing User', 'Imported User']);

    const entries = await listFormEntries();
    expect(entries['q:shared'].candidates.map((c) => c.value)).toEqual([
      'Existing Answer',
      'Imported Answer',
    ]);
    expect(entries['q:shared'].pinnedId).toBe(existingPin);

    const settings = await getSettings();
    expect(settings.siteOverrides).toEqual({
      'imported.example.com': 'always',
      'existing.example.com': 'never',
    });
  });

  it('rejects a malformed full backup with INVALID_BACKUP_ERROR without touching storage', async () => {
    const existing = await createResume('KeepMe');
    await updateResume(existing.meta.id, { basic: { name: 'Untouched' } });
    await setActiveResumeId(existing.meta.id);

    const malformed = JSON.stringify({
      format: FULL_BACKUP_FORMAT,
      version: 1,
      resumes: [{ basic: { name: 12345 } }],
      settings: { triggerMode: 'manual' },
    });

    await expect(importBackupJson(malformed)).rejects.toThrow(INVALID_BACKUP_ERROR);

    const resumes = await listResumes();
    expect(resumes).toHaveLength(1);
    expect(resumes[0].basic.name).toBe('Untouched');
    expect((await getSettings()).triggerMode).toBe('auto');
  });

  it('still imports a single-resume JSON backup via importBackupJson', async () => {
    const single = await createResume('Solo');
    await updateResume(single.meta.id, { basic: { name: 'Solo User' } });
    const singleJson = await exportResume(single.meta.id);

    await chrome.storage.local.clear();

    const result = await importBackupJson(singleJson);
    expect(result).toEqual({ kind: 'single' });

    const resumes = await listResumes();
    expect(resumes).toHaveLength(1);
    expect(resumes[0].basic.name).toBe('Solo User');
  });
});
