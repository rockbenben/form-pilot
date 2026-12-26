import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createResume, deleteResume, getResume, setActiveResumeId } from '@/lib/storage/resume-store';
import {
  bumpCandidateHit,
  bumpFormHitsBatch,
  listFormEntries,
  saveFormEntries,
  upsertProfileCandidate,
  writeBackToResume,
} from '@/lib/storage/candidate-store';

describe('writeBackToResume ordering & atomicity', () => {
  beforeEach(async () => {
    await chrome.storage.local.clear();
  });

  it('syncs contact details from an HTTP page without randomUUID', async () => {
    const resume = await createResume('First');
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    try {
      const result = await writeBackToResume(resume.meta.id, [
        { resumePath: 'basic.name', value: 'Ana' },
        { resumePath: 'basic.phone', value: '13800138000' },
        { resumePath: 'basic.email', value: 'ana@example.com' },
      ], 'http://apply.test/');
      expect(result.ok).toBe(true);
      const saved = (await getResume(resume.meta.id))!.basic;
      expect(saved.name).toBe('Ana');
      expect(saved.phone[0].value).toBe('13800138000');
      expect(saved.email[0].value).toBe('ana@example.com');
      expect(saved.phone[0].id).toBeTruthy();
      expect(saved.email[0].id).not.toBe(saved.phone[0].id);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('preserves profile candidates and legacy fields in one atomic write', async () => {
    const { meta: { id } } = await createResume('t');
    const res = await writeBackToResume(
      id,
      [
        { resumePath: 'basic.name', value: '张三' },
        { resumePath: 'basic.phone', value: '138xxxxxxxx' },
      ],
      'https://a.com/',
    );
    expect(res).toEqual({ ok: true, data: { updated: 2, name: 't' } });

    const finalResume = await getResume(id);
    expect(finalResume!.basic.name).toBe('张三');
    expect(finalResume!.basic.phone).toHaveLength(1);
    expect(finalResume!.basic.phone[0].value).toBe('138xxxxxxxx');
  });

  it('handles profile-only writebacks correctly', async () => {
    const { meta: { id } } = await createResume('t');
    await upsertProfileCandidate(id, 'basic.phone', '138xxxxxxxx', 'https://a.com/');
    await upsertProfileCandidate(id, 'basic.email', 'zhang@x.com', 'https://a.com/');

    const r = await getResume(id);
    expect(r!.basic.phone).toHaveLength(1);
    expect(r!.basic.email).toHaveLength(1);
  });

  it('handles legacy-only writebacks correctly', async () => {
    const { meta: { id } } = await createResume('t');
    await writeBackToResume(id, [
      { resumePath: 'basic.name', value: '张三' },
      { resumePath: 'basic.gender', value: '男' },
    ]);

    const r = await getResume(id);
    expect(r!.basic.name).toBe('张三');
    expect(r!.basic.gender).toBe('男');
    expect(r!.basic.phone).toEqual([]);
    expect(r!.basic.email).toEqual([]);
  });

  it('updates the captured profile even after the active profile changes', async () => {
    const first = await createResume('First');
    const second = await createResume('Second');
    await setActiveResumeId(second.meta.id);

    expect(
      await writeBackToResume(first.meta.id, [{ resumePath: 'basic.name', value: 'Captured name' }]),
    ).toEqual({ ok: true, data: { updated: 1, name: 'First' } });
    expect((await getResume(first.meta.id))?.basic.name).toBe('Captured name');
    expect((await getResume(second.meta.id))?.basic.name).toBe('');
  });

  it('leaves the active profile untouched when the target is missing or deleted', async () => {
    const first = await createResume('First');
    const second = await createResume('Second');
    await setActiveResumeId(second.meta.id);
    await deleteResume(first.meta.id);

    expect(await writeBackToResume(first.meta.id, [{ resumePath: 'basic.name', value: 'x' }]))
      .toEqual({ ok: false, error: 'resume not found' });
    expect(await writeBackToResume('', [{ resumePath: 'basic.name', value: 'x' }]))
      .toEqual({ ok: false, error: 'missing resume id' });
    expect((await getResume(second.meta.id))?.basic.name).toBe('');
  });

  it('preserves all 20 concurrent hit bumps without lost updates', async () => {
    const fields = Array.from({ length: 20 }, (_, i) => ({
      selector: `#f${i}`,
      index: 0,
      kind: 'text' as const,
      value: `val-${i}`,
      signature: `sig-${i}`,
      label: `Field ${i}`,
    }));
    await saveFormEntries(fields, 'https://a.com');
    const before = await listFormEntries();

    // Even 20 concurrent individual bumpCandidateHit calls serialize cleanly
    await Promise.all(
      fields.map((f) =>
        bumpCandidateHit(f.signature, before[f.signature].candidates[0].id, 'https://b.com'),
      ),
    );
    const afterSingle = await listFormEntries();
    for (const f of fields) {
      expect(afterSingle[f.signature].candidates[0].hitCount).toBe(2);
    }

    // Batch bump updates all 20 in one write
    await bumpFormHitsBatch(
      fields.map((f) => ({ signature: f.signature, candidateId: before[f.signature].candidates[0].id })),
      'https://c.com',
    );
    const afterBatch = await listFormEntries();
    for (const f of fields) {
      expect(afterBatch[f.signature].candidates[0].hitCount).toBe(3);
    }
  });
});
