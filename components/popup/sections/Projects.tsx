import React from 'react';
import type { ProjectEntry } from '@/lib/storage/types';
import { FormField, MonthField, TagListField, EndDateField } from '../FormField';
import ArraySection from '../ArraySection';
import { useI18n } from '@/lib/i18n';
import { isPresent } from '@/lib/present-date';

interface ProjectsProps {
  data: ProjectEntry[];
  onChange: (items: ProjectEntry[]) => void;
}

function createEmptyProject(): ProjectEntry {
  return {
    name: '',
    role: '',
    startDate: '',
    endDate: '',
    link: '',
    description: '',
    techStack: [],
  };
}

export default function ProjectsSection({ data, onChange }: ProjectsProps) {
  const { t } = useI18n();

  const getTitle = (entry: ProjectEntry, index: number): string => {
    if (entry.name) {
      return `${entry.name}${entry.role ? ' · ' + entry.role : ''}`;
    }
    return `${t('projects.title')} ${index + 1}`;
  };

  const getSubtitle = (entry: ProjectEntry): string =>
    entry.techStack.length > 0 ? entry.techStack.slice(0, 4).join(' · ') : '';

  const getMeta = (entry: ProjectEntry): string => {
    const end = isPresent(entry.endDate) ? t('date.present') : entry.endDate;
    if (entry.startDate && end) return `${entry.startDate} – ${end}`;
    return entry.startDate || end || '';
  };

  return (
    <ArraySection<ProjectEntry>
      items={data}
      onUpdate={onChange}
      createEmpty={createEmptyProject}
      getTitle={getTitle}
      getSubtitle={getSubtitle}
      getMeta={getMeta}
      renderItem={(item, patch) => (
        <div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <FormField
              label={t('projects.name')}
              value={item.name}
              onChange={(v) => patch({ name: v })}
            />
            <FormField
              label={t('projects.role')}
              value={item.role}
              onChange={(v) => patch({ role: v })}
            />
            <MonthField
              label={t('projects.startDate')}
              value={item.startDate}
              onChange={(v) => patch({ startDate: v })}
            />
            <EndDateField
              label={t('projects.endDate')}
              presentLabel={t('date.present')}
              value={item.endDate}
              onChange={(v) => patch({ endDate: v })}
            />
          </div>
          <FormField
            label={t('projects.link')}
            value={item.link}
            onChange={(v) => patch({ link: v })}
            placeholder="https://github.com/..."
          />
          <FormField
            label={t('projects.description')}
            value={item.description}
            onChange={(v) => patch({ description: v })}
            type="textarea"
            rows={4}
          />
          <TagListField
            label={t('projects.techStack')}
            tags={item.techStack}
            onChange={(v) => patch({ techStack: v })}
            placeholder={t('tag.placeholder')}
          />
        </div>
      )}
    />
  );
}
