import { describe, it, expect } from 'vitest';
import { isDashboardSection, sectionForResumePath } from '@/lib/ui/resume-section';

describe('isDashboardSection', () => {
  it('accepts profile and saved-page anchors only', () => {
    expect(isDashboardSection('basic')).toBe(true);
    expect(isDashboardSection('work')).toBe(true);
    expect(isDashboardSection('savedPages')).toBe(true);
    expect(isDashboardSection('constructor')).toBe(false);
    expect(isDashboardSection('basic#other')).toBe(false);
    expect(isDashboardSection(['basic'])).toBe(false);
  });
});

describe('sectionForResumePath', () => {
  it('maps each profile branch to its Dashboard section', () => {
    expect(sectionForResumePath('education.school')).toBe('education');
    expect(sectionForResumePath('work.company')).toBe('work');
    expect(sectionForResumePath('projects.name')).toBe('projects');
    expect(sectionForResumePath('skills.languages')).toBe('skills');
    expect(sectionForResumePath('jobPreference.positions')).toBe('jobPreference');
    expect(sectionForResumePath('custom.紧急联系人')).toBe('custom');
  });

  it('falls back to basic info for basic fields and unknown paths', () => {
    expect(sectionForResumePath('basic.location')).toBe('basic');
    expect(sectionForResumePath('basic.socialLinks.github')).toBe('basic');
    expect(sectionForResumePath('')).toBe('basic');
  });
});
