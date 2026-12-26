import './style.css';
import { CheckIcon, GitHubIcon, SaveIcon, UploadIcon, WarnIcon } from '@/lib/ui/icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Resume, ResumePatch } from '@/lib/storage/types';
import {
  createResume,
  deleteResume,
  exportResume,
  importResume,
  getActiveResumeId,
  KEY_ACTIVE_RESUME_ID,
  KEY_RESUMES,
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
import { receiveDocument, TRANSFER_PREFIX } from '@/lib/import/document-transfer';
import { importBackupFile, importErrorKey } from '@/lib/import/import-file';
import SectionErrorBoundary from '@/components/popup/SectionErrorBoundary';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { PROFILE_SECTIONS } from '@/lib/ui/resume-section';
import MappingRules from './MappingRules';
import ProfileEditor from './ProfileEditor';
import SettingsSection from '@/components/popup/sections/Settings';
import SavedPagesSection from '@/components/popup/sections/SavedPages';

type TopTab = 'profile' | 'memory' | 'rules' | 'settings';
const REPO_URL = 'https://github.com/rockbenben/form-pilot';

function resolveTabFromHash(rawHash: string): { tab: TopTab; anchor?: string; openImport?: boolean } {
  if (rawHash === 'import') return { tab: 'profile', openImport: true };
  if (rawHash === 'rules' || rawHash === 'autofill') return { tab: 'rules' };
  if (rawHash === 'settings') return { tab: 'settings' };
  if (rawHash === 'savedPages' || rawHash === 'memory') return { tab: 'memory' };
  if (PROFILE_SECTIONS.has(rawHash)) return { tab: 'profile', anchor: rawHash };
  return { tab: 'profile' };
}

export default function App() {
  return <I18nProvider><Dashboard /></I18nProvider>;
}

function Dashboard() {
  const { t } = useI18n();
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tab, setTab] = useState<TopTab>('profile');
  const [incoming] = useState(() => window.location.hash.startsWith(TRANSFER_PREFIX)
    ? window.location.hash.slice(TRANSFER_PREFIX.length) : '');
  const [startedWithImport] = useState(() => Boolean(incoming) || window.location.hash === '#import');
  const [importOpen, setImportOpen] = useState(startedWithImport);
  const [importFile, setImportFile] = useState<File>();
  const [empty, setEmpty] = useState(false);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [importNonce, setImportNonce] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);

  const pendingRef = useRef<{ id: string; patch: ResumePatch } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saveInFlightRef = useRef<Promise<void> | null>(null);
  const loadRevisionRef = useRef(0);

  const contactWrites = useRef<Array<() => Promise<unknown>>>([]);

  const flushPendingSave = useCallback(async (contactWrite?: () => Promise<unknown>) => {
    if (contactWrite) contactWrites.current.push(contactWrite);
    while (pendingRef.current || contactWrites.current.length) {
      clearTimeout(timerRef.current);
      setSaveStatus('saving');
      const pending = pendingRef.current;
      saveInFlightRef.current ??= (async () => {
        try {
          if (pending) {
            await updateResume(pending.id, pending.patch);
            if (pendingRef.current === pending) pendingRef.current = null;
          } else {
            await contactWrites.current[0]();
            contactWrites.current.shift();
          }
          if (!pendingRef.current && !contactWrites.current.length) setSaveStatus('saved');
        } catch (err) {
          if (!(err instanceof ResumeNotFoundError)) {
            setSaveStatus('error');
            throw err;
          }
          if (pending && pendingRef.current?.id === pending.id) pendingRef.current = null;
          if (!pending) contactWrites.current.shift();
          setSaveStatus('idle');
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
        if (pendingRef.current || contactWrites.current.length) continue;
        setResumes(all);
        setActiveId(all.find((r) => r.meta.id === storedActiveId)?.meta.id ?? all[0]?.meta.id ?? null);
        return;
      }
    } catch (err) {
      console.error('Profile sync failed:', err);
    }
  }, [flushPendingSave]);

  const activeResume = resumes.find((r) => r.meta.id === activeId) ?? null;

  useEffect(() => {
    if (!incoming) return;
    window.history.replaceState(null, '', '#profile');
    return receiveDocument(incoming, setImportFile);
  }, [incoming]);

  useEffect(() => {
    function onHashChange() {
      const parsed = resolveTabFromHash(window.location.hash.slice(1));
      setTab(parsed.tab);
      setAnchor(parsed.anchor ?? null);
      if (parsed.openImport) {
        setImportOpen(true);
        window.history.replaceState(null, '', '#profile');
      }
    }
    onHashChange();
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  function selectTab(next: TopTab) {
    setAnchor(null);
    setTab(next);
    window.history.replaceState(null, '', next === 'memory' ? '#savedPages' : `#${next}`);
    document.documentElement.scrollTop = 0;
  }

  const saveNow = useCallback(() => {
    if (contactWrites.current.length) {
      void syncResumes();
      return;
    }
    if (!pendingRef.current) return;
    void flushPendingSave().catch((err) => console.error('Profile save failed:', err));
  }, [flushPendingSave, syncResumes]);

  useEffect(() => {
    if (!pendingRef.current && !contactWrites.current.length) setSaveStatus('idle');
  }, [activeId]);

  useEffect(() => {
    function onVisibilityChange() {
      if (document.hidden) saveNow();
    }
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && !event.isComposing) {
        event.preventDefault();
        const input = document.activeElement;
        if (input instanceof HTMLInputElement && input.closest('#section-basic') && input.inputMode) input.blur();
        saveNow();
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', saveNow);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timerRef.current);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', saveNow);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [saveNow]);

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
      if (all.length === 0 && (startedWithImport || ['#rules', '#autofill'].includes(window.location.hash))) {
        setEmpty(true);
      } else if (all.length === 0) {
        const created = await createResume(t('resume.default'));
        if (revision !== loadRevisionRef.current) return;
        setResumes([created]);
        setActiveId(created.meta.id);
        await setActiveResumeId(created.meta.id);
      } else {
        setResumes(all);
        setActiveId(all.find((r) => r.meta.id === storedActiveId)?.meta.id ?? all[0].meta.id);
      }
    }
    void init().catch(() => {
      if (revision === loadRevisionRef.current) setLoadFailed(true);
    });
    return () => {
      chrome.storage.onChanged.removeListener(onStorageChanged);
      loadRevisionRef.current++;
    };
  }, [syncResumes]);

  // Keep the source picker current when another tab edits this profile.
  useEffect(() => {
    if (tab !== 'rules') return;
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && KEY_RESUMES in changes && !(KEY_ACTIVE_RESUME_ID in changes)) void syncResumes();
    };
    chrome.storage.onChanged.addListener(changed);
    return () => chrome.storage.onChanged.removeListener(changed);
  }, [tab, syncResumes]);

  const saveBeforeSwitch = useCallback(async () => {
    try {
      await flushPendingSave();
      return true;
    } catch {
      return false;
    }
  }, [flushPendingSave]);

  const handleSelectResume = useCallback(async (id: string) => {
    if (!await saveBeforeSwitch()) return;
    setActiveId(id);
    await setActiveResumeId(id);
  }, [saveBeforeSwitch]);

  const handleCreateResume = useCallback(async () => {
    if (!await saveBeforeSwitch()) return;
    const name = resumes.length ? `${t('resume.default')} ${resumes.length + 1}` : t('resume.default');
    const created = await createResume(name);
    setResumes((prev) => [...prev, created]);
    setActiveId(created.meta.id);
    await setActiveResumeId(created.meta.id);
  }, [saveBeforeSwitch, resumes.length, t]);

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
      timerRef.current = setTimeout(saveNow, 500);
    },
    [activeId, saveNow],
  );

  const handleDeleteResume = useCallback(async (id: string) => {
    if (!await saveBeforeSwitch()) return;
    await deleteResume(id);
    const [remaining, nextActive] = await Promise.all([listResumes(), getActiveResumeId()]);
    setResumes(remaining);
    setActiveId(nextActive);
  }, [saveBeforeSwitch]);

  const handleRenameResume = useCallback(async (id: string, newName: string) => {
    if (!await saveBeforeSwitch()) return;
    try {
      const updated = await renameResume(id, newName);
      setResumes((prev) => prev.map((r) => (r.meta.id === id ? updated : r)));
    } catch (err) {
      console.error('Rename failed:', err);
    }
  }, [saveBeforeSwitch]);

  const handleExport = useCallback(async () => {
    if (!activeId) return;
    try {
      await flushPendingSave();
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
  }, [activeId, resumes, flushPendingSave]);

  async function handleImport(source: File | Resume): Promise<string | null> {
    if (!await saveBeforeSwitch()) return t('status.saveFailed');
    try {
      if (source instanceof File) {
        await importBackupFile(source);
      } else {
        await importResume(JSON.stringify({
          ...source,
          meta: { ...source.meta, name: source.meta.name.trim() },
        }));
      }
    } catch (err) {
      return source instanceof File ? t(importErrorKey(err)) : t('status.saveFailed');
    }
    await syncResumes();
    setImportNonce((n) => n + 1);
    selectTab('profile');
    return null;
  }

  const saveIndicator = saveStatus === 'error' ? (
    <button
      type="button"
      onClick={() => void syncResumes()}
      className="fp-focus flex items-center gap-1.5 rounded text-xs font-medium text-danger"
    >
      <WarnIcon size={15} />
      <span role="alert">{t('status.saveFailed')}</span>
      <span className="underline">{t('dialog.retry')}</span>
    </button>
  ) : (
    <span role="status" className={`flex items-center gap-1.5 text-xs ${saveStatus === 'saved' ? 'text-success' : 'text-ink2'}`}>
      {saveStatus === 'saved' ? <CheckIcon size={15} /> : <SaveIcon size={15} />}
      {saveStatus === 'saving' ? t('status.saving') : saveStatus === 'saved' ? t('status.saved') : t('dashboard.autosave')}
    </span>
  );

  const TOP_TABS: Array<{ id: TopTab; label: string }> = [
    { id: 'profile', label: t('dashboard.tab.profile') },
    { id: 'memory', label: t('dashboard.tab.memory') },
    { id: 'rules', label: t('rules.tab') },
    { id: 'settings', label: t('nav.settings') },
  ];

  return (
    <>
      <div className="min-h-screen bg-sunken text-ink flex flex-col">
        <header className="sticky top-0 z-20 border-b border-line bg-canvas/95 backdrop-blur">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 grid grid-cols-[1fr_auto] md:grid-cols-[1fr_auto_1fr] items-center gap-x-3 h-[103px] md:h-[55px]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="hidden sm:flex items-center gap-2 shrink-0">
                <img src="/icon/48.png" alt="" width="26" height="26" />
                <span className="hidden lg:block text-base font-semibold tracking-tight">{t('app.name')}</span>
              </div>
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

            <nav role="tablist" className="row-start-2 col-span-2 md:row-start-1 md:col-start-2 md:col-span-1 flex rounded-xl bg-fill p-1 gap-0.5">
              {TOP_TABS.map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => selectTab(item.id)}
                    className={`fp-focus flex-1 md:flex-none px-1.5 sm:px-3.5 py-1.5 rounded-lg text-xs transition-all ${
                      active ? 'bg-canvas text-ink font-semibold shadow-xs' : 'text-ink2 hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-2.5 justify-self-end">
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="fp-focus h-8 px-3 rounded-lg text-xs font-semibold bg-primary text-on-primary hover:bg-primary-hover transition-colors inline-flex items-center gap-1.5 shadow-xs"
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
          <div className={`mx-auto px-4 sm:px-6 py-5 lg:py-6 ${tab === 'profile' || tab === 'rules' ? 'max-w-3xl lg:max-w-5xl' : 'max-w-3xl'}`}>
            {tab !== 'profile' && saveStatus === 'error' && <div className="mb-4">{saveIndicator}</div>}
            <SectionErrorBoundary
              key={`${tab === 'profile' ? activeId : tab}-${importNonce}`}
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
              ) : tab === 'rules' ? (
                <MappingRules key={activeId} resume={activeResume} onExport={handleExport} />
              ) : !activeResume ? (
                <div className="fp-card p-8 flex items-center justify-center text-ink2 text-sm">
                  {empty ? (
                    <button type="button" onClick={handleCreateResume} className="fp-focus text-link font-semibold">
                      {t('popup.manualEntry')}
                    </button>
                  ) : loadFailed ? (
                    <button
                      type="button"
                      className="fp-focus text-danger inline-flex gap-2"
                      onClick={() => window.location.reload()}
                    >
                      {t('section.error.title')}
                      <span className="underline">{t('dialog.retry')}</span>
                    </button>
                  ) : t('settings.loading')}
                </div>
              ) : (
                <ProfileEditor
                  resume={activeResume}
                  anchor={anchor}
                  onNavigate={setAnchor}
                  onUpdate={handleUpdate}
                  flushPendingSave={flushPendingSave}
                  refreshFromStorage={syncResumes}
                  onImport={(file) => {
                    setImportFile(file);
                    setImportOpen(true);
                  }}
                  saveIndicator={saveIndicator}
                />
              )}
            </SectionErrorBoundary>
          </div>
        </main>

        {importOpen && (
          <ImportDialog
            initialFile={importFile}
            onClose={() => {
              setImportOpen(false);
              setImportFile(undefined);
            }}
            onImport={handleImport}
          />
        )}
      </div>
    </>
  );
}
