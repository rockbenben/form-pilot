import './style.css';
import React, { useEffect, useState } from 'react';
import type { Resume } from '@/lib/storage/types';
import { resolveActiveResume } from '@/lib/storage/resume-store';
import { I18nContext, useI18nProvider } from '@/lib/i18n';
import { countFields } from '@/lib/storage/resume-utils';
import { getSettings, updateSettings } from '@/lib/storage/settings-store';
import { resolveSiteOverride, resolveSiteOverrideKey, safeHostname } from '@/lib/capture/domain-match';
import { STATUS_COLORS } from '@/lib/ui/field-status';
import { outcomeFrom, type Outcome } from '@/lib/ui/message-outcome';
import { STATUS_ICON, BoltIcon, EditIcon, SettingsIcon } from '@/lib/ui/icons';
import type { FillStatus } from '@/lib/engine/adapters/types';

function openDashboard(hash?: string) {
  const url = chrome.runtime.getURL('/dashboard.html') + (hash ? '#' + hash : '');
  chrome.tabs.create({ url });
}

/**
 * What survives the content-script → popup message hop. `FillResult.items`
 * carries live `Element` references, which do not serialize, so the popup
 * deliberately types only the counts rather than importing `FillResult` and
 * pretending the elements arrived.
 */
interface FillSummary {
  filled: number;
  uncertain: number;
  empty: number;
  unrecognized: number;
}

type SaveType = 'draft' | 'writeback' | 'memory';

/**
 * Three save actions, in the short register the 3-up row fits.
 *
 * The row is 288px wide, so a full menu label wraps to two lines in 16 of the
 * 18 languages (measured: only zh / zh_TW / ko stay on one). Two lengths are
 * therefore legitimate — what was not legitimate is that the short set used
 * *different verbs* (「暂存草稿 / 写入资料」 against the menu's 「保存草稿 /
 * 保存到资料」), so the same action had two names rather than two lengths.
 *
 * The rule the dictionary values now follow: `popup.save.*` is a prefix of
 * `capture.menu.*` in every locale. Worth keeping if these strings are ever
 * reworded.
 */
const SAVE_ACTIONS: Array<{ type: SaveType; labelKey: string }> = [
  { type: 'draft', labelKey: 'popup.save.draft' },
  { type: 'writeback', labelKey: 'popup.save.writeback' },
  { type: 'memory', labelKey: 'popup.save.memory' },
];

/** All counts are tabular so a digit change never shifts the layout. */
const NUM = 'tabular-nums';

interface Segment {
  key: string;
  n: number;
  color: string;
  status: FillStatus;
  labelKey: string;
}

/**
 * The signature element: one bar with two readings.
 *
 * Before a fill it is the profile's completeness. After a fill it re-renders
 * as that fill's outcome, in the colours FormPilot painted onto the page's own
 * fields a moment earlier — so the summary here and the highlighting there are
 * the same language rather than two unrelated reports of one event.
 */
