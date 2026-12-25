import './style.css';
import React, { useEffect, useState } from 'react';
import type { Resume } from '@/lib/storage/types';
import {
  listResumes,
  resolveActiveResume,
  setActiveResumeId,
} from '@/lib/storage/resume-store';
import { I18nContext, useI18nProvider } from '@/lib/i18n';
import { countFields } from '@/lib/storage/resume-utils';
import { getSettings, updateSettings } from '@/lib/storage/settings-store';
import { resolveSiteOverride, resolveSiteOverrideKey, safeHostname } from '@/lib/capture/domain-match';
import { STATUS_COLORS } from '@/lib/ui/field-status';
import { outcomeFrom, type Outcome } from '@/lib/ui/message-outcome';
import { sectionForResumePath } from '@/lib/ui/resume-section';
import { importBackupFile, importErrorKey } from '@/lib/import/import-file';
import DropImportZone from '@/components/popup/DropImportZone';
import {
  STATUS_ICON,
  BoltIcon,
  BookmarkIcon,
  CheckIcon,
  LocateIcon,
  SettingsIcon,
  UndoIcon,
} from '@/lib/ui/icons';

function openDashboard(hash?: string) {
  const url = chrome.runtime.getURL('/dashboard.html') + (hash ? '#' + hash : '');
  chrome.tabs.create({ url });
}

interface AttentionItem {
  index: number;
  label: string;
  status: 'uncertain' | 'empty';
  resumePath: string;
  canLocate: boolean;
}

interface FillSummary {
  filled: number;
  uncertain: number;
  empty: number;
  unrecognized: number;
  attentionItems?: AttentionItem[];
}

interface SaveFeedback extends Outcome {
  canSyncProfile?: boolean;
}

