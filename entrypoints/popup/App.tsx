import './style.css';
import React, { useEffect, useState } from 'react';
import type { Resume } from '@/lib/storage/types';
import {
  createResume,
  deleteResume,
  listResumes,
  resolveActiveResume,
  setActiveResumeId,
} from '@/lib/storage/resume-store';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { countFields } from '@/lib/storage/resume-utils';
import { getSettings, updateSettings } from '@/lib/storage/settings-store';
import { resolveSiteOverride, resolveSiteOverrideKey, safeHostname } from '@/lib/capture/domain-match';
import { groupReview, type FillSummary } from '@/lib/ui/fill-review';
import { STATUS_COLORS } from '@/lib/ui/field-status';
import { outcomeFrom, type Outcome } from '@/lib/ui/message-outcome';
import { sectionForResumePath } from '@/lib/ui/resume-section';
import { listFormEntries } from '@/lib/storage/candidate-store';
import { openDocumentReview } from '@/lib/import/document-transfer';
import { fileKind, importBackupFile, importErrorKey } from '@/lib/import/import-file';
import FillPreview from '@/components/popup/FillPreview';
import type { MappingSource } from '@/lib/engine/mapping-sources';
import type { PreviewRow, FillEdit } from '@/lib/engine/fill-plan';
import DropImportZone from '@/components/popup/DropImportZone';
import {
  STATUS_ICON,
  BoltIcon,
  BookmarkIcon,
  CheckIcon,
  EditIcon,
  GlobeIcon,
  LocateIcon,
  SettingsIcon,
  SlidersIcon,
  UndoIcon,
  UploadIcon,
} from '@/lib/ui/icons';

function openDashboard(hash?: string) {
  const url = chrome.runtime.getURL('/dashboard.html') + (hash ? '#' + hash : '');
  chrome.tabs.create({ url });
}

type PageState = 'connected' | 'needs-refresh' | 'unsupported';
type TabUrlKind = 'http' | 'unsupported' | 'unknown';

export function classifyTabUrl(url: string | undefined): TabUrlKind {
  if (!url) return 'unknown';
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'unsupported';
    const host = parsed.hostname.toLowerCase();
    if (host === 'chromewebstore.google.com' || host === 'addons.mozilla.org') return 'unsupported';
    if (host === 'chrome.google.com' && parsed.pathname.startsWith('/webstore')) return 'unsupported';
    if (host === 'microsoftedge.microsoft.com' && parsed.pathname.startsWith('/addons')) return 'unsupported';
    return 'http';
  } catch {
    return 'unsupported';
  }
}

interface SaveFeedback extends Outcome {
  canSyncProfile?: boolean;
  info?: boolean;
}

export default function App() {
  return <I18nProvider><Popup /></I18nProvider>;
}

