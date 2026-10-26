import { describe, it, expect } from 'vitest';
import { countFields } from '@/lib/storage/resume-utils';
import { createEmptyResume } from '@/lib/storage/types';

describe('resume-utils · countFields with FieldCandidate arrays', () => {
  it('does not throw when phone/email are candidate arrays', () => {
    const r = createEmptyResume('t', 't');
    const now = Date.now();
    r.basic.phone = [{ id: 'c1', value: '138', label: '', hitCount: 0, createdAt: now, updatedAt: now, lastUrl: '' }];
    // phone: 1 candidate, email: empty array
    expect(() => countFields(r)).not.toThrow();
    const { filled } = countFields(r);
    expect(filled).toBeGreaterThanOrEqual(1); // at least basic.phone counts
  });

  it('counts a filled phone array as 1 and an empty email array as 0', () => {
    const r = createEmptyResume('t2', 't2');
    const now = Date.now();
    r.basic.phone = [{ id: 'c2', value: '139', label: 'mobile', hitCount: 0, createdAt: now, updatedAt: now, lastUrl: '' }];
    // email remains []
    const { filled, total } = countFields(r);
    // phone slot filled, email slot unfilled
    expect(filled).toBeGreaterThanOrEqual(1);
    expect(total).toBeGreaterThan(filled); // email (empty) keeps total > filled
  });

  it('counts empty phone/email arrays as unfilled', () => {
    const r = createEmptyResume('t3', 't3');
    // Both arrays empty by default
    expect(() => countFields(r)).not.toThrow();
    const { filled } = countFields(r);
    // name, phone, email, gender, birthday, nationality, location all empty → those slots = 0
    expect(filled).toBe(0);
  });

  it('counts both phone and email when both have candidates', () => {
    const r = createEmptyResume('t4', 't4');
    const now = Date.now();
    r.basic.phone = [{ id: 'p1', value: '138', label: '', hitCount: 0, createdAt: now, updatedAt: now, lastUrl: '' }];
    r.basic.email = [{ id: 'e1', value: 'a@b.com', label: '', hitCount: 0, createdAt: now, updatedAt: now, lastUrl: '' }];
    const { filled } = countFields(r);
    // At minimum phone + email = 2 filled slots
    expect(filled).toBeGreaterThanOrEqual(2);
  });
});

describe('resume-utils · countFields with custom fields', () => {
  it('keeps the familiar 21-slot denominator when there are no custom entries', () => {
    expect(countFields(createEmptyResume('c0', 'c0')).total).toBe(21);
  });

  it('counts a filled custom group and changes the denominator to 22', () => {
    const r = createEmptyResume('c1', 'c1');
    r.custom = [{ key: '是否有亲属在本公司任职', value: '否' }];
    const { filled, total } = countFields(r);
    expect(total).toBe(22);
    expect(filled).toBe(1);
  });

  it('does not count a blank or half-filled custom entry as filled', () => {
    const r = createEmptyResume('c2', 'c2');
    r.custom = [{ key: '', value: '否' }, { key: '紧急联系人', value: '  ' }];
    const { filled, total } = countFields(r);
    expect(total).toBe(22);
    expect(filled).toBe(0);
  });
});
