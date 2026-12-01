import './style.css';
import React, { useEffect, useState } from 'react';
import type { Resume } from '@/lib/storage/types';
import { listResumes, resolveActiveResume, setActiveResumeId } from '@/lib/storage/resume-store';
import { I18nContext, useI18nProvider } from '@/lib/i18n';
import { countFields } from '@/lib/storage/resume-utils';
import { getSettings, updateSettings } from '@/lib/storage/settings-store';
import { resolveSiteOverride, resolveSiteOverrideKey, safeHostname } from '@/lib/capture/domain-match';
import { STATUS_COLORS } from '@/lib/ui/field-status';
import { outcomeFrom, type Outcome } from '@/lib/ui/message-outcome';
import {
  STATUS_ICON,
  BoltIcon,
  BookmarkIcon,
  EditIcon,
  GlobeIcon,
  SaveIcon,
  SettingsIcon,
  UploadIcon,
} from '@/lib/ui/icons';
import type { FillStatus } from '@/lib/engine/adapters/types';

function openDashboard(hash?: string) {
  const url = chrome.runtime.getURL('/dashboard.html') + (hash ? '#' + hash : '');
  chrome.tabs.create({ url });
}

interface FillSummary {
  filled: number;
  uncertain: number;
  empty: number;
  unrecognized: number;
}

type SaveType = 'draft' | 'writeback' | 'memory';

const SAVE_ACTIONS: Array<{
  type: SaveType;
  titleKey: string;
  descKey: string;
  Icon: React.ComponentType<{ size?: number }>;
}> = [
  { type: 'draft', titleKey: 'capture.menu.draft', descKey: 'capture.menu.draft.desc', Icon: SaveIcon },
  { type: 'writeback', titleKey: 'capture.menu.writeback', descKey: 'capture.menu.writeback.desc', Icon: UploadIcon },
  { type: 'memory', titleKey: 'capture.menu.memory', descKey: 'capture.menu.memory.desc', Icon: BookmarkIcon },
];

const NUM = 'tabular-nums';

interface Segment {
  key: string;
  n: number;
  color: string;
  status: FillStatus;
  labelKey: string;
}

