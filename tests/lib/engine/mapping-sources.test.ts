import { expect, it } from 'vitest';
import { mappingSources } from '@/lib/engine/mapping-sources';
import { makeT } from '@/lib/i18n/core';
import type { FillContext } from '@/lib/storage/candidate-store';
import { createEmptyResume } from '@/lib/storage/types';

const t = makeT('zh_CN');
const candidate = (id: string, value: string) => ({
  id, value, hitCount: 0, createdAt: 0, updatedAt: 0, lastUrl: '',
});

function setup() {
  const resume = createEmptyResume('p', 'Profile');
  const ctx: FillContext = {
    resume, formEntries: {}, domainPrefs: {}, profileDomainPrefs: {}, memory: [], currentDomain: 'test.site',
  };
  return { ctx, resume, sources: () => mappingSources(ctx, t, document) };
}

it('omits blank, sensitive and internal fields', () => {
  const { resume, sources } = setup();
  resume.basic.avatar = 'image data';
  resume.basic.socialLinks = { unknown: 'private' };
  resume.basic.name = ' ';
  resume.custom = [{ key: '身份证号', value: 'private' }];
  expect(sources()).toEqual([]);
});

it('keeps an unambiguous custom mapping across changes of order, value and language', () => {
  const { ctx, resume, sources } = setup();
  resume.custom = [{ key: 'Seat preference', value: 'Window' }, { key: '随行人数', value: '2' }];
  const id = sources()[0].id;
  expect(id).toBe('custom.seat preference');
  resume.custom.reverse();
  resume.custom[1] = { key: 'seatPreference', value: 'Aisle' };
  expect(mappingSources(ctx, makeT('en'), document).find(s => s.id === id))
    .toMatchObject({ value: 'Aisle', path: 'custom.seatPreference' });
  resume.custom.push({ key: 'seat_preference', value: 'Other' });
  expect(sources().some(s => s.id === id)).toBe(false);
  resume.custom.splice(1);
  expect(sources().map(s => s.id)).toEqual(['custom.随行人数']);
});

it('uses the domain preference for a contact and lets users bind a specific alternative', () => {
  const { ctx, resume, sources } = setup();
  resume.basic.email = [candidate('home', 'a@example.org'), candidate('job', 'b@example.org')];
  resume.basic.emailPinnedId = 'home';
  ctx.profileDomainPrefs['basic.email'] = { 'test.site': 'job' };
  expect(sources().find(s => s.id === 'basic.email')).toMatchObject({
    value: 'b@example.org', profileHit: { resumePath: 'basic.email', candidateId: 'job' },
  });
  resume.basic.email[0].value = 'new@example.org';
  expect(sources().find(s => s.id === 'basic.email:home')).toMatchObject({
    value: 'new@example.org', profileHit: { resumePath: 'basic.email', candidateId: 'home' },
  });
  resume.basic.email.pop();
  expect(sources()).toHaveLength(1);
  expect(sources()[0].profileHit?.candidateId).toBe('home');
});

it('offers remembered labels and option text with no active profile', () => {
  const { ctx, sources } = setup();
  ctx.resume = null;
  ctx.formEntries.meal = {
    signature: 'meal', kind: 'radio', label: 'Meal', pinnedId: 'one',
    candidates: [candidate('one', '1'), { ...candidate('two', '2'), displayValue: 'Vegan' }],
  };
  ctx.domainPrefs.meal = { 'test.site': 'two' };
  ctx.formEntries.secret = { ...ctx.formEntries.meal, signature: 'secret', label: 'Password' };
  expect(sources()).toEqual([expect.objectContaining({
    id: 'form.meal', label: 'Meal', value: 'Vegan', formHit: { signature: 'meal', candidateId: 'two' },
  })]);
  delete ctx.formEntries.meal;
  expect(sources()).toEqual([]);
});

it('separates repeated records and localizes display labels without changing IDs', () => {
  const { ctx, resume, sources } = setup();
  const role = {
    company: 'Company', title: 'Designer', startDate: '', endDate: 'present', description: '',
    department: '', location: '', titleEn: '', companyEn: '',
  };
  resume.work = [role, { ...role, title: 'Director' }];
  resume.skills.tools = ['Git', 'React'];
  resume.jobPreference.jobType = 'Full-time';
  const zh = sources();
  expect(zh.find(s => s.id === 'work[1].title')).toMatchObject({
    group: '工作经历 2', label: '职位', value: 'Director',
  });
  expect(zh.find(s => s.id === 'skills.tools')?.value).toBe('Git, React');
  expect(zh.find(s => s.id === 'jobPreference.jobType')?.label).toBe('工作类型');
  expect(zh.some(s => s.value === 'present')).toBe(false);
  const en = mappingSources(ctx, makeT('en'), document);
  expect(en.map(s => s.id)).toEqual(zh.map(s => s.id));
});
