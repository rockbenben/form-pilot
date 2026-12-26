import React from 'react';
import { useI18n } from '@/lib/i18n';
import type { Resume } from '@/lib/storage/types';
import { FormField } from './FormField';
import { EducationSection, JobPreferenceSection, ProjectsSection, SkillsSection, WorkSection } from './sections/SchemaSections';
import CustomFieldsSection from './sections/CustomFields';

interface Props {
  profile: Resume;
  onChange: (profile: Resume) => void;
}

export default function DocumentReview({ profile, onChange }: Props) {
  const { t } = useI18n();
  const { basic, education, work, projects, skills, jobPreference, custom } = profile;
  const update = (patch: Partial<Resume>) => onChange({ ...profile, ...patch });
  const changeBasic = (patch: Partial<Resume['basic']>) => update({
    basic: { ...basic, ...patch },
    ...(patch.name !== undefined && profile.meta.name === basic.name && { meta: { ...profile.meta, name: patch.name } }),
  });
  const contact = (key: 'phone' | 'email', value: string) => {
    const now = Date.now();
    const current = basic[key][0] ?? {
      id: crypto.randomUUID(), label: '', hitCount: 0, createdAt: now, lastUrl: '(imported)',
    };
    changeBasic({ [key]: value ? [{ ...current, value, updatedAt: now }] : [] });
  };
  const personal = [
    'nameEn', 'gender', 'birthday', 'nationality', 'ethnicity', 'politicalStatus',
    'workStartDate', 'currentSalary', 'jobStatus',
  ] as const;
  const social = ['github', 'linkedin', 'portfolio', 'wechat'] as const;
  const sections = [
    { title: t('education.title'), count: education.length,
      body: <EducationSection data={education} onChange={(education) => update({ education })} /> },
    { title: t('work.title'), count: work.length,
      body: <WorkSection data={work} onChange={(work) => update({ work })} /> },
    { title: t('projects.title'), count: projects.length,
      body: <ProjectsSection data={projects} onChange={(projects) => update({ projects })} /> },
    { title: t('skills.title'), count: skills.tools.length + skills.languages.length + skills.certificates.length,
      body: <SkillsSection data={skills} onChange={(patch) => update({ skills: { ...skills, ...patch } })} /> },
    { title: t('jobPref.title'), count: Object.values(jobPreference).filter((v) => v.length).length,
      body: <JobPreferenceSection data={jobPreference} onChange={(patch) => update({ jobPreference: { ...jobPreference, ...patch } })} /> },
    { title: t('custom.title'), count: custom.length,
      body: <CustomFieldsSection data={custom} onChange={(custom) => update({ custom })} /> },
  ];
  return (
    <>
      <div className="fp-card p-4">
        <div className="grid sm:grid-cols-2 gap-x-4">
          <FormField label={t('basic.name')} value={basic.name} onChange={(name) => changeBasic({ name })} />
          <FormField label={t('basic.location')} value={basic.location} onChange={(location) => changeBasic({ location })} />
          {(['phone', 'email'] as const).map((key) => (
            <FormField
              key={key}
              label={t(`basic.${key}`)}
              value={basic[key][0]?.value ?? ''}
              onChange={(value) => contact(key, value)}
            />
          ))}
        </div>
        <details open={personal.some((k) => basic[k]) || social.some((k) => basic.socialLinks[k]) || Boolean(basic.summary)}>
          <summary className="fp-focus text-xs text-link font-medium py-1 cursor-pointer">{t('dashboard.moreFields')}</summary>
          <div className="grid sm:grid-cols-2 gap-x-4 mt-3">
            {personal.map((key) => (
              <FormField key={key} label={t(`basic.${key}`)} value={basic[key]} onChange={(value) => changeBasic({ [key]: value })} />
            ))}
            {social.map((key) => (
              <FormField
                key={key} label={t(`basic.socialLinks.${key}`)} value={basic.socialLinks[key] ?? ''}
                onChange={(value) => changeBasic({ socialLinks: { ...basic.socialLinks, [key]: value } })}
              />
            ))}
          </div>
          <FormField label={t('basic.summary')} type="textarea" value={basic.summary} onChange={(summary) => changeBasic({ summary })} />
        </details>
      </div>
      {sections.map(({ title, count, body }) => (
        <details key={title} open={count > 0} className="border-t border-line pt-2">
          <summary className="fp-focus text-sm font-semibold cursor-pointer py-2">
            {title}
            <span className="ms-2 text-xs text-ink2 font-normal">{count || ''}</span>
          </summary>
          {body}
        </details>
      ))}
    </>
  );
}