function StatusBar({ segments, t }: { segments: Segment[]; t: (k: string) => string }) {
  const total = segments.reduce((s, x) => s + x.n, 0);
  const StatusIconFor = ({ status }: { status: FillStatus }) => {
    const C = STATUS_ICON[status];
    return <C size={12} />;
  };
  return (
    <>
      <div className="flex h-2 gap-px overflow-hidden rounded-full bg-fill">
        {total === 0 ? null : segments.map((s) =>
          s.n === 0 ? null : (
            <div
              key={s.key}
              style={{ width: `${(s.n / total) * 100}%`, backgroundColor: s.color }}
              className="h-full first:rounded-s-full last:rounded-e-full transition-all"
            />
          ),
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1">
        {segments.map((s) => (
          <span key={s.key} className="flex items-center gap-1 text-xs">
            <span aria-hidden className="inline-flex" style={{ color: s.color }}><StatusIconFor status={s.status} /></span>
            <span className={`font-semibold ${NUM}`} style={{ color: s.color }}>{s.n}</span>
            <span className="text-ink2">{t(s.labelKey)}</span>
          </span>
        ))}
      </div>
    </>
  );
}

function OutcomeRow({ outcome, t, retryDisabled }: {
  outcome: Outcome;
  t: (k: string) => string;
  retryDisabled: boolean;
}) {
  const danger = outcome.kind === 'error';
  return (
    <div
      className={`mt-2.5 rounded-xl px-3 py-2 text-xs leading-snug ${
        danger ? 'bg-danger-bg border border-danger-line text-danger' : 'bg-canvas border border-line text-ink2'
      }`}
      role={danger ? 'alert' : 'status'}
    >
      <p>{outcome.text}</p>
      {danger && outcome.retry && (
        <button
          onClick={outcome.retry}
          disabled={retryDisabled}
          className="fp-focus -ms-2 mt-1 px-2 py-0.5 rounded-full text-xs font-medium text-link hover:bg-tint transition-colors"
        >
          {t('dialog.retry')}
        </button>
      )}
    </div>
  );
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
  const [saving, setSaving] = useState<SaveType | null>(null);
  const [saveOutcome, setSaveOutcome] = useState<Outcome | null>(null);
  const [disabledDomain, setDisabledDomain] = useState<string | null>(null);
  const [siteHost, setSiteHost] = useState<string | null>(null);
  const [quietPage, setQuietPage] = useState(false);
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
      setSiteHost(host || null);
      if (tab?.id != null) {
        const vis = await chrome.tabs
          .sendMessage(tab.id, { type: 'GET_VISIBILITY' })
          .catch(() => null);
        if (vis?.ok && vis.data?.reason === 'few-fields') setQuietPage(true);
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

  async function handleFill() {
    if (profileBusy) return;
    setFilling(true);
    setFillResult(null);
    setFillOutcome(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) throw new Error('no tab');
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'TRIGGER_FILL' });
      if (!res?.ok || !res.data) throw new Error('no result');
      setFillResult(res.data as FillSummary);
      setFillOutcome(null);
    } catch {
      setFillOutcome({ text: t('popup.fill.error'), kind: 'error', retry: handleFill });
    } finally {
      setFilling(false);
    }
  }

  async function handleSave(type: SaveType) {
    const resumeId = type === 'writeback' ? activeResume?.meta.id : undefined;
    if (saving || (type === 'writeback' && (profileBusy || !resumeId))) return;
    setSaving(type);
    setSaveOutcome(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) throw new Error('no tab');
      const res = await chrome.tabs.sendMessage(tab.id, {
        type: 'TRIGGER_SAVE',
        save: type,
        ...(resumeId ? { resumeId } : {}),
      });
      const outcome = outcomeFrom(res, t, 'popup.save.error');
      setSaveOutcome(outcome && outcome.kind === 'error' ? { ...outcome, retry: () => handleSave(type) } : outcome);
    } catch {
      setSaveOutcome({ text: t('popup.fill.error'), kind: 'error', retry: () => handleSave(type) });
    } finally {
      setSaving(null);
    }
  }

  const stats = activeResume ? countFields(activeResume) : null;
  const isEmpty = !stats || stats.filled === 0;
  const pct = stats && stats.total > 0 ? Math.round((stats.filled / stats.total) * 100) : 0;

  const profileSegments: Segment[] = stats
    ? [
        { key: 'filled', n: stats.filled, color: STATUS_COLORS.filled, status: 'filled', labelKey: 'popup.stat.filled' },
        { key: 'missing', n: stats.total - stats.filled, color: STATUS_COLORS.empty, status: 'empty', labelKey: 'popup.stat.missing' },
      ]
    : [];

  const resultSegments: Segment[] = fillResult
    ? [
        { key: 'filled', n: fillResult.filled, color: STATUS_COLORS.filled, status: 'filled', labelKey: 'popup.stat.filled' },
        { key: 'uncertain', n: fillResult.uncertain, color: STATUS_COLORS.uncertain, status: 'uncertain', labelKey: 'popup.stat.uncertain' },
        { key: 'missing', n: fillResult.empty, color: STATUS_COLORS.empty, status: 'empty', labelKey: 'popup.stat.missing' },
      ]
    : [];

  const showingResult = fillResult !== null;
  const resultTotal = resultSegments.reduce((s, x) => s + x.n, 0);

  return (
    <I18nContext.Provider value={i18n}>
    <div className="w-[340px] bg-sunken text-ink flex flex-col">
      {/* Header: brand mark + current domain chip */}
      <div className="px-4 py-3 border-b border-line bg-canvas flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 shrink-0">
          <span className="w-6 h-6 rounded-lg bg-primary text-on-primary inline-flex items-center justify-center shadow-xs">
            <BoltIcon size={14} />
          </span>
          <span className="text-base font-bold tracking-tight text-ink">{t('app.name')}</span>
        </div>
        {siteHost ? (
          <span
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sunken border border-line text-[11px] font-medium text-ink2 max-w-[165px]"
            title={siteHost}
          >
            <GlobeIcon size={12} />
            <span className="truncate">{siteHost}</span>
          </span>
        ) : null}
      </div>

      {/* Site banners */}
      {disabledDomain && (
        <div className="mx-3.5 mt-3 px-3 py-2 bg-warn-bg border border-warn-line rounded-xl text-xs text-warning flex items-center justify-between gap-2">
          <span className="truncate font-medium">{t('popup.siteDisabled')}</span>
          <button onClick={handleUndoDisable} className="fp-focus underline shrink-0 font-semibold hover:opacity-80">
            {t('popup.siteDisabled.undo')}
          </button>
        </div>
      )}

      {quietPage && (
        <div className="mx-3.5 mt-3 px-3 py-2 bg-canvas border border-line rounded-xl text-xs text-ink2 leading-snug">
          {t('popup.state.fewFields')}
        </div>
      )}

      {/* Active profile & status card */}
      <div className="mx-3.5 mt-3 fp-card p-3.5">
        {activeResume ? (
          <>
            <div className="flex items-center justify-between gap-2 text-xs text-ink2">
              <span>{showingResult ? t('popup.result.title') : t('popup.currentResume')}</span>
              {!showingResult && stats && (
                <span className={`font-semibold text-ink ${NUM}`}>{pct}%</span>
              )}
            </div>

            {resumes.length > 1 ? (
              <div className="mt-1.5 mb-2.5">
                <select
                  aria-label={t('popup.switchProfile')}
                  value={activeResume.meta.id}
                  disabled={profileBusy}
                  onChange={(e) => handleSwitchResume(e.target.value)}
                  className="fp-input py-1.5 text-sm font-medium disabled:opacity-70 disabled:cursor-wait"
                >
                  {resumes.map((r) => (
                    <option key={r.meta.id} value={r.meta.id}>
                      {r.meta.name || t('resume.default')}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="text-sm font-semibold text-ink truncate mt-1 mb-2.5">
                {activeResume.meta.name || t('resume.default')}
              </div>
            )}

            <StatusBar segments={showingResult ? resultSegments : profileSegments} t={t} />
          </>
        ) : (
          <div className="text-xs text-ink2">{t('popup.noResume')}</div>
        )}
      </div>

      {/* Primary action or first-run onboarding */}
      <div className="mx-3.5 mt-3">
        {isEmpty ? (
          <div className="rounded-xl border border-primary/25 bg-tint p-3.5">
            <p className="text-xs text-ink leading-relaxed mb-3">
              {t('popup.hint.firstTime')}
            </p>
            <button
              onClick={() => openDashboard('import')}
              className="fp-focus w-full py-2.5 px-4 rounded-xl text-sm font-semibold transition-colors bg-primary hover:bg-primary-hover text-on-primary inline-flex items-center justify-center gap-1.5 shadow-xs"
            >
              <UploadIcon size={15} />
              {t('popup.importResume')}
            </button>
            <button
              onClick={() => openDashboard('basic')}
              className="fp-focus mt-2 w-full py-2 px-3 rounded-xl text-xs font-medium transition-colors bg-canvas border border-line hover:bg-fill text-ink inline-flex items-center justify-center gap-1.5"
            >
              <EditIcon size={13} />
              {t('popup.edit')}
            </button>
          </div>
        ) : (
          <>
            <button
              onClick={handleFill}
              disabled={profileBusy}
              className={`fp-focus w-full py-2.5 px-4 rounded-xl text-sm font-semibold transition-colors
                bg-primary hover:bg-primary-hover text-on-primary shadow-xs inline-flex items-center justify-center gap-1.5
                ${profileBusy ? 'opacity-70 cursor-wait' : ''}`}
            >
              <BoltIcon size={15} />
              {filling ? t('popup.filling') : t('popup.fill')}
            </button>
            {showingResult && resultTotal === 0 && (
              <p className="mt-2 text-xs text-ink2 leading-snug px-1">{t('popup.fill.none')}</p>
            )}
            {showingResult && fillResult.empty > 0 && (
              <button
                onClick={() => openDashboard('basic')}
                className="fp-focus mt-2 px-2 py-1 rounded-lg text-xs font-medium text-link leading-snug hover:bg-tint transition-colors text-start"
              >
                {t('popup.fill.empty', { n: fillResult.empty })}
              </button>
            )}
            {fillOutcome && <OutcomeRow outcome={fillOutcome} t={t} retryDisabled={profileBusy} />}
          </>
        )}
      </div>

      {/* Save actions card */}
      <div className="mx-3.5 mt-3">
        <p className="px-1 mb-1.5 text-xs font-semibold text-ink2">
          {t('popup.save.group')}
        </p>
        <div className="fp-card overflow-hidden divide-y divide-line">
          {SAVE_ACTIONS.map(({ type, titleKey, descKey, Icon }) => {
            const needsProfile = type === 'writeback' && !activeResume;
            const blocked = saving !== null || (type === 'writeback' && profileBusy);
            const isBusy = saving === type;
            return (
              <button
                key={type}
                onClick={() => handleSave(type)}
                disabled={blocked || needsProfile}
                title={needsProfile ? t('capture.toast.noActiveResume') : undefined}
                className={`fp-focus w-full px-3 py-2.5 flex items-center gap-2.5 text-start transition-colors
                  hover:bg-sunken ${blocked ? 'opacity-65 cursor-wait' : needsProfile ? 'opacity-45 cursor-not-allowed' : ''}`}
              >
                <span className="w-7 h-7 rounded-lg bg-tint text-link inline-flex items-center justify-center shrink-0">
                  <Icon size={14} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-ink leading-tight">
                    {isBusy ? t('status.saving') : t(titleKey)}
                  </span>
                  <span className="block text-[11px] text-ink2 leading-snug mt-0.5 truncate">
                    {t(descKey)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {saveOutcome && <OutcomeRow outcome={saveOutcome} t={t} retryDisabled={profileBusy || saving !== null} />}
      </div>

      {/* Footer navigation */}
      <div className="mt-3.5 px-3.5 py-2.5 border-t border-line bg-canvas flex gap-2">
        <button
          onClick={() => openDashboard()}
          className="fp-focus flex-1 py-1.5 px-3 rounded-lg text-xs font-medium text-ink bg-sunken hover:bg-fill border border-line transition-colors inline-flex items-center justify-center gap-1.5"
        >
          <EditIcon size={14} />{t('popup.edit')}
        </button>
        <button
          onClick={() => openDashboard('settings')}
          className="fp-focus flex-1 py-1.5 px-3 rounded-lg text-xs font-medium text-ink bg-sunken hover:bg-fill border border-line transition-colors inline-flex items-center justify-center gap-1.5"
        >
          <SettingsIcon size={14} />{t('nav.settings')}
        </button>
      </div>
    </div>
    </I18nContext.Provider>
  );
}
