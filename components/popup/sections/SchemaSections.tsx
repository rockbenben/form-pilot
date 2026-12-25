import React, { useState } from 'react';
import type { EducationEntry, JobPreference, ProjectEntry, Skills, WorkEntry } from '@/lib/storage/types';
import { EndDateField, FormField, MonthField, TagListField } from '../FormField';
import ArraySection from '../ArraySection';
import { useI18n } from '@/lib/i18n';
import { isPresent } from '@/lib/present-date';
import { enumSuggestions } from '@/lib/ui/enum-suggestions';

function formatRangeMeta(startDate: string, endDate: string, presentLabel: string): string {
  const end = isPresent(endDate) ? presentLabel : endDate;
  if (startDate && end) return `${startDate} – ${end}`;
  return startDate || end || '';
}

function BilingualPair({
  hasValue,
  fields,
}: {
  hasValue: boolean;
  fields: Array<{ label: string; value: string; placeholder: string; onChange: (v: string) => void }>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(hasValue);
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fp-focus mb-3 text-xs font-medium text-ink3 hover:text-link transition-colors"
      >
        + {t('dashboard.bilingualToggle')}
      </button>
    );
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
      {fields.map((f) => (
        <FormField key={f.label} label={f.label} value={f.value} onChange={f.onChange} placeholder={f.placeholder} />
      ))}
    </div>
  );
}

export function EducationSection({ data, onChange }: { data: EducationEntry[]; onChange: (items: EducationEntry[]) => void }) {
  const { t } = useI18n();
  return (
    <ArraySection<EducationEntry>
      items={data}
      onUpdate={onChange}
      createEmpty={() => ({ school: '', schoolEn: '', degree: '', major: '', majorEn: '', gpa: '', gpaScale: '', startDate: '', endDate: '', honors: [] })}
      getTitle={(e, i) => (e.school ? `${e.school}${e.degree ? ' · ' + e.degree : ''}` : `${t('education.title')} ${i + 1}`)}
      getSubtitle={(e) => [e.major, e.gpa ? `GPA ${e.gpa}${e.gpaScale ? `/${e.gpaScale}` : ''}` : ''].filter(Boolean).join(' · ')}
      getMeta={(e) => formatRangeMeta(e.startDate, e.endDate, t('date.present'))}
      renderItem={(item, patch) => (
        <div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <FormField label={t('education.school')} value={item.school} onChange={(v) => patch({ school: v })} placeholder="Peking University" />
            <FormField label={t('education.major')} value={item.major} onChange={(v) => patch({ major: v })} placeholder="Computer Science" />
            <FormField label={t('education.degree')} value={item.degree} onChange={(v) => patch({ degree: v })} />
            <div className="flex gap-2">
              <div className="flex-1"><FormField label={t('education.gpa')} value={item.gpa} onChange={(v) => patch({ gpa: v })} placeholder="3.8" /></div>
              <div className="flex-1"><FormField label={t('education.gpaScale')} value={item.gpaScale} onChange={(v) => patch({ gpaScale: v })} placeholder="4.0" /></div>
            </div>
            <MonthField label={t('education.startDate')} value={item.startDate} onChange={(v) => patch({ startDate: v })} />
            <EndDateField label={t('education.endDate')} presentLabel={t('date.present')} value={item.endDate} onChange={(v) => patch({ endDate: v })} />
          </div>
          <BilingualPair
            hasValue={Boolean(item.schoolEn || item.majorEn)}
            fields={[
              { label: t('education.schoolEn'), value: item.schoolEn, placeholder: 'Peking University', onChange: (v) => patch({ schoolEn: v }) },
              { label: t('education.majorEn'), value: item.majorEn, placeholder: 'Computer Science', onChange: (v) => patch({ majorEn: v }) },
            ]}
          />
          <TagListField label={t('education.honors')} tags={item.honors} onChange={(v) => patch({ honors: v })} placeholder={t('tag.placeholder')} />
        </div>
      )}
    />
  );
}

