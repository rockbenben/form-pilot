import React, { useLayoutEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { countFields } from '@/lib/storage/resume-utils';
import type { Resume, ResumePatch } from '@/lib/storage/types';
import {
  BriefcaseIcon, CheckIcon, CloseIcon, FolderIcon, GraduationIcon,
  PlusIcon, SlidersIcon, SparkIcon, TargetIcon, UserIcon,
} from '@/lib/ui/icons';
import BasicInfoSection from '@/components/popup/sections/BasicInfo';
import {
  EducationSection,
  JobPreferenceSection,
  ProjectsSection,
  SkillsSection,
  WorkSection,
} from '@/components/popup/sections/SchemaSections';
import CustomFieldsSection from '@/components/popup/sections/CustomFields';
import DropImportZone from '@/components/popup/DropImportZone';

interface Props {
  resume: Resume;
  anchor: string | null;
  onNavigate: (section: string | null) => void;
  onUpdate: (patch: ResumePatch) => void;
  flushPendingSave: (write?: () => Promise<unknown>) => Promise<void>;
  refreshFromStorage: () => Promise<void>;
  onImport: (file: File) => Promise<string | null>;
  saveIndicator: React.ReactNode;
}

function SetupGuide({ basic, onDismiss }: { basic: Resume['basic']; onDismiss: () => void }) {
  const { t } = useI18n();
  const steps = [
    { id: 'name', label: t('basic.name'), done: Boolean(basic.name.trim()) },
    { id: 'phone', label: t('basic.phone'), done: basic.phone.length > 0 },
    { id: 'email', label: t('basic.email'), done: basic.email.length > 0 },
  ];

  return (
    <div className="relative bg-tint border border-primary/20 rounded-xl p-4 sm:px-5">
      <button
        type="button"
        className="fp-focus absolute top-2 end-2 p-2 rounded-full text-ink2 hover:bg-canvas hover:text-ink"
        aria-label={t('toolbar.close')}
        onClick={onDismiss}
      >
        <CloseIcon />
      </button>
      <h1 className="text-lg font-semibold pe-7">{t('dashboard.onboarding.title')}</h1>
      <p className="mt-1 text-sm leading-relaxed text-ink2 text-pretty">{t('dashboard.onboarding.desc')}</p>
      <div className="flex flex-wrap items-center gap-2 mt-3">
        {steps.map(({ id, label, done }, index) => (
          <button
            type="button"
            key={id}
            aria-controls={`basic-${id}`}
            onClick={() => document.getElementById(`basic-${id}`)?.focus()}
            className="fp-focus bg-canvas border border-primary/15 hover:border-primary rounded-full inline-flex items-center gap-1.5 ps-1.5 pe-3 py-1 text-xs font-medium text-link"
          >
            <span aria-hidden="true" className={`size-5 rounded-full inline-flex items-center justify-center ${done ? 'bg-success text-canvas' : 'bg-tint'}`}>
              {done ? <CheckIcon size={14} /> : index + 1}
            </span>
            {label}
          </button>
        ))}
        <span role="status" className="text-xs text-ink2 tabular-nums">
          {t('dashboard.moreFields.summary', { filled: steps.filter((step) => step.done).length, total: steps.length })}
        </span>
      </div>
    </div>
  );
}

export default function ProfileEditor({
  resume, onUpdate, anchor, onNavigate, flushPendingSave, refreshFromStorage, onImport, saveIndicator,
}: Props) {
  const { t } = useI18n();
  const [showGuide, setShowGuide] = useState(() => countFields(resume).filled === 0);
  const [current, setCurrent] = useState('basic');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [opened, setOpened] = useState(() => {
    const { projects, skills, jobPreference: job, custom } = resume;
    const initial = new Set(['basic', 'education', 'work']);
    if (projects.length) initial.add('projects');
    if (skills.languages.length || skills.tools.length || skills.certificates.length) initial.add('skills');
    if (job.positions.length || job.industries.length || job.salaryRange?.trim() || job.jobType?.trim() || job.availableDate?.trim()) {
      initial.add('jobPreference');
    }
    if (custom.length) initial.add('custom');
    return initial;
  });

  useLayoutEffect(() => {
    if (!anchor) return;
    if (!opened.has(anchor)) {
      setOpened(new Set(opened).add(anchor));
      return;
    }
    const section = document.getElementById(`section-${anchor}`);
    const target = anchor === 'basic' && showGuide ? document.getElementById('basic-name') : section;
    target?.focus({ preventScroll: true });
    section?.scrollIntoView?.({ block: 'start' });
    onNavigate(null);
  }, [anchor, opened, onNavigate, showGuide]);

  async function importFile(file: File) {
    if (importing) return;
    setImporting(true);
    setImportError('');
    try {
      setImportError(await onImport(file) ?? '');
    } finally {
      setImporting(false);
    }
  }

  const sections = [
    {
      id: 'basic', title: t('nav.basic'), Icon: UserIcon,
      body: <BasicInfoSection
        resumeId={resume.meta.id}
        data={resume.basic}
        onChange={(basic) => onUpdate({ basic })}
        flushPendingSave={flushPendingSave}
        refreshFromStorage={refreshFromStorage}
      />,
    },
    {
      id: 'education', title: t('education.title'), Icon: GraduationIcon, count: resume.education.length,
      body: <EducationSection data={resume.education} onChange={(education) => onUpdate({ education })} />,
    },
    {
      id: 'work', title: t('work.title'), Icon: BriefcaseIcon, count: resume.work.length,
      body: <WorkSection data={resume.work} onChange={(work) => onUpdate({ work })} />,
    },
    {
      id: 'projects', title: t('projects.title'), Icon: FolderIcon, count: resume.projects.length,
      body: <ProjectsSection data={resume.projects} onChange={(projects) => onUpdate({ projects })} />,
    },
    {
      id: 'skills', title: t('skills.title'), Icon: SparkIcon,
      body: <SkillsSection data={resume.skills} onChange={(patch) => onUpdate({ skills: { ...resume.skills, ...patch } })} />,
    },
    {
      id: 'jobPreference', title: t('jobPref.title'), Icon: TargetIcon,
      body: <JobPreferenceSection
        data={resume.jobPreference}
        onChange={(patch) => onUpdate({ jobPreference: { ...resume.jobPreference, ...patch } })}
      />,
    },
    {
      id: 'custom', title: t('custom.title'), Icon: SlidersIcon, count: resume.custom.length,
      body: <CustomFieldsSection data={resume.custom} onChange={(custom) => onUpdate({ custom })} />,
    },
  ];

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_15rem] lg:gap-7">
      <div className="lg:hidden sticky top-[6.5rem] md:top-14 z-10 bg-sunken py-2 -my-2 flex items-center justify-between gap-3">
        <select
          aria-label={t('dashboard.sections')}
          className="fp-focus min-w-0 max-w-1/2 rounded-lg bg-canvas border border-line py-2 px-2 font-medium text-sm"
          value=""
          onChange={(event) => onNavigate(event.target.value)}
        >
          <option disabled value="">{t('dashboard.sections')}</option>
          {sections.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
        </select>
        {saveIndicator}
      </div>

      <div className="space-y-6 min-w-0">
        {sections.map(({ id, title, Icon, body }) => opened.has(id) && (
          <section
            key={id}
            id={`section-${id}`}
            aria-labelledby={`heading-${id}`}
            tabIndex={-1}
            onFocus={() => setCurrent(id)}
            className="outline-none scroll-mt-44 md:scroll-mt-32 lg:scroll-mt-20"
          >
            {id === 'basic' && showGuide && (
              <div className="mb-5">
                <SetupGuide basic={resume.basic} onDismiss={() => {
                  setShowGuide(false);
                  document.getElementById('basic-name')?.focus({ preventScroll: true });
                }} />
              </div>
            )}
            <h2 id={`heading-${id}`} className="flex items-center gap-2 text-base font-semibold mb-2.5 px-1">
              <Icon size={19} className="text-link" />
              {title}
            </h2>
            {body}
          </section>
        ))}
      </div>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:p-1 lg:-m-1">
        <nav aria-label={t('dashboard.sections')} className="fp-card hidden lg:block p-2.5">
          <h2 className="text-sm font-semibold px-3 py-2 mb-1">{t('dashboard.sections')}</h2>
          {sections.map(({ id, title, Icon, count }) => (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              aria-current={current === id ? 'location' : undefined}
              className={`fp-focus w-full flex items-center gap-2.5 rounded-lg text-start px-3 py-2.5 text-sm transition-colors ${
                current === id ? 'bg-tint text-link font-semibold' : 'text-ink2 hover:text-ink hover:bg-sunken'
              }`}
            >
              <Icon size={17} />
              <span className="flex-1">{title}</span>
              {!opened.has(id) ? <PlusIcon size={15} /> : count ? <span className="text-xs tabular-nums">{count}</span> : null}
            </button>
          ))}
          <div className="mt-2 pt-3 pb-1 px-3 border-t border-line">{saveIndicator}</div>
        </nav>
        {showGuide && (
          <DropImportZone
            loading={importing}
            title={importing ? t('import.parsing') : t('popup.dropHint')}
            subtitle={t('popup.localOnly')}
            error={importError}
            onFile={importFile}
          />
        )}
      </aside>
    </div>
  );
}
