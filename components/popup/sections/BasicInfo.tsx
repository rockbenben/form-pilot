import React, { useCallback, useEffect, useState } from 'react';
import type { BasicInfo } from '@/lib/storage/types';
import {
  addProfileCandidate,
  clearProfileDomainPref,
  deleteProfileCandidate,
  listForResume,
  setProfilePin,
  updateProfileCandidate,
  type ProfileCandidatePath,
} from '@/lib/storage/candidate-store';
import { FormField } from '../FormField';
import CandidateListField from '../CandidateListField';
import { useI18n } from '@/lib/i18n';
import { enumSuggestions } from '@/lib/ui/enum-suggestions';
import { ChevronDownIcon } from '@/lib/ui/icons';

interface BasicInfoProps {
  resumeId: string;
  data: BasicInfo;
  onChange: (patch: Partial<BasicInfo>) => void;
  flushPendingSave: (write: () => Promise<unknown>) => Promise<void>;
  refreshFromStorage: () => Promise<void>;
}

export default function BasicInfoSection({
  resumeId,
  data,
  onChange,
  flushPendingSave,
  refreshFromStorage,
}: BasicInfoProps) {
  const { t, locale } = useI18n();
  const [profileDomainPrefs, setProfileDomainPrefs] = useState<Record<string, Record<string, string>>>({});
  const [showMore, setShowMore] = useState(false);

  const refreshPrefs = useCallback(async () => {
    setProfileDomainPrefs(await listForResume(resumeId));
  }, [resumeId]);

  useEffect(() => { refreshPrefs(); }, [refreshPrefs]);

  const socialLinks = data.socialLinks ?? {};

  const updateSocialLink = (key: string, value: string) => {
    const updated = { ...socialLinks };
    if (value.trim()) {
      updated[key] = value;
    } else {
      delete updated[key];
    }
    onChange({ socialLinks: updated });
  };

  const withRefresh = async (op: (resumeId: string) => Promise<unknown>) => {
    try {
      await flushPendingSave(() => op(resumeId));
      await refreshFromStorage();
    } catch (err) {
      console.error('Candidate mutation failed:', err);
    }
  };

  const candidateHandlers = (path: ProfileCandidatePath) => ({
    onAdd: async (value: string, label: string) => {
      await withRefresh((id) => addProfileCandidate(id, path, value, label));
    },
    onUpdate: async (cid: string, value: string, label: string) => {
      await withRefresh((id) => updateProfileCandidate(id, path, cid, value, label));
    },
    onDelete: async (cid: string) => {
      await withRefresh((id) => deleteProfileCandidate(id, path, cid));
      await refreshPrefs();
    },
    onSetPin: async (cid: string | null) => {
      await withRefresh((id) => setProfilePin(id, path, cid));
    },
    onClearDomainPref: async (domain: string) => {
      await clearProfileDomainPref(resumeId, path, domain);
      await refreshPrefs();
    },
  });

  const secondaryValues = [
    data.jobStatus,
    data.summary,
    data.nameEn,
    data.gender,
    data.birthday,
    data.nationality,
    data.ethnicity,
    data.politicalStatus,
    data.workStartDate,
    data.currentSalary,
    socialLinks['github'] ?? '',
    socialLinks['linkedin'] ?? '',
    socialLinks['portfolio'] ?? '',
    socialLinks['wechat'] ?? '',
  ];
  const secondaryFilled = secondaryValues.filter(
    (v) => typeof v === 'string' && v.trim().length > 0,
  ).length;

  return (
    <div className="fp-card p-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
        <FormField
          inputId="basic-name"
          label={t('basic.name')}
          value={data.name}
          onChange={(v) => onChange({ name: v })}
          placeholder="张三"
        />
        <FormField
          label={t('basic.location')}
          value={data.location}
          onChange={(v) => onChange({ location: v })}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
        <CandidateListField
          inputId="basic-phone"
          inputMode="tel"
          label={t('basic.phone')}
          candidates={data.phone}
          pinnedId={data.phonePinnedId}
          domainPrefs={profileDomainPrefs['basic.phone'] ?? {}}
          valueInputPlaceholder={t('profile.candidate.valuePlaceholder.phone')}
          {...candidateHandlers('basic.phone')}
        />
        <CandidateListField
          inputId="basic-email"
          inputMode="email"
          label={t('basic.email')}
          candidates={data.email}
          pinnedId={data.emailPinnedId}
          domainPrefs={profileDomainPrefs['basic.email'] ?? {}}
          valueInputPlaceholder={t('profile.candidate.valuePlaceholder.email')}
          {...candidateHandlers('basic.email')}
        />
      </div>

      <div className="mt-4 pt-3.5 border-t border-line">
        <button
          type="button"
          aria-expanded={showMore}
          onClick={() => setShowMore((v) => !v)}
          className="fp-focus w-full flex items-center justify-between gap-2 py-1 text-xs font-medium text-ink2 hover:text-ink transition-colors"
        >
          <span>{t('dashboard.moreFields')}</span>
          <span className="inline-flex items-center gap-2 text-ink3 tabular-nums">
            <span>{t('dashboard.moreFields.summary', { filled: secondaryFilled, total: secondaryValues.length })}</span>
            <ChevronDownIcon
              size={15}
              style={{
                transform: showMore ? 'rotate(180deg)' : undefined,
                transition: 'transform .15s ease',
              }}
            />
          </span>
        </button>

        {showMore && (
          <div className="mt-4 space-y-4">
            <FormField
              label={t('basic.jobStatus')}
              value={data.jobStatus}
              onChange={(v) => onChange({ jobStatus: v })}
              placeholder={t('basic.jobStatus.placeholder')}
              suggestions={enumSuggestions('basic.jobStatus', locale)}
            />

            <FormField
              label={t('basic.summary')}
              placeholder={t('basic.summary.placeholder')}
              value={data.summary}
              onChange={(v) => onChange({ summary: v })}
              type="textarea"
              rows={3}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
              <FormField
                label={t('basic.nameEn')}
                value={data.nameEn}
                onChange={(v) => onChange({ nameEn: v })}
                placeholder="San Zhang"
              />
              <FormField
                label={t('basic.gender')}
                value={data.gender}
                onChange={(v) => onChange({ gender: v })}
                suggestions={enumSuggestions('basic.gender', locale)}
              />
              <FormField
                label={t('basic.birthday')}
                value={data.birthday}
                onChange={(v) => onChange({ birthday: v })}
                placeholder="1995-08-15 / 1995-08"
              />
              <FormField
                label={t('basic.nationality')}
                value={data.nationality}
                onChange={(v) => onChange({ nationality: v })}
              />
              <FormField
                label={t('basic.ethnicity')}
                value={data.ethnicity}
                onChange={(v) => onChange({ ethnicity: v })}
                suggestions={enumSuggestions('basic.ethnicity', locale)}
              />
              <FormField
                label={t('basic.politicalStatus')}
                value={data.politicalStatus}
                onChange={(v) => onChange({ politicalStatus: v })}
                suggestions={enumSuggestions('basic.politicalStatus', locale)}
              />
              <FormField
                label={t('basic.workStartDate')}
                value={data.workStartDate}
                onChange={(v) => onChange({ workStartDate: v })}
                placeholder="2015-03"
              />
              <FormField
                label={t('basic.currentSalary')}
                value={data.currentSalary}
                onChange={(v) => onChange({ currentSalary: v })}
                placeholder="30-40K"
              />
            </div>

            <div className="pt-3 border-t border-line grid grid-cols-1 sm:grid-cols-2 gap-x-4">
              <FormField
                label={t('basic.socialLinks.github')}
                value={socialLinks['github'] ?? ''}
                onChange={(v) => updateSocialLink('github', v)}
                placeholder="https://github.com/username"
              />
              <FormField
                label={t('basic.socialLinks.linkedin')}
                value={socialLinks['linkedin'] ?? ''}
                onChange={(v) => updateSocialLink('linkedin', v)}
                placeholder="https://linkedin.com/in/username"
              />
              <FormField
                label={t('basic.socialLinks.portfolio')}
                value={socialLinks['portfolio'] ?? ''}
                onChange={(v) => updateSocialLink('portfolio', v)}
                placeholder="https://yoursite.com"
              />
              <FormField
                label={t('basic.socialLinks.wechat')}
                value={socialLinks['wechat'] ?? ''}
                onChange={(v) => updateSocialLink('wechat', v)}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
