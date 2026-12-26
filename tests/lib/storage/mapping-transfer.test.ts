import { expect, it } from 'vitest';
import { exportFullBackup, importBackupJson, isFullBackup } from '@/lib/storage/backup';
import {
  createResume, exportResume, getActiveResumeId, importResume, INVALID_BACKUP_ERROR, listResumes,
} from '@/lib/storage/resume-store';
import {
  applyHistoryChange, loadMappingHistory, loadMappings, replaceMapping, saveVersionMeta, updateMappings,
  type MatchingRule,
} from '@/lib/storage/mapping-store';

const rule: MatchingRule = {
  site: 'https://shop.test', field: 'label:1', peers: [], sourceId: 'basic.name', scope: 'site',
};
const meta = { note: '交付前 🚀', tags: ['Billing', '稳定'], favorite: true, pinned: true };

async function mark(id: string | null, note = meta.note) {
  await updateMappings(id, [rule], []);
  const version = (await loadMappingHistory(id)).at(-1)!;
  expect(await saveVersionMeta(id, version, { ...meta, note })).toBe(true);
}

it('round-trips a marked snapshot even after the last live match was deleted', async () => {
  const original = (await createResume('Main')).meta.id;
  await mark(original);
  await replaceMapping(original, rule, null);
  const json = await exportResume(original);
  const copy = await importResume(json);
  expect(copy.meta.id).not.toBe(original);
  expect(copy).not.toHaveProperty('mappingHistory');
  expect(await loadMappings(copy.meta.id)).toEqual([]);
  const history = await loadMappingHistory(copy.meta.id);
  const marked = history.find(v => v.pinned)!;
  expect(marked).toMatchObject({ ...meta, rules: [rule] });
  expect(await applyHistoryChange(copy.meta.id, history.at(-1)!, marked, 'restore')).toBe(true);
  expect(await loadMappings(copy.meta.id)).toEqual([rule]);
  expect(await loadMappings(original)).toEqual([]);
});

it('keeps same-name profiles and unassigned snapshots separate on full restore', async () => {
  const first = (await createResume('Main')).meta.id;
  const second = (await createResume('Main')).meta.id;
  await mark(first, 'One');
  await mark(second, 'Two');
  await mark(null, 'Unassigned');
  await replaceMapping(null, rule, null);
  const backup = await exportFullBackup();
  await chrome.storage.local.clear();
  await importBackupJson(backup);
  const profiles = await listResumes();
  expect(profiles).toHaveLength(2);
  const ids = profiles.map(profile => profile.meta.id);
  expect(ids).toContain(await getActiveResumeId());
  const notes = await Promise.all([...ids, null].map(async id =>
    (await loadMappingHistory(id)).filter(v => v.pinned).map(v => v.note)));
  expect(notes).toEqual([['One'], ['Two'], ['Unassigned']]);
  expect(await loadMappings(null)).toEqual([]);
});

it('keeps local unassigned matches active while importing a conflicting saved snapshot', async () => {
  await mark(null, 'Incoming');
  const json = await exportFullBackup();
  await chrome.storage.local.clear();
  const local = { ...rule, sourceId: 'basic.location' };
  await updateMappings(null, [local], []);
  await importBackupJson(json);
  expect(await loadMappings(null)).toEqual([local]);
  const history = await loadMappingHistory(null);
  expect(history.find(v => v.note === 'Incoming')).toMatchObject({ archived: true, pinned: true, rules: [rule] });
});

it('rejects malformed histories or detached heads before creating any profile', async () => {
  const id = (await createResume('Main')).meta.id;
  await mark(id);
  const backup = JSON.parse(await exportFullBackup());
  const single = backup.resumes[0];
  const detached = { ...single, fieldMappings: [{ ...rule, sourceId: 'basic.location' }] };
  const invalid = { ...single, mappingHistory: {} };
  const snapshot = () => Promise.all([listResumes(), getActiveResumeId(), loadMappingHistory(id), loadMappingHistory(null)]);
  const before = await snapshot();
  for (const item of [detached, invalid]) {
    const full = { ...backup, resumes: [single, item] };
    expect(isFullBackup(full)).toBe(false);
    for (const bad of [item, full, { ...backup, mappingHistory: item.mappingHistory }]) {
      await expect(importBackupJson(JSON.stringify(bad))).rejects.toThrow(INVALID_BACKUP_ERROR);
      expect(await snapshot()).toEqual(before);
    }
  }
});
