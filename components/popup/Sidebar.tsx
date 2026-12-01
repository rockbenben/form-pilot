import React from 'react';
import { useI18n } from '@/lib/i18n';
import type { Resume } from '@/lib/storage/types';
import {
  ArchiveIcon,
  BriefcaseIcon,
  CheckIcon,
  FolderIcon,
  GraduationIcon,
  SettingsIcon,
  SlidersIcon,
  SparkIcon,
  TargetIcon,
  UserIcon,
} from '@/lib/ui/icons';

export type SectionId =
  | 'basic'
  | 'education'
  | 'work'
  | 'projects'
  | 'skills'
  | 'jobPreference'
  | 'custom'
  | 'savedPages'
  | 'settings';

interface SidebarProps {
  active: SectionId;
  onChange: (id: SectionId) => void;
  resume?: Resume | null;
  className?: string;
}

function sectionBadge(id: SectionId, resume: Resume | null | undefined): { count?: number; done?: boolean } {
  if (!resume) return {};
  switch (id) {
    case 'basic': {
      const b = resume.basic;
      return { done: Boolean(b.name.trim() || b.phone.length || b.email.length) };
    }
    case 'education':
      return { count: resume.education.length };
    case 'work':
      return { count: resume.work.length };
    case 'projects':
      return { count: resume.projects.length };
    case 'skills': {
      const s = resume.skills;
      return { done: Boolean(s.languages.length || s.tools.length || s.certificates.length) };
    }
    case 'jobPreference': {
      const j = resume.jobPreference;
      return { done: Boolean(j.positions.length || j.industries.length || j.salaryRange.trim() || j.jobType.trim()) };
    }
    case 'custom':
      return { count: resume.custom.length };
    default:
      return {};
  }
}

export default function Sidebar({ active, onChange, resume, className }: SidebarProps) {
  const { t } = useI18n();

  const PROFILE_ITEMS: Array<{ id: SectionId; label: string; Icon: React.ComponentType<{ size?: number }> }> = [
    { id: 'basic', label: t('nav.basic'), Icon: UserIcon },
    { id: 'education', label: t('nav.education'), Icon: GraduationIcon },
    { id: 'work', label: t('nav.work'), Icon: BriefcaseIcon },
    { id: 'projects', label: t('nav.projects'), Icon: FolderIcon },
    { id: 'skills', label: t('nav.skills'), Icon: SparkIcon },
    { id: 'jobPreference', label: t('nav.jobPreference'), Icon: TargetIcon },
    { id: 'custom', label: t('nav.custom'), Icon: SlidersIcon },
  ];

  const renderItem = (item: { id: SectionId; label: string; Icon: React.ComponentType<{ size?: number }> }) => {
    const isActive = active === item.id;
    const badge = sectionBadge(item.id, resume);
    const Icon = item.Icon;
    return (
      <button
        key={item.id}
        onClick={() => onChange(item.id)}
        className={`fp-focus w-full text-start px-3 py-2 rounded-lg text-sm flex items-center gap-2.5 transition-colors
          ${isActive
            ? 'bg-tint text-link font-medium'
            : 'text-ink2 hover:bg-sunken hover:text-ink'
          }`}
      >
        <span className={isActive ? 'text-link' : 'text-ink3'}>
          <Icon size={16} />
        </span>
        <span className="truncate flex-1">{item.label}</span>
        {badge.count !== undefined && badge.count > 0 ? (
          <span
            className={`text-[11px] font-medium px-1.5 py-0.5 rounded-full tabular-nums ${
              isActive ? 'bg-canvas text-link' : 'bg-fill text-ink2'
            }`}
          >
            {badge.count}
          </span>
        ) : badge.done ? (
          <span className="text-success inline-flex shrink-0" aria-hidden="true">
            <CheckIcon size={13} />
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <nav className={`${className ?? 'w-full'} flex flex-col min-h-0`}>
      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-4">
        <div>
          <div className="fp-caps px-3 mb-1.5">{t('nav.group.profile')}</div>
          <div className="space-y-0.5">
            {PROFILE_ITEMS.map(renderItem)}
          </div>
        </div>

        <div>
          <div className="fp-caps px-3 mb-1.5">{t('nav.group.memory')}</div>
          <div className="space-y-0.5">
            {renderItem({ id: 'savedPages', label: t('nav.savedPages'), Icon: ArchiveIcon })}
          </div>
        </div>
      </div>

      <div className="border-t border-line p-3 shrink-0">
        {renderItem({ id: 'settings', label: t('nav.settings'), Icon: SettingsIcon })}
      </div>
    </nav>
  );
}
