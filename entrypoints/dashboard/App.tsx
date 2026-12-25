import './style.css';
import { GitHubIcon, PlusIcon, UploadIcon } from '@/lib/ui/icons';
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
import ResumeSelector from '@/components/popup/ResumeSelector';
import ImportDialog from '@/components/popup/ImportDialog';
import { countFields } from '@/lib/storage/resume-utils';
import SectionErrorBoundary from '@/components/popup/SectionErrorBoundary';
import { I18nContext, useI18nProvider } from '@/lib/i18n';
import { importBackupFile, importErrorKey } from '@/lib/import/import-file';
import DropImportZone from '@/components/popup/DropImportZone';

import BasicInfoSection from '@/components/popup/sections/BasicInfo';
import {
  EducationSection,
  JobPreferenceSection,
  ProjectsSection,
  SkillsSection,
  WorkSection,
} from '@/components/popup/sections/SchemaSections';
import CustomFieldsSection from '@/components/popup/sections/CustomFields';
import SettingsSection from '@/components/popup/sections/Settings';
import SavedPagesSection from '@/components/popup/sections/SavedPages';

type TopTab = 'profile' | 'memory' | 'settings';
type OptionalSection = 'projects' | 'skills' | 'jobPreference' | 'custom';

const REPO_URL = 'https://github.com/rockbenben/form-pilot';

const PROFILE_ANCHORS = new Set([
  'basic', 'education', 'work', 'projects', 'skills', 'jobPreference', 'custom',
]);

function resolveTabFromHash(rawHash: string): { tab: TopTab; anchor?: string; openImport?: boolean } {
  if (rawHash === 'import') return { tab: 'profile', openImport: true };
  if (rawHash === 'settings') return { tab: 'settings' };
  if (rawHash === 'savedPages' || rawHash === 'memory') return { tab: 'memory' };
  if (PROFILE_ANCHORS.has(rawHash)) return { tab: 'profile', anchor: rawHash };
  return { tab: 'profile' };
}

