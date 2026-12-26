import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Dialog, { DialogActions } from '@/components/popup/Dialog';
import { replacementSource } from '@/lib/engine/mapping-repairs';
import { mappingSources, type MappingSource } from '@/lib/engine/mapping-sources';
import { useI18n } from '@/lib/i18n';
import { KEY_FORM_ENTRIES, listFormEntries, type FormEntriesMap } from '@/lib/storage/candidate-store';
import { marked } from '@/lib/storage/mapping-journal';
import { getResume } from '@/lib/storage/resume-store';
import {
  applyMappingRepair, historyKey, isRepairVersion, loadMappingHistory, mappingKey, replaceMapping,
  ruleTargets, undoMappingRepair, type MappingVersion, type MatchingRule,
} from '@/lib/storage/mapping-store';
import type { Resume } from '@/lib/storage/types';
import { DownloadIcon, HistoryIcon, SlidersIcon, UndoIcon } from '@/lib/ui/icons';
import RepairDialog, { type RepairRequest } from './RepairDialog';
import FillSettings from './FillSettings';
import RuleHistory from './RuleHistory';
import RuleTable, { type Selection } from './RuleTable';

interface Snapshot {
  history: MappingVersion[];
  unassignedHistory: MappingVersion[];
  formEntries: FormEntriesMap;
}

function catalogFor(resume: Resume | null, formEntries: FormEntriesMap, t: ReturnType<typeof useI18n>['t']) {
  // The manager displays references. The actual answer depends on the site at fill time.
  const sources = mappingSources({
    resume, formEntries, memory: [], currentDomain: '', domainPrefs: {}, profileDomainPrefs: {},
  }, t, document);
  const catalog = new Map(sources.map(s => [s.id, s]));
  for (const source of sources) {
    if (!source.profileHit) continue;
    const id = source.profileHit.resumePath + ':' + source.profileHit.candidateId;
    if (!catalog.has(id)) catalog.set(id, { ...source, id });
  }
  return { sources, catalog };
}

