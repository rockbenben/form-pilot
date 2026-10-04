import React from 'react';
import type { JobPreference } from '@/lib/storage/types';
import { FormField, TagListField } from '../FormField';
import { useI18n } from '@/lib/i18n';
import { enumSuggestions } from '@/lib/ui/enum-suggestions';

interface JobPreferenceProps {
  data: JobPreference;
  onChange: (patch: Partial<JobPreference>) => void;
}

export default function JobPreferenceSection({ data, onChange }: JobPreferenceProps) {
  const { t, locale } = useI18n();

  return (
    <div>
      <TagListField
        label={t('jobPref.positions')}
        tags={data.positions}
        onChange={(v) => onChange({ positions: v })}
        placeholder={t('tag.placeholder')}
      />
      <TagListField
        label={t('jobPref.industries')}
        tags={data.industries}
        onChange={(v) => onChange({ industries: v })}
        placeholder={t('tag.placeholder')}
      />
      <FormField
        label={t('jobPref.salaryRange')}
        value={data.salaryRange}
        onChange={(v) => onChange({ salaryRange: v })}
      />
      <FormField
        label={t('jobPref.jobType')}
        value={data.jobType}
        onChange={(v) => onChange({ jobType: v })}
        suggestions={enumSuggestions('jobPref.jobType', locale)}
      />
      {/* 到岗时间 holds whatever the user typed — 「一周内」, 「下月初」, a date.
          A native `type="date"` box reads such a value as empty and writes the
          emptiness back on the next edit, so the box has to be text. */}
      <FormField
        label={t('jobPref.availableDate')}
        value={data.availableDate}
        onChange={(v) => onChange({ availableDate: v })}
        placeholder={t('jobPref.availableDate.placeholder')}
      />
    </div>
  );
}