export default function App() {
  const i18n = useI18nProvider();
  const { t } = i18n;
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tab, setTab] = useState<TopTab>('profile');
  const [importOpen, setImportOpen] = useState(false);
  const [openedOptional, setOpenedOptional] = useState<Set<OptionalSection>>(new Set());
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [inlineImporting, setInlineImporting] = useState(false);
  const [inlineImportErr, setInlineImportErr] = useState('');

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

  const focusAnchor = useCallback((anchor?: string) => {
    if (!anchor) return;
    if (anchor === 'projects' || anchor === 'skills' || anchor === 'jobPreference' || anchor === 'custom') {
      setOpenedOptional((prev) => new Set(prev).add(anchor));
    }
    setTimeout(() => {
      const el = document.getElementById(`section-${anchor}`);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 40);
  }, []);

  useEffect(() => {
    const parsed = resolveTabFromHash(window.location.hash.slice(1));
    setTab(parsed.tab);
    if (parsed.openImport) {
      setImportOpen(true);
      window.history.replaceState(null, '', '#profile');
    } else if (parsed.anchor) {
      focusAnchor(parsed.anchor);
    }
  }, [focusAnchor]);

  const didSyncHash = useRef(false);
  useEffect(() => {
    if (!didSyncHash.current) {
      didSyncHash.current = true;
      return;
    }
    if (typeof window === 'undefined') return;
    const nextHash = tab === 'memory' ? 'savedPages' : tab;
    if (window.location.hash.slice(1) !== nextHash) {
      window.history.replaceState(null, '', `#${nextHash}`);
    }
  }, [tab]);

  useEffect(() => {
    function onHashChange() {
      const parsed = resolveTabFromHash(window.location.hash.slice(1));
      setTab(parsed.tab);
      if (parsed.openImport) setImportOpen(true);
      if (parsed.anchor) focusAnchor(parsed.anchor);
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [focusAnchor]);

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

  const handleInlineImport = async (file: File) => {
    setInlineImporting(true);
    setInlineImportErr('');
    try {
      await importBackupFile(file);
      await syncResumes();
    } catch (err) {
      setInlineImportErr(t(importErrorKey(err)));
    } finally {
      setInlineImporting(false);
    }
  };

  const isEmptyProfile = Boolean(activeResume && countFields(activeResume).filled === 0);

  const hasProjects = Boolean(activeResume && activeResume.projects.length > 0);
  const hasSkills = Boolean(
    activeResume && (
      activeResume.skills.languages.length > 0 ||
      activeResume.skills.tools.length > 0 ||
      activeResume.skills.certificates.length > 0
    ),
  );
  const hasJobPref = Boolean(
    activeResume && (
      activeResume.jobPreference.positions.length > 0 ||
      activeResume.jobPreference.industries.length > 0 ||
      (activeResume.jobPreference.salaryRange ?? '').trim() ||
      (activeResume.jobPreference.jobType ?? '').trim() ||
      (activeResume.jobPreference.availableDate ?? '').trim()
    ),
  );
  const hasCustom = Boolean(activeResume && activeResume.custom.length > 0);

  const showProjects = hasProjects || openedOptional.has('projects');
  const showSkills = hasSkills || openedOptional.has('skills');
  const showJobPref = hasJobPref || openedOptional.has('jobPreference');
  const showCustom = hasCustom || openedOptional.has('custom');

  const collapsedOptionals: Array<{ id: OptionalSection; label: string }> = [
    ...(!showProjects ? [{ id: 'projects' as const, label: t('projects.title') }] : []),
    ...(!showSkills ? [{ id: 'skills' as const, label: t('skills.title') }] : []),
    ...(!showJobPref ? [{ id: 'jobPreference' as const, label: t('jobPref.title') }] : []),
    ...(!showCustom ? [{ id: 'custom' as const, label: t('custom.title') }] : []),
  ];

  const TOP_TABS: Array<{ id: TopTab; label: string }> = [
    { id: 'profile', label: t('dashboard.tab.profile') },
    { id: 'memory', label: t('dashboard.tab.memory') },
    { id: 'settings', label: t('nav.settings') },
  ];

  return (
    <I18nContext.Provider value={i18n}>
      <div className="min-h-screen bg-sunken text-ink flex flex-col">
        <header className="sticky top-0 z-20 h-14 border-b border-line bg-canvas/95 backdrop-blur">
          <div className="max-w-4xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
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

            <nav role="tablist" className="inline-flex rounded-xl bg-fill p-1 gap-0.5 shrink-0">
              {TOP_TABS.map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(item.id)}
                    className={`fp-focus px-3.5 py-1.5 rounded-lg text-xs transition-all ${
                      active ? 'bg-canvas text-ink font-semibold shadow-xs' : 'text-ink2 hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2.5 shrink-0">
              {saveStatus !== 'idle' && (
                <span className={`hidden sm:inline text-xs font-medium ${saveStatus === 'saved' ? 'text-success' : 'text-ink3'}`}>
                  {saveStatus === 'saving' ? t('status.saving') : t('status.saved')}
                </span>
              )}
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="fp-focus h-8 px-3 rounded-full text-xs font-semibold bg-primary text-on-primary hover:bg-primary-hover transition-colors inline-flex items-center gap-1.5 shadow-xs"
              >
                <UploadIcon size={13} />
                <span>{t('dashboard.import')}</span>
              </button>
              <a
                href={REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t('dashboard.github')}
                title={t('dashboard.github')}
                className="fp-focus w-8 h-8 rounded-full inline-flex items-center justify-center text-ink2 hover:text-ink hover:bg-fill transition-colors"
              >
                <GitHubIcon size={16} />
              </a>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full">
          <div className="max-w-3xl mx-auto px-4 sm:px-8 py-7">
            <SectionErrorBoundary
              key={tab === 'profile' ? activeId : tab}
              resetKey={tab}
              fallbackTitle={t('section.error.title')}
              fallbackHint={t('section.error.hint')}
              t={t}
              onExport={handleExport}
            >
              {tab === 'settings' ? (
                <SettingsSection />
              ) : tab === 'memory' ? (
                <SavedPagesSection />
              ) : !activeResume ? (
                <div className="fp-card p-8 flex items-center justify-center text-ink2 text-sm">
                  {t('popup.noResume')}
                </div>
              ) : (
                <div className="space-y-6">
                  {isEmptyProfile && (
                    <DropImportZone
                      variant="inline"
                      loading={inlineImporting}
                      title={inlineImporting ? t('import.parsing') : t('dashboard.onboarding.title')}
                      subtitle={t('dashboard.onboarding.desc')}
                      error={inlineImportErr}
                      onFile={(f) => { void handleInlineImport(f); }}
                    />
                  )}

                  <section id="section-basic" className="scroll-mt-20">
                    <h2 className="text-xs font-semibold text-ink2 uppercase tracking-wider mb-2.5 px-1">
                      {t('dashboard.section.essential')}
                    </h2>
                    <BasicInfoSection
                      data={activeResume.basic}
                      onChange={(patch) => handleUpdate({ basic: patch })}
                      flushPendingSave={flushPendingSave}
                      refreshFromStorage={refreshActiveResume}
                    />
                  </section>

                  <section id="section-education" className="scroll-mt-20">
                    <h2 className="text-xs font-semibold text-ink2 uppercase tracking-wider mb-2.5 px-1">
                      {t('education.title')}
                    </h2>
                    <EducationSection
                      data={activeResume.education}
                      onChange={(items) => handleUpdate({ education: items })}
                    />
                  </section>

                  <section id="section-work" className="scroll-mt-20">
                    <h2 className="text-xs font-semibold text-ink2 uppercase tracking-wider mb-2.5 px-1">
                      {t('work.title')}
                    </h2>
                    <WorkSection
                      data={activeResume.work}
                      onChange={(items) => handleUpdate({ work: items })}
                    />
                  </section>

                  {showProjects && (
                    <section id="section-projects" className="scroll-mt-20">
                      <h2 className="text-xs font-semibold text-ink2 uppercase tracking-wider mb-2.5 px-1">
                        {t('projects.title')}
                      </h2>
                      <ProjectsSection
                        data={activeResume.projects}
                        onChange={(items) => handleUpdate({ projects: items })}
                      />
                    </section>
                  )}

                  {showSkills && (
                    <section id="section-skills" className="scroll-mt-20">
                      <h2 className="text-xs font-semibold text-ink2 uppercase tracking-wider mb-2.5 px-1">
                        {t('skills.title')}
                      </h2>
                      <SkillsSection
                        data={activeResume.skills}
                        onChange={(patch) => handleUpdate({ skills: { ...activeResume.skills, ...patch } })}
                      />
                    </section>
                  )}

                  {showJobPref && (
                    <section id="section-jobPreference" className="scroll-mt-20">
                      <h2 className="text-xs font-semibold text-ink2 uppercase tracking-wider mb-2.5 px-1">
                        {t('jobPref.title')}
                      </h2>
                      <JobPreferenceSection
                        data={activeResume.jobPreference}
                        onChange={(patch) =>
                          handleUpdate({ jobPreference: { ...activeResume.jobPreference, ...patch } })
                        }
                      />
                    </section>
                  )}

                  {showCustom && (
                    <section id="section-custom" className="scroll-mt-20">
                      <h2 className="text-xs font-semibold text-ink2 uppercase tracking-wider mb-2.5 px-1">
                        {t('custom.title')}
                      </h2>
                      <CustomFieldsSection
                        data={activeResume.custom}
                        onChange={(items) => handleUpdate({ custom: items })}
                      />
                    </section>
                  )}

                  {collapsedOptionals.length > 0 && (
                    <div className="pt-2 flex flex-wrap items-center gap-2">
                      {collapsedOptionals.map((sec) => (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => setOpenedOptional((prev) => new Set(prev).add(sec.id))}
                          className="fp-focus px-3.5 py-2 rounded-xl border border-dashed border-line bg-canvas text-xs font-medium text-ink2 hover:border-primary hover:text-link hover:bg-tint/40 transition-colors inline-flex items-center gap-1.5"
                        >
                          <PlusIcon size={13} />
                          <span>{sec.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </SectionErrorBoundary>
          </div>
        </main>

        {importOpen && (
          <ImportDialog
            onClose={() => setImportOpen(false)}
            onImported={syncResumes}
          />
        )}
      </div>
    </I18nContext.Provider>
  );
}
