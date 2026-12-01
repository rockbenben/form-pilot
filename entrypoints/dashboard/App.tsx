import './style.css';
import { BoltIcon, UploadIcon } from '@/lib/ui/icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Resume, ResumePatch } from '@/lib/storage/types';
import {
  createResume,
  deleteResume,
  exportResume,
  getActiveResumeId,
  KEY_ACTIVE_RESUME_ID,
  listResumes,
  renameResume,
  ResumeNotFoundError,
  setActiveResumeId,
  updateResume,
} from '@/lib/storage/resume-store';

import { coalescePendingPatch } from './coalesce-patch';
import { mergeResumePatch } from '@/lib/storage/merge-resume-patch';
import Sidebar, { type SectionId } from '@/components/popup/Sidebar';
import ResumeSelector from '@/components/popup/ResumeSelector';
import ImportDialog from '@/components/popup/ImportDialog';
import { countFields } from '@/lib/storage/resume-utils';
import SectionErrorBoundary from '@/components/popup/SectionErrorBoundary';
import PageHeading from '@/components/popup/PageHeading';
import { I18nContext, useI18nProvider } from '@/lib/i18n';

import BasicInfoSection from '@/components/popup/sections/BasicInfo';
import EducationSection from '@/components/popup/sections/Education';
import WorkSection from '@/components/popup/sections/Work';
import ProjectsSection from '@/components/popup/sections/Projects';
import SkillsSection from '@/components/popup/sections/Skills';
import JobPreferenceSection from '@/components/popup/sections/JobPreference';
import CustomFieldsSection from '@/components/popup/sections/CustomFields';
import SettingsSection from '@/components/popup/sections/Settings';
import SavedPagesSection from '@/components/popup/sections/SavedPages';

const PROFILE_SECTIONS = new Set<SectionId>([
  'basic', 'education', 'work', 'projects', 'skills', 'jobPreference', 'custom',
]);