export function WorkSection({ data, onChange }: { data: WorkEntry[]; onChange: (items: WorkEntry[]) => void }) {
  const { t } = useI18n();
  return (
    <ArraySection<WorkEntry>
      items={data}
      onUpdate={onChange}
      createEmpty={() => ({ company: '', companyEn: '', title: '', titleEn: '', department: '', location: '', startDate: '', endDate: '', description: '' })}
      getTitle={(e, i) => (e.company ? `${e.company}${e.title ? ' · ' + e.title : ''}` : `${t('work.title')} ${i + 1}`)}
      getSubtitle={(e) => [e.department, e.location].filter(Boolean).join(' · ')}
      getMeta={(e) => formatRangeMeta(e.startDate, e.endDate, t('date.present'))}
      renderItem={(item, patch) => (
        <div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <FormField label={t('work.company')} value={item.company} onChange={(v) => patch({ company: v })} placeholder="Alibaba" />
            <FormField label={t('work.jobTitle')} value={item.title} onChange={(v) => patch({ title: v })} placeholder="Software Engineer" />
            <FormField label={t('work.department')} value={item.department} onChange={(v) => patch({ department: v })} />
            <FormField label={t('work.location')} value={item.location} onChange={(v) => patch({ location: v })} />
            <MonthField label={t('work.startDate')} value={item.startDate} onChange={(v) => patch({ startDate: v })} />
            <EndDateField label={t('work.endDate')} presentLabel={t('date.present')} value={item.endDate} onChange={(v) => patch({ endDate: v })} />
          </div>
          <BilingualPair
            hasValue={Boolean(item.companyEn || item.titleEn)}
            fields={[
              { label: t('work.companyEn'), value: item.companyEn, placeholder: 'Alibaba', onChange: (v) => patch({ companyEn: v }) },
              { label: t('work.jobTitleEn'), value: item.titleEn, placeholder: 'Software Engineer', onChange: (v) => patch({ titleEn: v }) },
            ]}
          />
          <FormField label={t('work.description')} value={item.description} onChange={(v) => patch({ description: v })} type="textarea" rows={3} />
        </div>
      )}
    />
  );
}

export function ProjectsSection({ data, onChange }: { data: ProjectEntry[]; onChange: (items: ProjectEntry[]) => void }) {
  const { t } = useI18n();
  return (
    <ArraySection<ProjectEntry>
      items={data}
      onUpdate={onChange}
      createEmpty={() => ({ name: '', role: '', startDate: '', endDate: '', link: '', description: '', techStack: [] })}
      getTitle={(e, i) => (e.name ? `${e.name}${e.role ? ' · ' + e.role : ''}` : `${t('projects.title')} ${i + 1}`)}
      getSubtitle={(e) => (e.techStack.length > 0 ? e.techStack.slice(0, 4).join(' · ') : '')}
      getMeta={(e) => formatRangeMeta(e.startDate, e.endDate, t('date.present'))}
      renderItem={(item, patch) => (
        <div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <FormField label={t('projects.name')} value={item.name} onChange={(v) => patch({ name: v })} />
            <FormField label={t('projects.role')} value={item.role} onChange={(v) => patch({ role: v })} />
            <MonthField label={t('projects.startDate')} value={item.startDate} onChange={(v) => patch({ startDate: v })} />
            <EndDateField label={t('projects.endDate')} presentLabel={t('date.present')} value={item.endDate} onChange={(v) => patch({ endDate: v })} />
          </div>
          <FormField label={t('projects.link')} value={item.link} onChange={(v) => patch({ link: v })} placeholder="https://github.com/..." />
          <FormField label={t('projects.description')} value={item.description} onChange={(v) => patch({ description: v })} type="textarea" rows={4} />
          <TagListField label={t('projects.techStack')} tags={item.techStack} onChange={(v) => patch({ techStack: v })} placeholder={t('tag.placeholder')} />
        </div>
      )}
    />
  );
}

export function SkillsSection({ data, onChange }: { data: Skills; onChange: (patch: Partial<Skills>) => void }) {
  const { t } = useI18n();
  const keys = ['languages', 'tools', 'certificates'] as const;
  return (
    <div className="fp-card p-5 space-y-1">
      {keys.map((k) => (
        <TagListField key={k} label={t(`skills.${k}`)} tags={data[k]} onChange={(v) => onChange({ [k]: v })} placeholder={t('tag.placeholder')} />
      ))}
    </div>
  );
}

export function JobPreferenceSection({ data, onChange }: { data: JobPreference; onChange: (patch: Partial<JobPreference>) => void }) {
  const { t, locale } = useI18n();
  return (
    <div className="fp-card p-5">
      <TagListField label={t('jobPref.positions')} tags={data.positions} onChange={(v) => onChange({ positions: v })} placeholder={t('tag.placeholder')} />
      <TagListField label={t('jobPref.industries')} tags={data.industries} onChange={(v) => onChange({ industries: v })} placeholder={t('tag.placeholder')} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 mt-1">
        <FormField label={t('jobPref.salaryRange')} value={data.salaryRange} onChange={(v) => onChange({ salaryRange: v })} />
        <FormField label={t('jobPref.jobType')} value={data.jobType} onChange={(v) => onChange({ jobType: v })} suggestions={enumSuggestions('jobPref.jobType', locale)} />
      </div>
      <FormField label={t('jobPref.availableDate')} value={data.availableDate} onChange={(v) => onChange({ availableDate: v })} placeholder={t('jobPref.availableDate.placeholder')} />
    </div>
  );
}