export default function MappingRules({ resume, onExport }: { resume: Resume | null; onExport: () => void }) {
  const { t } = useI18n();
  const id = resume?.meta.id ?? null;
  const [data, setData] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);
  const [unassigned, setUnassigned] = useState(false);
  const [selection, setSelection] = useState<Selection>();
  const [showSettings, setShowSettings] = useState(window.location.hash === '#autofill');
  const [showHistory, setShowHistory] = useState(false);
  const [repair, setRepair] = useState<RepairRequest>();
  const [undoing, setUndoing] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  const revision = useRef(0);
  const undoButton = useRef<HTMLButtonElement>(null);
  const refresh = useCallback(async () => {
    const request = ++revision.current;
    try {
      const [history, unassignedHistory, formEntries] = await Promise.all([
        loadMappingHistory(id), id ? loadMappingHistory(null) : [], listFormEntries(),
      ]);
      if (request === revision.current) {
        setData({ history, unassignedHistory, formEntries });
        setFailed(false);
      }
    } catch {
      if (request === revision.current) setFailed(true);
    }
  }, [id]);

  useEffect(() => {
    const keys = [mappingKey(id), mappingKey(null), historyKey(id), historyKey(null), KEY_FORM_ENTRIES];
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && keys.some(key => key in changes)) void refresh();
    };
    chrome.storage.onChanged.addListener(changed);
    void refresh();
    return () => {
      revision.current++;
      chrome.storage.onChanged.removeListener(changed);
    };
  }, [id, refresh]);

  const { sources, catalog } = useMemo(() => catalogFor(unassigned ? null : resume, data?.formEntries ?? {}, t),
    [resume, unassigned, data?.formEntries, t]);
  if (failed) return <button className="fp-focus text-danger" onClick={refresh}>{t('section.error.title')} · {t('dialog.retry')}</button>;
  if (!data) return <p role="status">{t('settings.loading')}</p>;

  const profileId = unassigned ? null : id;
  const history = unassigned ? data.unassignedHistory : data.history;
  const head = history.at(-1)!;
  const undoAvailable = isRepairVersion(head);
  async function undo() {
    if (undoing) return;
    setUndoing(true);
    try {
      setNotice(t(await undoMappingRepair(profileId, head) ? 'rules.undone' : 'rules.undoFailed'));
      await refresh();
    } catch {
      setNotice(t('status.saveFailed'));
    } finally {
      setUndoing(false);
    }
  }

  async function commitRepair(next: MatchingRule[], count: number) {
    if (!repair) return false;
    // A candidate can disappear or be relabelled while the dialog is open.
    // Re-read from storage independently of dashboard change notifications.
    const [latest, entries] = await Promise.all([profileId ? getResume(profileId) : null, listFormEntries()]);
    const live = catalogFor(latest, entries, t).catalog;
    if ((profileId && !latest) || live.size !== repair.catalog.size ||
        [...repair.catalog].some(([key, old]) => {
          const now = live.get(key);
          return !now || now.label !== old.label || now.value !== old.value || now.group !== old.group;
        }) || !await applyMappingRepair(profileId, repair.rules, next, repair.mode)) {
      await refresh();
      return false;
    }
    setRepair(undefined);
    setNotice(t('rules.repaired', { n: count }));
    await refresh();
    requestAnimationFrame(() => undoButton.current?.focus());
    return true;
  }

  const rules = head.rules;
  const needsFullBackup = !resume || unassigned || rules.some(rule => rule.sourceId.startsWith('form.'));
  return (
    <section aria-label={t('rules.title')} className="space-y-4">
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2.5">
            {t('rules.title')}
            <span role="status" className="text-xs tabular-nums text-ink2 bg-fill rounded-full px-2 py-0.5">
              {rules.length}
            </span>
            {notice && <span className="text-xs font-medium text-ink2" role="status">{notice}</span>}
          </h1>
          <p className="mt-1.5 text-sm text-ink2">
            {history.some(marked) ? t('history.transfer') : resume && !unassigned && t('rules.hint')}
            {needsFullBackup && (
              <a href="#settings" className="fp-focus text-link hover:underline ms-1">
                {t('nav.settings')} · {t('settings.backup.title')}
              </a>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setShowSettings(true)} aria-haspopup="dialog"
            className="fp-focus inline-flex items-center gap-2 bg-tint text-link rounded-lg text-xs font-semibold px-3 py-2">
            <SlidersIcon size={16} />{t('policy.title')}
          </button>
          <button type="button" onClick={() => setShowHistory(true)} aria-haspopup="dialog"
            className="fp-focus inline-flex items-center gap-2 bg-canvas hover:bg-fill border border-line rounded-lg text-xs font-medium px-3 py-2">
            <HistoryIcon size={16} />{t('history.title')}
          </button>
          {resume && !unassigned && (
            <button type="button" onClick={onExport} className="fp-focus inline-flex items-center gap-2 bg-canvas hover:bg-fill border border-line rounded-lg text-xs font-medium px-3 py-2">
              <DownloadIcon size={15} />{t('status.export')} · <bdi className="max-w-40 truncate">{resume.meta.name}</bdi>
            </button>
          )}
        </div>
      </div>
      {resume && (!!data.unassignedHistory.at(-1)?.rules.length || data.unassignedHistory.length > 1 || data.unassignedHistory.some(marked) || unassigned) && (
        <div className="flex gap-2 text-xs">
          {[false, true].map(value => (
            <button key={String(value)} aria-pressed={unassigned === value}
              onClick={() => { setUnassigned(value); setNotice(''); }}
              className="fp-focus px-3 py-1.5 rounded-full text-ink2 hover:bg-fill aria-pressed:bg-tint aria-pressed:text-link">
              {value ? t('rules.unassigned') : resume.meta.name} · {(value ? data.unassignedHistory : data.history).at(-1)!.rules.length}
            </button>
          ))}
        </div>
      )}
      {undoAvailable && (
        <div className="flex justify-end">
          <button ref={undoButton} className="fp-focus scroll-mt-28 inline-flex items-center rounded-lg gap-1.5 text-xs font-semibold text-link hover:underline"
            onClick={undo} disabled={undoing}>
            <UndoIcon size={16} />{t('rules.undo')}
          </button>
        </div>
      )}
      {!rules.length ? (
        <div className="fp-card text-center py-14 px-5">
          <SlidersIcon size={25} className="mx-auto mb-3 text-ink2" />
          <p className="font-semibold text-sm">{t('rules.empty')}</p>
          <p className="text-sm text-ink2 mt-2 max-w-md mx-auto">{t('rules.emptyHint')}</p>
        </div>
      ) : (
        <RuleTable key={String(unassigned)} profileId={unassigned ? null : id} rules={rules} catalog={catalog}
          onRepair={(mode, indices) => setRepair({ mode, indices, rules, catalog, sources })}
          onOpen={next => { setSelection(next); setNotice(''); }}
          onDone={changed => {
            setNotice(t(changed ? 'status.saved' : 'rules.changed'));
            void refresh();
          }} />
      )}
      {showSettings && <FillSettings key={profileId} profileId={profileId} entries={data.formEntries} rules={rules} catalog={catalog} refresh={refresh}
        name={unassigned || !resume ? t('rules.unassigned') : resume.meta.name}
        onClose={() => {
          setShowSettings(false);
          if (window.location.hash === '#autofill') window.history.replaceState(null, '', '#rules');
        }} />}
      {showHistory && <RuleHistory profileId={profileId} name={unassigned || !resume ? t('rules.unassigned') : resume.meta.name}
        versions={history} catalog={catalog} onClose={() => setShowHistory(false)} refresh={refresh} />}
      {repair && <RepairDialog request={repair} onClose={() => setRepair(undefined)} onApply={commitRepair} />}
      {selection && <RuleDialog selection={selection} profileId={unassigned ? null : id}
        sources={sources} original={catalog.get(selection.rule.sourceId)}
        onClose={() => setSelection(undefined)} onDone={changed => {
          setSelection(undefined);
          setNotice(changed ? (selection.action === 'edit' ? t('status.saved') : '') : t('rules.changed'));
          void refresh();
        }} />}
    </section>
  );
}