export default function App() {
  const i18n = useI18nProvider();
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [section, setSection] = useState<SectionId>('basic');
  const [importMode, setImportMode] = useState<'resume' | 'json' | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');

  const pendingRef = useRef<{ id: string; patch: ResumePatch } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const saveInFlightRef = useRef<Promise<void> | null>(null);
  const loadRevisionRef = useRef(0);

  const flushPendingSave = useCallback(async () => {
    while (pendingRef.current) {
      clearTimeout(timerRef.current);
      const pending = pendingRef.current;
      saveInFlightRef.current ??= (async () => {
        try {
          await updateResume(pending.id, pending.patch);
          if (pendingRef.current === pending) {
            pendingRef.current = null;
            setSaveStatus('saved');
            setTimeout(() => setSaveStatus((s) => (s === 'saved' ? 'idle' : s)), 1500);
          }
        } catch (err) {
          if (!(err instanceof ResumeNotFoundError)) throw err;
          // New edits for the same deleted profile cannot be saved either.
          if (pendingRef.current?.id === pending.id) {
            pendingRef.current = null;
            setSaveStatus('idle');
          }
        } finally {
          saveInFlightRef.current = null;
        }
      })();
      await saveInFlightRef.current;
    }
  }, []);

  const syncResumes = useCallback(async () => {
    const revision = ++loadRevisionRef.current;
    try {
      while (revision === loadRevisionRef.current) {
        await flushPendingSave();
        const [all, storedActiveId] = await Promise.all([listResumes(), getActiveResumeId()]);
        if (revision !== loadRevisionRef.current) return;
        // An edit can arrive while storage is being read. Save it before switching profiles.
        if (pendingRef.current) continue;
        setResumes(all);
        setActiveId(all.find((r) => r.meta.id === storedActiveId)?.meta.id ?? all[0]?.meta.id ?? null);
        return;
      }
    } catch (err) {
      console.error('Profile sync failed:', err);
    }
  }, [flushPendingSave]);

  const refreshActiveResume = useCallback(async () => {
    if (!activeId) return;
    const all = await listResumes();
    setResumes(all);
  }, [activeId]);

  const activeResume = resumes.find((r) => r.meta.id === activeId) ?? null;

  const VALID_SECTIONS: SectionId[] = [
    'basic', 'education', 'work', 'projects', 'skills',
    'jobPreference', 'custom', 'savedPages', 'settings',
  ];

  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash === 'import') {
      setImportMode('resume');
      setSection('basic');
      window.history.replaceState(null, '', '#basic');
    } else if (hash && (VALID_SECTIONS as string[]).includes(hash)) {
      setSection(hash as SectionId);
    }
  }, []);

  const didSyncHash = useRef(false);
  useEffect(() => {
    if (!didSyncHash.current) {
      didSyncHash.current = true;
      return;
    }
    if (typeof window === 'undefined') return;
    if (window.location.hash.slice(1) !== section) {
      window.history.replaceState(null, '', `#${section}`);
    }
  }, [section]);

  useEffect(() => {
    function onHashChange() {
      const h = window.location.hash.slice(1);
      if ((VALID_SECTIONS as string[]).includes(h)) {
        setSection(h as SectionId);
      }
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  useEffect(() => {
    const revision = loadRevisionRef.current;
    const onStorageChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && KEY_ACTIVE_RESUME_ID in changes) {
        void syncResumes();
      }
    };
    chrome.storage.onChanged.addListener(onStorageChanged);

    async function init() {
      const [all, storedActiveId] = await Promise.all([
        listResumes(),
        getActiveResumeId(),
      ]);

      if (revision !== loadRevisionRef.current) return;
      if (all.length === 0) {
        const created = await createResume(i18n.t('resume.default'));
        if (revision !== loadRevisionRef.current) return;
        setResumes([created]);
        setActiveId(created.meta.id);
        await setActiveResumeId(created.meta.id);
      } else {
        setResumes(all);
        setActiveId(all.find((r) => r.meta.id === storedActiveId)?.meta.id ?? all[0].meta.id);
      }
    }
    void init();
    return () => {
      chrome.storage.onChanged.removeListener(onStorageChanged);
      loadRevisionRef.current++;
    };
  }, [syncResumes]);

  const handleSelectResume = useCallback(async (id: string) => {
    await flushPendingSave();
    setActiveId(id);
    await setActiveResumeId(id);
  }, [flushPendingSave]);

  const handleCreateResume = useCallback(async () => {
    await flushPendingSave();
    const name = `${i18n.t('resume.default')} ${resumes.length + 1}`;
    const created = await createResume(name);
    setResumes((prev) => [...prev, created]);
    setActiveId(created.meta.id);
    await setActiveResumeId(created.meta.id);
  }, [flushPendingSave, resumes.length]);

  const handleUpdate = useCallback(
    (patch: ResumePatch) => {
      if (!activeId) return;
      setResumes((prev) =>
        prev.map((r) =>
          r.meta.id === activeId
            ? {
                ...mergeResumePatch(r, patch),
                meta: { ...r.meta, updatedAt: Date.now() },
              }
            : r,
        ),
      );
      pendingRef.current = coalescePendingPatch(pendingRef.current, activeId, patch);
      clearTimeout(timerRef.current);
      setSaveStatus('saving');
      timerRef.current = setTimeout(() => {
        void flushPendingSave().catch((err) => console.error('Profile save failed:', err));
      }, 500);
    },
    [activeId, flushPendingSave],
  );

  const handleDeleteResume = useCallback(async (id: string) => {
    await flushPendingSave();
    await deleteResume(id);
    const [remaining, nextActive] = await Promise.all([listResumes(), getActiveResumeId()]);
    setResumes(remaining);
    setActiveId(nextActive);
  }, [flushPendingSave]);

  const handleRenameResume = useCallback(async (id: string, newName: string) => {
    await flushPendingSave();
    try {
      const updated = await renameResume(id, newName);
      setResumes((prev) => prev.map((r) => (r.meta.id === id ? updated : r)));
    } catch (err) {
      console.error('Rename failed:', err);
    }
  }, [flushPendingSave]);

  const handleExport = useCallback(async () => {
    if (!activeId) return;
    try {
      const json = await exportResume(activeId);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const resume = resumes.find((r) => r.meta.id === activeId);
      a.download = `${resume?.meta.name ?? 'profile'}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Export failed:', err);
    }
  }, [activeId, resumes]);

  const SECTION_TITLES: Partial<Record<SectionId, string>> = {
    basic: 'basic.title',
    education: 'education.title',
    work: 'work.title',
    projects: 'projects.title',
    skills: 'skills.title',
    jobPreference: 'jobPref.title',
    custom: 'custom.title',
    savedPages: 'nav.savedPages',
  };

  function renderContent() {
    if (section === 'settings') {
      return <SettingsSection />;
    }

    if (section === 'savedPages') {
      return <SavedPagesSection />;
    }

    if (!activeResume) {
      return (
        <div className="fp-card p-8 flex items-center justify-center text-ink2 text-sm">
          {i18n.t('popup.noResume')}
        </div>
      );
    }

    switch (section) {
      case 'basic':
        return (
          <BasicInfoSection
            data={activeResume.basic}
            onChange={(patch) => handleUpdate({ basic: patch })}
            flushPendingSave={flushPendingSave}
            refreshFromStorage={refreshActiveResume}
          />
        );
      case 'education':
        return (
          <EducationSection
            data={activeResume.education}
            onChange={(items) => handleUpdate({ education: items })}
          />
        );
      case 'work':
        return (
          <WorkSection
            data={activeResume.work}
            onChange={(items) => handleUpdate({ work: items })}
          />
        );
      case 'projects':
        return (
          <ProjectsSection
            data={activeResume.projects}
            onChange={(items) => handleUpdate({ projects: items })}
          />
        );
      case 'skills':
        return (
          <SkillsSection
            data={activeResume.skills}
            onChange={(patch) => handleUpdate({ skills: { ...activeResume.skills, ...patch } })}
          />
        );
      case 'jobPreference':
        return (
          <JobPreferenceSection
            data={activeResume.jobPreference}
            onChange={(patch) =>
              handleUpdate({ jobPreference: { ...activeResume.jobPreference, ...patch } })
            }
          />
        );
      case 'custom':
        return (
          <CustomFieldsSection
            data={activeResume.custom}
            onChange={(items) => handleUpdate({ custom: items })}
          />
        );
      default:
        return null;
    }
  }

  const closeImport = useCallback(() => setImportMode(null), []);
  const openImport = () => setImportMode(activeResume && countFields(activeResume).filled === 0 ? 'resume' : 'json');

  const showOnboarding =
    Boolean(activeResume && countFields(activeResume).filled === 0) &&
    PROFILE_SECTIONS.has(section);

  return (
    <I18nContext.Provider value={i18n}>
    <div className="min-h-screen bg-sunken text-ink flex">
      {/* Left Sticky Workspace Sidebar */}
      <aside className="w-64 shrink-0 border-e border-line bg-canvas flex flex-col sticky top-0 h-screen">
        {/* Brand + save status */}
        <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2 shrink-0">
          <div className="inline-flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-primary text-on-primary inline-flex items-center justify-center shadow-xs">
              <BoltIcon size={15} />
            </span>
            <span className="text-base font-bold tracking-tight text-ink">{i18n.t('app.name')}</span>
          </div>
          {saveStatus === 'saving' && (
            <span className="text-[11px] font-medium text-ink2">{i18n.t('status.saving')}</span>
          )}
          {saveStatus === 'saved' && (
            <span className="text-[11px] font-medium text-success">{i18n.t('status.saved')}</span>
          )}
        </div>

        {/* Profile switcher card */}
        <div className="px-3 pb-2.5 shrink-0">
          <ResumeSelector
            resumes={resumes}
            activeId={activeId}
            onSelect={handleSelectResume}
            onCreate={handleCreateResume}
            onDelete={handleDeleteResume}
            onRename={handleRenameResume}
            onExport={handleExport}
          />
        </div>

        {/* Prominent Import CTA */}
        <div className="px-3 pb-2 shrink-0">
          <button
            type="button"
            onClick={openImport}
            className="fp-focus w-full py-2 px-3 rounded-xl text-xs font-semibold bg-tint text-link hover:bg-primary hover:text-on-primary transition-colors inline-flex items-center justify-center gap-1.5"
          >
            <UploadIcon size={14} />
            {i18n.t('dashboard.importCta')}
          </button>
        </div>

        {/* Grouped Navigation */}
        <Sidebar active={section} onChange={setSection} resume={activeResume} className="flex-1" />
      </aside>

      {/* Main Scrollable Content Area */}
      <main className="flex-1 min-w-0">
        <div className="max-w-3xl mx-auto px-6 sm:px-10 py-8">
          {showOnboarding && (
            <div className="mb-6 rounded-xl border border-primary/25 bg-tint p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink">{i18n.t('dashboard.onboarding.title')}</div>
                <p className="mt-1 text-xs text-ink2 leading-relaxed">{i18n.t('dashboard.onboarding.desc')}</p>
              </div>
              <button
                type="button"
                onClick={() => setImportMode('resume')}
                className="fp-focus shrink-0 px-4 py-2 rounded-xl text-xs font-semibold bg-primary text-on-primary hover:bg-primary-hover transition-colors inline-flex items-center justify-center gap-1.5 shadow-xs"
              >
                <UploadIcon size={14} />
                {i18n.t('dashboard.importCta')}
              </button>
            </div>
          )}

          {SECTION_TITLES[section] && (
            <PageHeading
              title={i18n.t(SECTION_TITLES[section]!)}
              hint={section === 'custom' ? i18n.t('custom.description') : undefined}
            />
          )}

          <SectionErrorBoundary
            key={PROFILE_SECTIONS.has(section) ? activeId : null}
            resetKey={section}
            fallbackTitle={i18n.t('section.error.title')}
            fallbackHint={i18n.t('section.error.hint')}
            t={i18n.t}
            onExport={handleExport}
          >
            {renderContent()}
          </SectionErrorBoundary>
        </div>
      </main>

      {/* Import dialog */}
      {importMode && (
        <ImportDialog
          onClose={closeImport}
          onImported={syncResumes}
          defaultMode={importMode}
        />
      )}
    </div>
    </I18nContext.Provider>
  );
}