function StatusBar({ segments, t }: { segments: Segment[]; t: (k: string) => string }) {
  const total = segments.reduce((s, x) => s + x.n, 0);
  const StatusIconFor = ({ status }: { status: FillStatus }) => {
    const C = STATUS_ICON[status];
    return <C size={12} />;
  };
  return (
    <>
      <div className="flex h-1.5 gap-px overflow-hidden rounded-full bg-fill">
        {total === 0 ? null : segments.map((s) =>
          s.n === 0 ? null : (
            <div
              key={s.key}
              style={{ width: `${(s.n / total) * 100}%`, backgroundColor: s.color }}
              className="h-full first:rounded-s-full last:rounded-e-full"
            />
          ),
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {segments.map((s) => (
          <span key={s.key} className="flex items-baseline gap-1 text-xs">
            <span aria-hidden className="inline-flex"><StatusIconFor status={s.status} /></span>
            <span className={`font-semibold ${NUM}`} style={{ color: s.color }}>{s.n}</span>
            <span className="text-ink2">{t(s.labelKey)}</span>
          </span>
        ))}
      </div>
    </>
  );
}

/**
 * One row, one colour language, wherever an action just reported something.
 *
 * A save used to print in quiet grey under the button row while a fill printed
 * in red under its own button — two weights for the same kind of news. The
 * retry sits inside the row because the toolbar's toast has had one all along
 * (`components/toolbar/mount.tsx`), and the popup acting on the same page
 * should not offer less.
 */
function OutcomeRow({ outcome, t }: { outcome: Outcome; t: (k: string) => string }) {
  const danger = outcome.kind === 'error';
  return (
    <div className="mt-2" role={danger ? 'alert' : 'status'}>
      <p className={`text-xs leading-snug ${danger ? 'text-danger' : 'text-ink2'}`}>{outcome.text}</p>
      {danger && outcome.retry && (
        <button
          onClick={outcome.retry}
          className="fp-focus -ms-2 mt-1 px-2 py-1 rounded-full text-xs font-medium text-link leading-snug hover:bg-tint transition-colors"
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
  const [activeResume, setActiveResume] = useState<Resume | null>(null);
  const [filling, setFilling] = useState(false);
  const [fillResult, setFillResult] = useState<FillSummary | null>(null);
  const [fillOutcome, setFillOutcome] = useState<Outcome | null>(null);
  const [saving, setSaving] = useState<SaveType | null>(null);
  const [saveOutcome, setSaveOutcome] = useState<Outcome | null>(null);
  const [disabledDomain, setDisabledDomain] = useState<string | null>(null);
  const [siteHost, setSiteHost] = useState<string | null>(null);
  /** The gate looked at this page and did not recognise an application form. */
  const [quietPage, setQuietPage] = useState(false);

  useEffect(() => {
    async function init() {
      // Same resolver the fill path uses, so the profile shown here is always
      // the profile that will actually be filled from.
      setActiveResume(await resolveActiveResume());

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const host = safeHostname(tab?.url ?? '');
      setSiteHost(host || null);
      if (tab?.id != null) {
        // The gate evaluated that page, not this panel. Asking which clause
        // answered keeps one precedence instead of a second copy over here —
        // and it is the only way this screen can say why nothing appeared.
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

  async function handleUndoDisable() {
    if (!disabledDomain) return;
    const s = await getSettings();
    const next = { ...s.siteOverrides };
    // Remove only the one key actually responsible for the banner (the
    // longest suffix match) — the rule may have been written against a
    // parent domain, but a sibling `'always'` rule on that same parent
    // must survive.
    const key = resolveSiteOverrideKey(disabledDomain, next);
    if (key !== undefined) delete next[key];
    await updateSettings({ siteOverrides: next });
    setDisabledDomain(null);
  }

  async function handleFill() {
    setFilling(true);
    setFillResult(null);
    setFillOutcome(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) throw new Error('no tab');
      // The content script returns the real counts. Reporting a flat "done"
      // regardless made this panel contradict the in-page toolbar, which was
      // showing the actual tally at the same moment.
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'TRIGGER_FILL' });
      if (!res?.ok || !res.data) throw new Error('no result');
      setFillResult(res.data as FillSummary);
      setFillOutcome(null);
    } catch {
      // Nothing answered, which is the one case the reload advice describes:
      // the tab predates the install, so there is no receiver to talk to.
      setFillOutcome({ text: t('popup.fill.error'), kind: 'error', retry: handleFill });
    } finally {
      setFilling(false);
    }
  }

  async function handleSave(type: SaveType) {
    setSaving(type);
    setSaveOutcome(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) throw new Error('no tab');
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'TRIGGER_SAVE', save: type });
      // The actor's own sentence wins even when it is reporting a failure —
      // `Storage full` and `Pick a profile first` both arrive on `msg`.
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
    <div className="w-80 bg-canvas text-ink flex flex-col">
      {/* Header: brand, then the site these buttons act on.
          The other slot carried a slogan that seven languages each rewrote
          differently and five truncated; it told you nothing about the page. */}
      <div className="px-4 py-3 border-b border-line flex items-baseline gap-2">
        <span className="inline-flex items-center gap-1.5 text-base font-bold text-link shrink-0"><BoltIcon size={16} />{t('app.name')}</span>
        {siteHost ? <span className="text-xs text-ink2 truncate" title={siteHost}>{siteHost}</span> : null}
      </div>

      {/* The one outcome that used to have no explanation on this screen: the
          page was read, judged not an application form, and nothing said so. */}
      {quietPage && (
        <div className="mx-4 mt-3 text-xs text-ink2 leading-snug">{t('popup.state.fewFields')}</div>
      )}

      {disabledDomain && (
        <div className="mx-4 mt-3 px-3 py-2 bg-warn-bg border border-warn-line rounded-lg text-xs text-warning flex items-center justify-between gap-2">
          <span className="truncate">{t('popup.siteDisabled')}</span>
          <button onClick={handleUndoDisable} className="underline shrink-0 hover:text-warning">
            {t('popup.siteDisabled.undo')}
          </button>
        </div>
      )}

      {/* Profile + status. One bar, two readings — see StatusBar. */}
      <div className="px-4 py-3 border-b border-line">
        {activeResume ? (
          <>
            {/* The reading's name goes above the bar it names. Sitting on the
                profile's baseline it read as a second label for the profile. */}
            <div className="text-[11px] text-ink2 mb-1">
              {showingResult ? t('popup.result.title') : t('popup.currentResume')}
            </div>
            <div className="text-sm font-medium text-ink truncate mb-2">
              {activeResume.meta.name || t('resume.default')}
            </div>
            <StatusBar segments={showingResult ? resultSegments : profileSegments} t={t} />
          </>
        ) : (
          <div className="text-xs text-ink2">{t('popup.noResume')}</div>
        )}
      </div>

      {/* Primary action */}
      <div className="px-4 pt-3">
        {/* With no profile — or an empty one — there is nothing to fill, and a
            greyed-out main button says that less usefully than a button that
            does the next thing: open the profile. An auto-created empty
            profile used to leave this reading 「填写当前页面」 while the hint
            below pointed at 「新资料」, a button that was no longer there. */}
        <button
          onClick={isEmpty ? () => openDashboard('basic') : handleFill}
          disabled={filling}
          className={`fp-focus w-full py-2.5 px-3 rounded-full text-sm font-semibold transition-colors
            bg-primary hover:bg-primary-hover text-on-primary
            ${filling ? 'opacity-60 cursor-wait' : ''}`}
        >
          {filling ? t('popup.filling') : isEmpty ? t('resume.new') : t('popup.fill')}
        </button>
        {/* A fill that matched nothing renders three zeros and an empty bar,
            which states the outcome but not what it means. Say it. */}
        {showingResult && resultTotal === 0 && (
          <p className="mt-2 text-xs text-ink2 leading-snug">{t('popup.fill.none')}</p>
        )}
        {showingResult && fillResult.empty > 0 && (
          <button
            onClick={() => openDashboard('basic')}
            className="fp-focus mt-2 -ms-2 px-2 py-1 rounded-full text-xs text-link leading-snug hover:bg-tint transition-colors text-start"
          >
            {t('popup.fill.empty', { n: fillResult.empty })}
          </button>
        )}
        {fillOutcome && <OutcomeRow outcome={fillOutcome} t={t} />}
      </div>

      {/* Save actions — same three the toolbar's save menu offers, reachable
          without the toolbar being on screen. */}
      <div className="px-4 pt-4">
        <p className="text-[10px] font-medium uppercase tracking-wider text-ink2 mb-1.5">
          {t('popup.save.group')}
        </p>
        <div className="grid grid-cols-3 gap-1.5">
          {SAVE_ACTIONS.map((a) => {
            // The toolbar's save menu already disables "save to profile" until
            // there is one. Offering it here on a fresh install produced
            // 「请先选择一份活动资料」 with a Retry button and no profile to
            // select — a dead end on the first screen.
            const needsProfile = a.type === 'writeback' && !activeResume;
            return (
              <button
                key={a.type}
                onClick={() => handleSave(a.type)}
                disabled={saving !== null || needsProfile}
                title={needsProfile ? t('capture.toast.noActiveResume') : undefined}
                className={`py-1.5 px-1 rounded-full text-xs font-medium bg-fill hover:bg-fill-hover text-ink
                  transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary
                  ${saving !== null ? 'opacity-60 cursor-wait' : needsProfile ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                {t(a.labelKey)}
              </button>
            );
          })}
        </div>
        {saveOutcome && <OutcomeRow outcome={saveOutcome} t={t} />}
      </div>

      {/* Navigation, not actions — these leave the popup and open a tab, so
          they are quieter than the buttons above and sit below a rule. Filled
          in the same grey, they read as a fourth and fifth way to act on this
          page, which is what made the panel hard to scan. */}
      <div className="mt-4 px-4 py-2.5 border-t border-line flex gap-1.5">
        <button
          onClick={() => openDashboard()}
          className="fp-focus flex-1 py-1.5 px-3 rounded-lg text-xs text-ink hover:bg-fill transition-colors inline-flex items-center justify-center gap-1.5"
        >
          <EditIcon size={14} />{t('popup.edit')}
        </button>
        <button
          onClick={() => openDashboard('settings')}
          className="fp-focus flex-1 py-1.5 px-3 rounded-lg text-xs text-ink hover:bg-fill transition-colors inline-flex items-center justify-center gap-1.5"
        >
          <SettingsIcon size={14} />{t('nav.settings')}
        </button>
      </div>

      {/* First-run guidance, shown only while the profile is still empty. */}
      {isEmpty && (
        <div className="mx-4 mb-4 px-3 py-2 bg-tint border border-line rounded-lg text-xs text-link leading-relaxed">
          {t('popup.hint.firstTime')}
        </div>
      )}
    </div>
    </I18nContext.Provider>
  );
}
