import { describe, it, expect } from 'vitest';
import { sectionForResumePath } from '@/lib/ui/resume-section';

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
