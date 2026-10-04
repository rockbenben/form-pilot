import React from 'react';
import { useI18n } from '@/lib/i18n';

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
  /** Override default width class (default: "w-28") */
  className?: string;
}

export default function Sidebar({ active, onChange, className }: SidebarProps) {
  const { t } = useI18n();

  const NAV_ITEMS = [
    { id: 'basic' as SectionId, label: t('nav.basic') },
    { id: 'education' as SectionId, label: t('nav.education') },
    { id: 'work' as SectionId, label: t('nav.work') },
    { id: 'projects' as SectionId, label: t('nav.projects') },
    { id: 'skills' as SectionId, label: t('nav.skills') },
    { id: 'jobPreference' as SectionId, label: t('nav.jobPreference') },
    { id: 'custom' as SectionId, label: t('nav.custom') },
    { id: 'savedPages' as SectionId, label: t('nav.savedPages') },
  ];

  return (
    <div className={`${className ?? 'w-28'} flex flex-col border-e border-line bg-canvas shrink-0`}>
      <div className="flex-1 py-2">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            onClick={() => onChange(item.id)}
            className={`fp-focus w-full text-start px-4 py-2 text-sm rounded-none transition-colors
              ${active === item.id
                ? 'bg-tint text-link border-e-2 border-primary'
                : 'text-ink2 hover:bg-fill hover:text-ink'
              }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="border-t border-line">
        <button
          onClick={() => onChange('settings')}
          className={`fp-focus w-full text-start px-4 py-2 text-sm rounded-none transition-colors
            ${active === 'settings'
              ? 'bg-tint text-link border-e-2 border-primary'
              : 'text-ink2 hover:bg-fill hover:text-ink'
            }`}
        >
          {t('nav.settings')}
        </button>
      </div>
    </div>
  );
}