function RuleDialog({ selection, profileId, sources, original, onClose, onDone }: {
  selection: Selection;
  profileId: string | null;
  sources: MappingSource[];
  original?: MappingSource;
  onClose: () => void;
  onDone: (changed: boolean) => void;
}) {
  const { t } = useI18n();
  const { rule, field, action } = selection;
  const editing = action === 'edit';
  const [sourceId, setSourceId] = useState(rule.sourceId);
  const initialScope = rule.alternates?.some(target => target.scope !== rule.scope) ? 'mixed' : rule.scope;
  const [scope, setScope] = useState<MatchingRule['scope'] | 'mixed'>(initialScope);
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle');
  const choices = original && !sources.includes(original) ? [original, ...sources] : sources;
  const groups = new Map<string, MappingSource[]>();
  for (const source of choices) {
    if (!groups.has(source.group)) groups.set(source.group, []);
    groups.get(source.group)!.push(source);
  }
  const suggestion = !original && editing ? replacementSource(rule, sources) : undefined;
  const available = choices.some(source => source.id === sourceId);
  const close = () => { if (status !== 'saving') onClose(); };

  async function save() {
    setStatus('saving');
    try {
      const next = { ...rule, sourceId };
      if (scope !== 'mixed') {
        next.scope = scope;
        if (next.alternates) next.alternates = next.alternates.map(target => ({ ...target, scope }));
      }
      onDone(await replaceMapping(profileId, rule, editing ? next : null, selection.index));
    } catch {
      setStatus('failed');
    }
  }

  return (
    <Dialog title={editing ? t('mapping.choose', { field }) : t('rules.deleteConfirm')} width="w-[28rem]"
      onClose={close} dismissLabel={t('import.close')}
      footer={<DialogActions cancelLabel={t('dialog.cancel')} onCancel={close} onConfirm={save}
        confirmLabel={editing ? t('toolbar.save') : t('resume.delete')} confirmIsDanger={!editing}
        disabled={status === 'saving' || (editing && (!available || (sourceId === rule.sourceId && scope === initialScope)))} />}>
      <div className="p-5 space-y-4 text-sm overflow-y-auto [overflow-wrap:anywhere]">
        <div>
          {!editing && <p className="font-medium"><bdi>{field}</bdi> · <bdi>{original?.label ?? rule.sourceId}</bdi></p>}
          {ruleTargets(rule).map((target, i) => (
            <div className="text-ink2 text-xs" key={i}>
              <bdi dir="ltr">{target.site}</bdi>
              {rule.alternates && <> · <bdi>{target.label ?? target.field}</bdi> · {t('rules.' + target.scope)}</>}
            </div>
          ))}
        </div>
        {editing && <>
          {!original && !available ? (
            <div className="text-xs text-warning bg-warn-bg p-3 rounded-lg">
              <p>{t('rules.invalidHint')}</p>
              {suggestion && (
                <button className="fp-focus mt-2 text-link underline" onClick={() => setSourceId(suggestion.id)}>
                  {t('rules.suggestion')} · <bdi>{suggestion.group} / {suggestion.label}</bdi>
                </button>
              )}
            </div>
          ) : selection.issue && (
            <p className="text-xs text-ink2 bg-sunken p-3 rounded-lg">{t('rules.' + selection.issue + 'Hint')}</p>
          )}
          <label className="block">
            <span className="block mb-1.5 font-medium">{t('rules.source')}</span>
            <select className="fp-input" value={sourceId} onChange={e => setSourceId(e.target.value)}>
              {!available && <option disabled value={sourceId}>{t('mapping.missing')} · {sourceId}</option>}
              {[...groups].map(([group, items]) => <optgroup key={group} label={group}>
                {items.map(s => <option key={s.id} value={s.id}>{s.label}{s.id.includes(':') && s.profileHit ? ' · ' + s.value : ''}</option>)}
              </optgroup>)}
            </select>
          </label>
          <label className="block">
            <span className="block mb-1.5 font-medium">{t('rules.scope')}</span>
            <select className="fp-input" value={scope} onChange={e => setScope(e.target.value as typeof scope)}>
              {initialScope === 'mixed' && <option value="mixed">{t('rules.site')} / {t('rules.similar')}</option>}
              <option value="site">{t('rules.site')}</option>
              <option value="similar" disabled={ruleTargets(rule).some(target => !target.peers.length || !target.field.startsWith('label:'))}>{t('rules.similar')}</option>
            </select>
          </label>
        </>}
        {status === 'failed' && <p role="alert" className="text-danger">{t('status.saveFailed')}</p>}
      </div>
    </Dialog>
  );
}