export default function App() {
  const i18n = useI18nProvider();
  const { t } = i18n;
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [activeResume, setActiveResume] = useState<Resume | null>(null);
  const [switching, setSwitching] = useState(false);
  const [filling, setFilling] = useState(false);
  const [fillResult, setFillResult] = useState<FillSummary | null>(null);
  const [fillOutcome, setFillOutcome] = useState<Outcome | null>(null);
  const [saving, setSaving] = useState<'smart' | 'writeback' | null>(null);
  const [saveOutcome, setSaveOutcome] = useState<SaveFeedback | null>(null);
  const [disabledDomain, setDisabledDomain] = useState<string | null>(null);
  const [fieldCount, setFieldCount] = useState(0);
  const [draftCount, setDraftCount] = useState(0);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');

  const profileBusy = switching || filling || saving === 'writeback';

  useEffect(() => {
    async function init() {
      const [all, resolved] = await Promise.all([
        listResumes(),
        resolveActiveResume(),
      ]);
      setResumes(all);
      setActiveResume(resolved);

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const host = safeHostname(tab?.url ?? '');
      if (tab?.id != null) {
        const vis = await chrome.tabs
          .sendMessage(tab.id, { type: 'GET_VISIBILITY' })
          .catch(() => null);
        if (vis?.ok && vis.data) {
          if (typeof vis.data.fieldCount === 'number') setFieldCount(vis.data.fieldCount);
          if (vis.data.hasDraft && typeof vis.data.draftCount === 'number') {
            setDraftCount(vis.data.draftCount);
          }
        }
      }
      if (host) {
        const s = await getSettings();
        if (resolveSiteOverride(host, s.siteOverrides) === 'never') setDisabledDomain(host);
      }
    }
    init();
  }, []);

  async function handleSwitchResume(id: string) {
    if (profileBusy || id === activeResume?.meta.id) return;
    const next = resumes.find((r) => r.meta.id === id);
    if (!next) return;
    setSwitching(true);
    try {
      await setActiveResumeId(id);
      setActiveResume(next);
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
    setImporting(true);
    setImportError('');
    try {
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
      setFillResult(res.data as FillSummary);
      setDraftCount(0);
    } catch {
      setFillOutcome({ text: t('popup.fill.error'), kind: 'error', retry: handleFill });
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
      setFillOutcome({ text: t('popup.fill.error'), kind: 'error', retry: handleRestoreDraft });
    } finally {
      setFilling(false);
    }
  }

  async function handleLocate(index: number) {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id != null) {
        await chrome.tabs.sendMessage(tab.id, { type: 'LOCATE_FIELD', index });
      }
    } catch { /* ignore */ }
  }

  async function handleRemember() {
    if (saving || profileBusy) return;
    setSaving('smart');
    setSaveOutcome(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) throw new Error('no tab');
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'TRIGGER_SAVE', save: 'smart' });
      const outcome = outcomeFrom(res, t, 'popup.save.error');
      if (outcome && outcome.kind === 'error') {
        setSaveOutcome({ ...outcome, retry: handleRemember });
      } else if (outcome) {
        setSaveOutcome({ ...outcome, canSyncProfile: Boolean(res?.canSyncProfile && activeResume) });
      }
    } catch {
      setSaveOutcome({ text: t('popup.fill.error'), kind: 'error', retry: handleRemember });
    } finally {
      setSaving(null);
    }
  }

  async function handleSyncProfile() {
    const resumeId = activeResume?.meta.id;
    if (saving || profileBusy || !resumeId) return;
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
      setSaveOutcome({ text: t('popup.fill.error'), kind: 'error', retry: handleSyncProfile });
    } finally {
      setSaving(null);
    }
  }

  const stats = activeResume ? countFields(activeResume) : null;
  const isEmpty = !stats || stats.filled === 0;
  const attention = fillResult ? fillResult.uncertain + fillResult.empty : 0;
  const resultTotal = fillResult ? fillResult.filled + fillResult.uncertain + fillResult.empty : 0;
  const attentionItems = fillResult?.attentionItems ?? [];
  const firstMissingPath = attentionItems.find((i) => i.status === 'empty')?.resumePath ?? '';

  return (
    <I18nContext.Provider value={i18n}>
      <div className="w-[300px] bg-canvas text-ink flex flex-col">
        <div className="px-3.5 py-2.5 border-b border-line flex items-center justify-between gap-2">
          {!isEmpty && activeResume ? (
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
            <span className="text-sm font-bold tracking-tight text-ink">{t('app.name')}</span>
          )}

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
            <>
              <DropImportZone
                variant="compact"
                loading={importing}
                title={importing ? t('import.parsing') : t('popup.dropHint')}
                subtitle={t('popup.localOnly')}
                error={importError}
                onFile={(f) => { void handleImportFile(f); }}
              />
              <button
                type="button"
                onClick={() => openDashboard('basic')}
                className="fp-focus mt-3 w-full py-1.5 rounded-lg text-xs font-medium text-ink2 hover:text-link hover:bg-sunken transition-colors"
              >
                {t('popup.manualEntry')}
              </button>
            </>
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
                  className="fp-focus px-2 py-1 rounded-lg text-xs font-medium text-link hover:bg-tint transition-colors shrink-0"
                >
                  {t('popup.refill')}
                </button>
              </div>

              {attentionItems.length > 0 && (
                <div className="mt-2.5 rounded-lg border border-line bg-sunken/60 divide-y divide-line overflow-hidden">
                  {attentionItems.map((item) => {
                    const Icon = STATUS_ICON[item.status];
                    return (
                      <button
                        key={item.index}
                        type="button"
                        onClick={() =>
                          item.canLocate
                            ? handleLocate(item.index)
                            : openDashboard(sectionForResumePath(item.resumePath))
                        }
                        title={t('bubble.locate')}
                        className="fp-focus w-full px-2.5 py-2 flex items-center gap-2 text-xs text-start hover:bg-canvas transition-colors"
                      >
                        <span style={{ color: STATUS_COLORS[item.status] }} className="inline-flex shrink-0">
                          <Icon size={13} />
                        </span>
                        <span className="truncate flex-1 text-ink">
                          {item.label || t('toolbar.field.unknown')}
                        </span>
                        {item.canLocate && (
                          <span className="text-ink3 shrink-0 inline-flex"><LocateIcon size={12} /></span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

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
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleFill}
                  disabled={profileBusy}
                  className={`fp-focus w-full h-11 px-4 rounded-xl text-sm font-semibold transition-colors
                    bg-primary hover:bg-primary-hover text-on-primary shadow-xs inline-flex items-center justify-center gap-1.5
                    ${profileBusy ? 'opacity-70 cursor-wait' : ''}`}
                >
                  <BoltIcon size={15} />
                  {filling
                    ? t('popup.filling')
                    : fieldCount > 0
                      ? t('popup.fillCount', { n: fieldCount })
                      : t('popup.fill')}
                </button>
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
                  disabled={profileBusy || saving !== null}
                  className="fp-focus shrink-0 font-semibold text-link hover:underline"
                >
                  {t('dialog.retry')}
                </button>
              ) : saveOutcome.canSyncProfile ? (
                <button
                  type="button"
                  onClick={handleSyncProfile}
                  disabled={profileBusy || saving !== null}
                  className="fp-focus shrink-0 font-semibold text-link hover:underline"
                >
                  {t('capsule.syncProfile')}
                </button>
              ) : null}
            </div>
          )}
        </div>

        {!isEmpty && (
          <div className="px-3.5 py-2 border-t border-line bg-sunken/50 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => openDashboard()}
              className="fp-focus py-1 px-1.5 -ms-1.5 rounded-lg text-xs font-medium text-ink2 hover:text-ink hover:bg-fill transition-colors"
            >
              {t('popup.manage')}
            </button>
            <button
              type="button"
              onClick={handleRemember}
              disabled={saving !== null || profileBusy}
              className="fp-focus py-1 px-1.5 -me-1.5 rounded-lg text-xs font-medium text-ink2 hover:text-link hover:bg-tint transition-colors inline-flex items-center gap-1 disabled:opacity-50"
            >
              <BookmarkIcon size={12} />
              <span>{saving === 'smart' ? t('status.saving') : t('capsule.remember')}</span>
            </button>
          </div>
        )}
      </div>
    </I18nContext.Provider>
  );
}