function Popup() {
  const { t } = useI18n();
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [activeResume, setActiveResume] = useState<Resume | null>();
  const [hasAnswers, setHasAnswers] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [preview, setPreview] = useState<{
    tabId: number; token: string; rows: PreviewRow[]; host: string; error?: string;
    sources: Pick<MappingSource, 'id' | 'group' | 'label' | 'value'>[];
  } | null>(null);
  const [filling, setFilling] = useState(false);
  const [fillResult, setFillResult] = useState<FillSummary | null>(null);
  const [fillOutcome, setFillOutcome] = useState<Outcome | null>(null);
  const [saving, setSaving] = useState<'smart' | 'writeback' | null>(null);
  const [saveOutcome, setSaveOutcome] = useState<SaveFeedback | null>(null);
  const [disabledDomain, setDisabledDomain] = useState<string | null>(null);
  const [hasInputs, setHasInputs] = useState(false);
  const [fieldCount, setFieldCount] = useState(0);
  const [filledCount, setFilledCount] = useState(0);
  const [draftCount, setDraftCount] = useState(0);
  const [pageDirty, setPageDirty] = useState(false);
  const [visChecked, setVisChecked] = useState(false);
  const [pageState, setPageState] = useState<PageState>('connected');
  const [tabUrlKind, setTabUrlKind] = useState<TabUrlKind>('unknown');
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');

  const profileBusy = switching || filling || saving !== null || importing;

  useEffect(() => {
    async function init() {
      const [all, resolved, answers] = await Promise.all([
        listResumes(),
        resolveActiveResume(),
        listFormEntries(),
      ]);
      setHasAnswers(Object.keys(answers).length > 0);
      setResumes(all);
      setActiveResume(resolved);

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const urlKind = classifyTabUrl(tab?.url);
      setTabUrlKind(urlKind);
      setActiveTabId(tab?.id ?? null);

      if (urlKind === 'unsupported') {
        setPageState('unsupported');
        return;
      }

      const host = safeHostname(tab?.url ?? '');
      if (tab?.id != null) {
        const vis = await chrome.tabs
          .sendMessage(tab.id, { type: 'GET_VISIBILITY' })
          .catch(() => null);
        if (vis?.ok && vis.data) {
          setPageState('connected');
          if (vis.data.openPreview) void openPreview(tab.id);
          setVisChecked(true);
          setHasInputs(Boolean(vis.data.hasInputs));
          if (typeof vis.data.fieldCount === 'number') setFieldCount(vis.data.fieldCount);
          if (typeof vis.data.filledCount === 'number') setFilledCount(vis.data.filledCount);
          if (vis.data.hasDraft && typeof vis.data.draftCount === 'number') {
            setDraftCount(vis.data.draftCount);
          }
          if (typeof vis.data.isDirty === 'boolean') setPageDirty(vis.data.isDirty);
        } else if (urlKind === 'http') {
          setPageState('needs-refresh');
        }
      }
      if (host) {
        const s = await getSettings();
        if (resolveSiteOverride(host, s.siteOverrides) === 'never') setDisabledDomain(host);
      }
    }
    void init().catch(() => {
      setActiveResume((previous) => previous ?? null);
      setSaveOutcome({ text: t('section.error.title'), kind: 'error', retry: () => window.location.reload() });
    });
  }, []);

  async function handleRefreshTab() {
    if (activeTabId == null || refreshing) return;
    setRefreshing(true);
    try {
      await chrome.tabs.reload(activeTabId);
      window.close();
    } catch {
      setRefreshing(false);
    }
  }

  function handleConnectionFailure(fallbackRetry: () => void, target: 'fill' | 'save') {
    if (tabUrlKind === 'unsupported') {
      setFillOutcome(null);
      setSaveOutcome(null);
      setPageState('unsupported');
      return;
    }
    if (tabUrlKind === 'http') {
      setFillOutcome(null);
      setSaveOutcome(null);
      setPageState('needs-refresh');
      return;
    }
    const err: Outcome = { text: t('popup.fill.error'), kind: 'error', retry: fallbackRetry };
    if (target === 'fill') setFillOutcome(err);
    else setSaveOutcome(err);
  }

  async function handleSwitchResume(id: string) {
    if (profileBusy || id === activeResume?.meta.id) return;
    const next = resumes.find((r) => r.meta.id === id);
    if (!next) return;
    setSwitching(true);
    try {
      await setActiveResumeId(id);
      setActiveResume(next);
      setImportError('');
      setFillResult(null);
      setFillOutcome(null);
      setSaveOutcome(null);
    } catch {
      setSaveOutcome({ text: t('popup.save.error'), kind: 'error' });
    } finally {
      setSwitching(false);
    }
  }

  async function handleUndoDisable() {
    if (!disabledDomain) return;
    const s = await getSettings();
    const next = { ...s.siteOverrides };
    const key = resolveSiteOverrideKey(disabledDomain, next);
    if (key !== undefined) delete next[key];
    await updateSettings({ siteOverrides: next });
    setDisabledDomain(null);
  }

  async function handleImportFile(file: File) {
    if (profileBusy) return;
    setImporting(true);
    setImportError('');
    try {
      if (fileKind(file) === 'document') {
        await openDocumentReview(file);
        return;
      }
      await importBackupFile(file);
      const [all, resolved] = await Promise.all([listResumes(), resolveActiveResume()]);
      setResumes(all);
      setActiveResume(resolved);
    } catch (err) {
      setImportError(t(importErrorKey(err)));
    } finally {
      setImporting(false);
    }
  }

  useEffect(() => {
    if (!preview) return;
    const cancel = () => {
      void chrome.tabs.sendMessage(preview.tabId, { type: 'CANCEL_FILL', token: preview.token }).catch(() => {});
    };
    window.addEventListener('pagehide', cancel);
    return () => {
      window.removeEventListener('pagehide', cancel);
      cancel();
    };
  }, [preview?.token]);

  async function openPreview(tabId = activeTabId) {
    if (tabId == null || profileBusy) return;
    setFilling(true);
    setFillOutcome(null);
    setSaveOutcome(null);
    try {
      const res = await chrome.tabs.sendMessage(tabId, { type: 'PREVIEW_FILL' });
      if (!res?.ok || !Array.isArray(res.data?.rows)) throw new Error('No preview');
      setPreview({ tabId, ...res.data });
    } catch {
      setPreview(null);
      handleConnectionFailure(() => openPreview(tabId), 'fill');
    } finally {
      setFilling(false);
    }
  }

  async function forgetMapping(id: number): Promise<PreviewRow | null> {
    if (!preview || profileBusy) return null;
    setFilling(true);
    try {
      const res = await chrome.tabs.sendMessage(preview.tabId, {
        type: 'FORGET_MAPPING', token: preview.token, index: id,
      });
      if (!res?.ok || res.row?.id !== id) throw new Error('Missing field');
      setPreview({ ...preview, rows: preview.rows.map(row => row.id === id ? res.row : row) });
      return res.row;
    } catch {
      setPreview({ ...preview, error: t('mapping.forgetFailed') });
      return null;
    } finally {
      setFilling(false);
    }
  }

  async function applyPreview(edits: FillEdit[]) {
    if (!preview || profileBusy || !edits.length) return;
    setFilling(true);
    try {
      const res = await chrome.tabs.sendMessage(preview.tabId, {
        type: 'APPLY_FILL', token: preview.token, edits,
      });
      if (!res?.ok || !res.data) throw new Error('Invalid preview');
      setFillResult(res.data);
      if (res.mappings === 'failed') setSaveOutcome({ text: t('mapping.saveFailed'), kind: 'error' });
      else if (res.mappings > 0) setSaveOutcome({ text: t('mapping.success', { n: res.mappings }), kind: 'ok' });
      setPreview(null);
    } catch {
      setPreview({ ...preview, error: t('preview.stale') });
    } finally {
      setFilling(false);
    }
  }

  async function handleFill() {
    if (profileBusy) return;
    setFilling(true);
    setFillResult(null);
    setFillOutcome(null);
    setSaveOutcome(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) throw new Error('no tab');
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'TRIGGER_FILL' });
      if (!res?.ok || !res.data) throw new Error('no result');
      if (res.reviewNeeded) return await openPreview(tab.id);
      setFillResult(res.data as FillSummary);
      setDraftCount(0);
    } catch {
      handleConnectionFailure(handleFill, 'fill');
    } finally {
      setFilling(false);
    }
  }

  async function handleRestoreDraft() {
    if (profileBusy) return;
    setFilling(true);
    setFillOutcome(null);
    setSaveOutcome(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) throw new Error('no tab');
      const res = await chrome.tabs.sendMessage(tab.id, {
        type: 'TRIGGER_RESTORE_DRAFT',
        alsoFill: true,
      });
      if (!res?.ok) throw new Error('no result');
      setDraftCount(0);
      setSaveOutcome({ text: String(res.msg || ''), kind: 'ok' });
    } catch {
      handleConnectionFailure(handleRestoreDraft, 'fill');
    } finally {
      setFilling(false);
    }
  }

  async function handleLocate(index: number) {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id != null) {
        const response = await chrome.tabs.sendMessage(tab.id, { type: 'LOCATE_FIELD', index });
        if (response?.ok) window.close();
      }
    } catch {
      handleConnectionFailure(() => handleLocate(index), 'fill');
    }
  }

  async function handleRemember() {
    if (profileBusy) return;
    setSaving('smart');
    setSaveOutcome(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) throw new Error('no tab');
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'TRIGGER_SAVE', save: 'smart' });
      if (res?.reviewing) { window.close(); return; }
      if (res?.empty && typeof res.msg === 'string') {
        setSaveOutcome({ text: res.msg, kind: 'ok', info: true });
        return;
      }
      const outcome = outcomeFrom(res, t, 'popup.save.error');
      if (outcome && outcome.kind === 'error') {
        setSaveOutcome({ ...outcome, retry: handleRemember });
      } else if (outcome) {
        setHasAnswers(true);
        setPageDirty(false);
        setSaveOutcome({ ...outcome, canSyncProfile: Boolean(res?.canSyncProfile && activeResume) });
      }
    } catch {
      handleConnectionFailure(handleRemember, 'save');
    } finally {
      setSaving(null);
    }
  }

  async function handleSyncFromPage() {
    if (profileBusy) return;
    setSaving('writeback');
    setSaveOutcome(null);
    let createdId: string | null = null;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) throw new Error('no tab');
      let resumeId = activeResume?.meta.id ?? null;
      if (!resumeId) {
        const created = await createResume(t('resume.default'));
        createdId = created.meta.id;
        await setActiveResumeId(created.meta.id);
        resumeId = created.meta.id;
      }
      const res = await chrome.tabs.sendMessage(tab.id, {
        type: 'TRIGGER_SAVE',
        save: 'writeback',
        resumeId,
      });
      if (!res?.ok) {
        if (createdId) {
          await deleteResume(createdId);
          createdId = null;
        }
        const outcome = outcomeFrom(res, t, 'popup.save.error');
        setSaveOutcome(outcome ? { ...outcome, retry: handleSyncFromPage } : { text: t('popup.save.error'), kind: 'error', retry: handleSyncFromPage });
        return;
      }
      const [all, resolved] = await Promise.all([listResumes(), resolveActiveResume()]);
      setResumes(all);
      setActiveResume(resolved);
      setSaveOutcome(outcomeFrom(res, t, 'popup.save.error'));
    } catch {
      if (createdId) await deleteResume(createdId).catch(() => {});
      handleConnectionFailure(handleSyncFromPage, 'save');
    } finally {
      setSaving(null);
    }
  }

  async function handleSyncProfile() {
    const resumeId = activeResume?.meta.id;
    if (profileBusy || !resumeId) return;
    setSaving('writeback');
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) throw new Error('no tab');
      const res = await chrome.tabs.sendMessage(tab.id, {
        type: 'TRIGGER_SAVE',
        save: 'writeback',
        resumeId,
      });
      const outcome = outcomeFrom(res, t, 'popup.save.error');
      setSaveOutcome(outcome && outcome.kind === 'error' ? { ...outcome, retry: handleSyncProfile } : outcome);
    } catch {
      handleConnectionFailure(handleSyncProfile, 'save');
    } finally {
      setSaving(null);
    }
  }

  if (activeResume === undefined) return null;
  if (preview) return (
    <FillPreview
      key={preview.token}
      rows={preview.rows}
      sources={preview.sources}
      onForget={forgetMapping}
      host={preview.host}
      busy={profileBusy}
      error={preview.error}
      onCancel={() => setPreview(null)}
      onRefresh={() => openPreview(preview.tabId)}
      onApply={applyPreview}
    />
  );

  const stats = activeResume ? countFields(activeResume) : null;
  const isEmpty = !fillResult && !stats?.filled && !hasAnswers && !draftCount;
  const canRemember = pageState === 'connected' && filledCount > 0;
  const canSyncFromPage = canRemember && fieldCount > 0;
  const primaryAction = 'fp-focus w-full min-h-11 px-4 py-2 rounded-xl text-sm font-semibold transition-colors bg-primary hover:bg-primary-hover text-on-primary shadow-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-70 disabled:cursor-wait';
  const previewButton = (primary: boolean) => (
    <button
      type="button"
      onClick={() => openPreview()}
      disabled={profileBusy || activeTabId === null}
      className={primary ? primaryAction : 'fp-focus w-full inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold text-link hover:bg-tint disabled:opacity-60'}
    >
      <EditIcon size={15} />
      {t('preview.open')}
    </button>
  );
  const attention = fillResult ? fillResult.uncertain + fillResult.empty : 0;
  const resultTotal = fillResult ? fillResult.filled + fillResult.uncertain + fillResult.empty : 0;
  const attentionItems = fillResult?.attentionItems ?? [];
  const groups = groupReview(attentionItems);
  const firstMissingPath = attentionItems.find((item) => item.status === 'empty')?.resumePath ?? '';
  const showRememberInFooter = !isEmpty && pageState === 'connected';
  const rememberEmphasized = pageDirty || filledCount > 0;

  return (
    <>
      <div className="w-[300px] bg-canvas text-ink flex flex-col">
        <div className="px-3.5 py-2.5 border-b border-line flex items-center justify-between gap-2">
          {activeResume && (!isEmpty || resumes.length > 1) ? (
            resumes.length > 1 ? (
              <select
                aria-label={t('popup.switchProfile')}
                value={activeResume.meta.id}
                disabled={profileBusy}
                onChange={(e) => handleSwitchResume(e.target.value)}
                className="fp-focus min-w-0 flex-1 bg-transparent text-sm font-semibold text-ink truncate pe-1 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
              >
                {resumes.map((r) => (
                  <option key={r.meta.id} value={r.meta.id}>
                    {r.meta.name || t('resume.default')}
                  </option>
                ))}
              </select>
            ) : (
              <button
                type="button"
                onClick={() => openDashboard('basic')}
                className="fp-focus min-w-0 text-sm font-semibold text-ink truncate hover:text-link transition-colors text-start"
              >
                {activeResume.meta.name || t('resume.default')}
              </button>
            )
          ) : (
            <span className="inline-flex items-center gap-2 text-sm font-bold tracking-tight text-ink">
              <img src="/icon/48.png" width={22} height={22} alt="" />
              {t('app.name')}
            </span>
          )}

          {!isEmpty && (
            <button
              type="button"
              onClick={() => openDashboard('import')}
              aria-label={t('dashboard.import')}
              title={t('dashboard.import')}
              className="fp-focus ms-auto size-7 rounded-full inline-flex items-center justify-center text-ink2 hover:bg-fill shrink-0"
            >
              <UploadIcon size={16} />
            </button>
          )}
          <button
            type="button"
            onClick={() => openDashboard('rules')}
            aria-label={t('rules.title')}
            title={t('rules.title')}
            className="fp-focus size-7 rounded-full inline-flex items-center justify-center text-ink2 hover:bg-fill shrink-0"
          >
            <SlidersIcon size={16} />
          </button>
          <button
            type="button"
            onClick={() => openDashboard('settings')}
            aria-label={t('nav.settings')}
            title={t('nav.settings')}
            className="fp-focus w-7 h-7 rounded-full inline-flex items-center justify-center text-ink2 hover:text-ink hover:bg-fill transition-colors shrink-0"
          >
            <SettingsIcon size={15} />
          </button>
        </div>

        <div className="p-3.5">
          {isEmpty ? (
            <div className="flex flex-col gap-3 [overflow-wrap:anywhere]">
              <div>
                <h1 className="text-base font-semibold">{t('dashboard.onboarding.title')}</h1>
                <p className="mt-1 text-xs leading-relaxed text-ink2">{t('popup.hint.firstTime')}</p>
              </div>
              {canRemember && (
                <button
                  type="button"
                  onClick={handleRemember}
                  title={t('popup.remember.hint')}
                  disabled={profileBusy}
                  className={primaryAction}
                >
                  <BookmarkIcon size={15} />
                  <span>{saving === 'smart' ? t('status.saving') : t('popup.save.memory')}</span>
                  <span className="rounded-md bg-on-primary/20 px-1.5 text-xs tabular-nums">{filledCount}</span>
                </button>
              )}
              {hasInputs && previewButton(false)}
              {canSyncFromPage && (
                <button
                  type="button"
                  onClick={handleSyncFromPage}
                  disabled={profileBusy}
                  className="fp-focus text-xs font-medium text-link hover:underline"
                >
                  {saving === 'writeback' ? t('status.saving') : t('popup.syncFromPage')}
                </button>
              )}
              <button
                type="button"
                onClick={() => openDashboard('basic')}
                disabled={profileBusy}
                className={canRemember
                  ? 'fp-focus w-full py-2 rounded-lg text-xs font-semibold text-link hover:bg-tint transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-70 disabled:cursor-wait'
                  : primaryAction}
              >
                <EditIcon size={15} />
                <span>{t('popup.manualEntry')}</span>
              </button>
              <button
                type="button"
                className="fp-focus flex items-center justify-center gap-1.5 text-xs font-medium text-link hover:underline py-1"
                disabled={profileBusy}
                onClick={() => openDashboard('custom')}
              >
                <SlidersIcon size={14} />
                {t('custom.title')}
              </button>
              <DropImportZone
                variant="compact"
                loading={profileBusy}
                title={importing ? t('import.parsing') : t('popup.dropHint')}
                subtitle={t('popup.localOnly')}
                error={importError}
                onFile={(f) => { void handleImportFile(f); }}
              />
            </div>
          ) : pageState === 'unsupported' ? (
            <div className="rounded-xl border border-line bg-sunken/60 p-3.5 text-center">
              <div className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-fill text-ink2 mb-2">
                <GlobeIcon size={16} />
              </div>
              <div className="text-sm font-semibold text-ink">{t('popup.page.unsupported.title')}</div>
              <p className="mt-1 text-xs text-ink2 leading-relaxed">{t('popup.page.unsupported.desc')}</p>
              <button
                type="button"
                onClick={() => openDashboard()}
                className="fp-focus mt-3 w-full h-9 px-3 rounded-lg text-xs font-semibold bg-canvas border border-line text-ink hover:bg-fill transition-colors"
              >
                {t('popup.manage')}
              </button>
            </div>
          ) : pageState === 'needs-refresh' ? (
            <div className="rounded-xl border border-line bg-sunken/60 p-3.5">
              <div className="text-sm font-semibold text-ink">{t('popup.page.needsRefresh.title')}</div>
              <p className="mt-1 text-xs text-ink2 leading-relaxed">{t('popup.page.needsRefresh.desc')}</p>
              <button
                type="button"
                onClick={handleRefreshTab}
                disabled={refreshing || activeTabId == null}
                className="fp-focus mt-3 w-full h-10 px-4 rounded-xl text-sm font-semibold bg-primary hover:bg-primary-hover text-on-primary shadow-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-70"
              >
                <UndoIcon size={14} />
                <span>{t('popup.page.refresh')}</span>
              </button>
            </div>
          ) : fillResult ? (
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink tabular-nums">
                  {attention === 0 && fillResult.filled > 0 ? (
                    <>
                      <span className="text-success inline-flex"><CheckIcon size={15} /></span>
                      <span>{t('capsule.filledCount', { n: fillResult.filled })}</span>
                    </>
                  ) : resultTotal === 0 ? (
                    <span className="text-xs font-normal text-ink2">{t('popup.fill.none')}</span>
                  ) : (
                    <span>
                      {fillResult.filled}/{resultTotal} · {t('capsule.needsAttention', { n: attention })}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={handleFill}
                  disabled={profileBusy}
                  className="fp-focus px-2 py-1 rounded-lg text-xs font-medium text-link hover:bg-tint transition-colors max-w-1/2"
                >
                  {t('popup.refill')}
                </button>
              </div>

              {attentionItems.length > 0 && (
                <div className="mt-2.5 max-h-[226px] overflow-y-auto overscroll-contain scroll-pt-8 rounded-lg border border-line">
                  {groups.map(({ status, title, items }) => {
                    const Icon = STATUS_ICON[status];
                    return (
                      <section key={status}>
                        <h3 className="sticky top-0 flex items-center gap-1.5 bg-sunken px-2.5 py-1.5 text-xs font-semibold"
                          style={{ color: STATUS_COLORS[status] }}>
                          <Icon size={13} />
                          {t(title)}
                          <span className="ms-auto tabular-nums">{items.length}</span>
                        </h3>
                        {items.map((item) => (
                          <button
                            key={item.index}
                            type="button"
                            onClick={() => item.canLocate
                              ? handleLocate(item.index)
                              : openDashboard(sectionForResumePath(item.resumePath))}
                            title={item.canLocate ? t('bubble.locate') : t('popup.manage')}
                            className="w-full px-2.5 py-1.5 flex items-center gap-2 text-xs text-start text-ink hover:bg-tint focus-visible:bg-tint focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                          >
                            <bdi className="min-w-0 [overflow-wrap:anywhere]">
                              {item.label || item.resumePath || t('toolbar.field.unknown')}
                            </bdi>
                            {item.canLocate && (
                              <span className="ms-auto text-ink3 shrink-0 inline-flex"><LocateIcon size={12} /></span>
                            )}
                          </button>
                        ))}
                      </section>
                    );
                  })}
                </div>
              )}

              {previewButton(false)}
              {fillResult.empty > 0 && (
                <button
                  type="button"
                  onClick={() => openDashboard(sectionForResumePath(firstMissingPath))}
                  className="fp-focus mt-2.5 w-full py-1.5 rounded-lg text-xs font-medium text-link bg-tint hover:bg-fill transition-colors"
                >
                  {t('bubble.fix', { n: fillResult.empty })}
                </button>
              )}
            </div>
          ) : (
            <div>
              {draftCount > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={handleRestoreDraft}
                    disabled={profileBusy}
                    className={`fp-focus w-full h-11 px-4 rounded-xl text-sm font-semibold transition-colors
                      bg-primary hover:bg-primary-hover text-on-primary shadow-xs inline-flex items-center justify-center gap-1.5
                      ${profileBusy ? 'opacity-70 cursor-wait' : ''}`}
                  >
                    <UndoIcon size={15} />
                    {t('capsule.restoreDraft', { n: draftCount })}
                  </button>
                  <button
                    type="button"
                    onClick={handleFill}
                    disabled={profileBusy}
                    className="fp-focus mt-2 w-full py-1.5 rounded-lg text-xs font-medium text-ink2 hover:text-link hover:bg-sunken transition-colors"
                  >
                    {t('capsule.refill')}
                  </button>
                  {previewButton(false)}
                </>
              ) : (
                <>
                  {previewButton(true)}
                  <button
                    type="button"
                    onClick={handleFill}
                    disabled={profileBusy}
                    className="fp-focus mt-1.5 w-full py-2 rounded-lg text-xs font-medium text-ink2 hover:text-link hover:bg-sunken inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <BoltIcon size={14} />
                    {t('preview.quick')}
                  </button>
                  {visChecked && !saveOutcome && fieldCount === 0 && (!hasInputs || filledCount > 0) && (
                    <p className="mt-2 text-xs text-ink2 leading-relaxed">
                      {filledCount > 0
                        ? t('popup.state.canRemember', { n: filledCount })
                        : t('popup.state.noFields')}
                    </p>
                  )}
                </>
              )}

              {disabledDomain && (
                <div className="mt-2.5 px-2.5 py-1.5 rounded-lg bg-warn-bg border border-warn-line text-xs text-warning flex items-center justify-between gap-2">
                  <span className="truncate">{t('popup.siteDisabled')}</span>
                  <button
                    type="button"
                    onClick={handleUndoDisable}
                    className="fp-focus underline shrink-0 font-semibold hover:opacity-80"
                  >
                    {t('popup.siteDisabled.undo')}
                  </button>
                </div>
              )}
            </div>
          )}

          {fillOutcome && (
            <div
              className="mt-2.5 rounded-lg px-2.5 py-2 text-xs leading-snug bg-danger-bg border border-danger-line text-danger"
              role="alert"
            >
              <p>{fillOutcome.text}</p>
              {fillOutcome.retry && (
                <button
                  type="button"
                  onClick={fillOutcome.retry}
                  disabled={profileBusy}
                  className="fp-focus mt-1 font-semibold underline"
                >
                  {t('dialog.retry')}
                </button>
              )}
            </div>
          )}

          {saveOutcome && (
            <div
              className={`mt-2.5 rounded-lg px-2.5 py-2 text-xs leading-snug flex items-center justify-between gap-2 ${
                saveOutcome.kind === 'error'
                  ? 'bg-danger-bg border border-danger-line text-danger'
                  : 'bg-sunken border border-line text-ink2'
              }`}
              role={saveOutcome.kind === 'error' ? 'alert' : 'status'}
            >
              <span className="min-w-0">{saveOutcome.text}</span>
              {saveOutcome.kind === 'error' && saveOutcome.retry ? (
                <button
                  type="button"
                  onClick={saveOutcome.retry}
                  disabled={profileBusy}
                  className="fp-focus shrink-0 font-semibold text-link hover:underline"
                >
                  {t('dialog.retry')}
                </button>
              ) : saveOutcome.canSyncProfile ? (
                <button
                  type="button"
                  onClick={handleSyncProfile}
                  disabled={profileBusy}
                  className="fp-focus shrink-0 font-semibold text-link hover:underline"
                >
                  {t('capsule.syncProfile')}
                </button>
              ) : null}
            </div>
          )}
        </div>

        {!isEmpty && pageState !== 'unsupported' && (
          <div className="px-3.5 py-2 border-t border-line bg-sunken/50 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => openDashboard()}
              className="fp-focus py-1 px-1.5 -ms-1.5 rounded-lg text-xs font-medium text-ink2 hover:text-ink hover:bg-fill transition-colors"
            >
              {t('popup.manage')}
            </button>
            {showRememberInFooter && (
              <button
                type="button"
                onClick={handleRemember}
                disabled={profileBusy}
                title={t('popup.remember.hint')}
                className={`fp-focus py-1 px-1.5 -me-1.5 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1 disabled:opacity-50 ${
                  rememberEmphasized
                    ? 'text-link hover:bg-tint'
                    : 'text-ink2 hover:text-link hover:bg-tint'
                }`}
              >
                <BookmarkIcon size={12} />
                <span>
                  {saving === 'smart'
                    ? t('status.saving')
                    : filledCount > 0
                      ? `${t('capsule.remember')} · ${filledCount}`
                      : t('capsule.remember')}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
