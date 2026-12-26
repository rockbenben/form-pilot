import React, { useEffect, useMemo, useState } from 'react';
import Dialog from '@/components/popup/Dialog';
import { useI18n } from '@/lib/i18n';
import { EditIcon, GlobeIcon, TrashIcon } from '@/lib/ui/icons';
import { MAX_FIELD_SIZE } from '@/lib/capture/sensitive';
import type { MappingSource } from '@/lib/engine/mapping-sources';
import { recommendAnswers } from '@/lib/engine/answer-recommendations';
import type { FormEntriesMap } from '@/lib/storage/candidate-store';
import { listPageMemory } from '@/lib/storage/page-memory-store';
import AnswerRecommendations from './AnswerRecommendations';
import { linkAnswers, changeAnswer, consentKey, loadSharing, ruleTargets, setSharing, type MatchingRule } from '@/lib/storage/mapping-store';
import { fillMode, loadPolicies, policyKey, savePolicies, type FillMode, type FillPolicy } from '@/lib/storage/fill-policy';

interface Props {
  profileId: string | null;
  entries: FormEntriesMap;
  name: string;
  rules: MatchingRule[];
  catalog: ReadonlyMap<string, MappingSource>;
  onClose: () => void;
  refresh: () => Promise<void>;
}

interface Answer {
  rule: MatchingRule;
  label: string;
  value: string;
}

type Task =
  | { kind: 'share'; selected: Answer[]; snapshot: MatchingRule[] }
  | { kind: 'edit'; answer: Answer; draft: string; snapshot: MatchingRule[] };

const secondary = 'fp-focus inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs border border-line bg-canvas hover:bg-fill disabled:opacity-45';
const primary = 'fp-focus rounded-lg px-3 py-2 text-xs font-semibold bg-primary text-on-primary hover:bg-primary-hover disabled:opacity-45';
const input = 'fp-input min-w-0 text-sm';
const modes = ['auto', 'ask', 'never'] as const;

function origin(raw: string) {
  try {
    const url = new URL(raw.includes('://') ? raw : 'https://' + raw);
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.origin;
  } catch { /* invalid input */ }
}

export default function FillSettings({ profileId, name, rules, entries, catalog, refresh, onClose }: Props) {
  const { t } = useI18n();
  const [settings, setSettings] = useState<{ policies: FillPolicy[]; sharing: Set<string> }>();
  const [tab, setTab] = useState<'answers' | 'recommend' | 'sites'>('answers');
  const [memories, setMemories] = useState<Awaited<ReturnType<typeof listPageMemory>>>();
  const recommendations = useMemo(() => memories ? recommendAnswers(entries, rules, memories) : [],
    [entries, rules, memories]);
  const [onlyChoices, setOnlyChoices] = useState(false);
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<{ snapshot: MatchingRule[]; ids: string[] }>();
  const [task, setTask] = useState<Task>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [site, setSite] = useState('');
  const [field, setField] = useState('');
  const [mode, setMode] = useState<FillMode>('ask');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let live = true;
    const keys = [consentKey(profileId), policyKey(profileId), 'formpilot:pageMemory'];
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && keys.some(k => k in changes)) setRevision(n => n + 1);
    };
    chrome.storage.onChanged.addListener(changed);
    Promise.all([loadPolicies(profileId), loadSharing(profileId), listPageMemory()]).then(([policies, sharing, pages]) => {
      if (live) setMemories(pages);
      if (live) setSettings({ policies, sharing });
    }).catch(() => { if (live) setError(t('section.error.title')); });
    return () => { live = false; chrome.storage.onChanged.removeListener(changed); };
  }, [profileId, rules, revision, t]);

  const policies = settings?.policies ?? [];
  const fields = new Map<string, string>();
  const sites = new Set<string>();
  for (const row of [...rules.flatMap(ruleTargets), ...policies]) {
    sites.add(row.site);
    if (row.field) fields.set(row.field, row.label || fields.get(row.field) || t('rules.legacy') + ' · ' + row.field);
  }
  const answers: Answer[] = [];
  for (const rule of rules) {
    const source = catalog.get(rule.sourceId);
    if (!source || !rule.sourceId.startsWith('form.manual:') || rule.alternates?.length ||
      rules.some(r => r !== rule && r.sourceId === rule.sourceId)) continue;
    answers.push({ rule, label: rule.label || source.label, value: source.value });
  }
  const isChoice = (a: Answer) => a.rule.sourceId.startsWith('form.manual:choice:');
  const filtered = answers.reverse().filter(a => (!onlyChoices || isChoice(a)) &&
    [a.label, a.value, a.rule.site].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const ids = selection?.snapshot === rules ? selection.ids : [];
  const selected = filtered.filter(a => ids.includes(a.rule.sourceId));
  const shared = (a: Answer) => !!settings?.sharing.has(a.rule.sourceId);
  const toShare = selected.filter(a => !shared(a));
  const toDisable = selected.filter(shared);

  function reset() {
    setTask(undefined);
    setSelection(undefined);
    setError('');
    setNotice('');
  }

  async function commit(write: () => Promise<boolean>, linked = 0) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const ok = await write();
      await refresh();
      setRevision(n => n + 1);
      reset();
      if (ok) {
        if (linked) setTab('answers');
        setNotice(linked ? t('recommend.saved', { n: linked }) : t('policy.saved'));
      } else setError(t('policy.stale'));
    } catch {
      setError(t('status.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  function share(snapshot: MatchingRule[], rows: Answer[], enable: boolean) {
    const values = new Map(rows.map(a => [a.rule.sourceId, a.value]));
    void commit(() => setSharing(profileId, snapshot, values, enable));
  }

  function configure(address: string, key: string) {
    reset();
    setTab('sites');
    setSite(address);
    setField(key);
    setMode(fillMode(policies, address, key));
  }

  function update(row: FillPolicy, remove = false) {
    const next = policies.filter(p => p.site !== row.site || p.field !== row.field);
    if (!remove) next.push(row);
    void commit(() => savePolicies(profileId, policies, next));
  }

  const address = origin(site.trim());
  const existing = policies.find(p => p.site === address && p.field === field);
  const edit = task?.kind === 'edit' ? task : undefined;
  const alternatives = edit ? [...new Set(answers.filter(a => a.rule.field === edit.answer.rule.field &&
    a.value !== edit.answer.value).map(a => a.value))] : [];
  function fieldName(key: string) {
    const label = fields.get(key);
    if (!label) return t('policy.all');
    return [...fields.values()].filter(value => value === label).length > 1
      ? label + ' · ' + key.split(':')[1] : label;
  }
  const close = () => { if (!busy) task ? reset() : onClose(); };

  return (
    <Dialog title={t('policy.title') + ' · ' + name} width="w-[760px]" onClose={close} dismissLabel={t('toolbar.close')}>
      <div className="overflow-y-auto p-4 sm:p-5 space-y-4 text-sm">
        {!task && <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-fill w-fit">
          {(['answers', 'recommend', 'sites'] as const).map(key =>
            <button key={key} aria-pressed={tab === key} disabled={busy}
              className="fp-focus rounded-lg text-xs text-ink2 px-3 py-2 aria-pressed:bg-canvas aria-pressed:text-link aria-pressed:font-semibold aria-pressed:shadow-xs"
              onClick={() => { reset(); setTab(key); }}>
              {key === 'recommend' ? t('recommend.title') + ' · ' + recommendations.length : t('policy.' + key)}
            </button>)}
        </div>}
        {error && <p role="alert" className="text-danger text-xs">{error}</p>}
        {notice && <p role="status" className="text-success text-xs">{notice}</p>}
        {!settings ? <p>{t('settings.loading')}</p> : task?.kind === 'share' ? <>
          <h3 className="font-semibold">{t('policy.confirm', { n: task.selected.length })}</h3>
          <p className="text-xs text-ink2">{t('toolbar.crossHint')}</p>
          <div className="rounded-xl border border-line divide-y divide-line">
            {task.selected.map(a => <div className="p-3 break-all" key={a.rule.sourceId}>
              <b>{a.label}</b> <bdi className="text-xs text-ink2">{a.rule.site}</bdi>
              <div className="whitespace-pre-wrap" dir="auto">{a.value}</div>
            </div>)}
          </div>
          <div className="flex justify-end gap-2">
            <button className={secondary} disabled={busy} onClick={close}>{t('dialog.cancel')}</button>
            <button className={primary} disabled={busy} onClick={() => share(task.snapshot, task.selected, true)}>{t('policy.share')}</button>
          </div>
        </> : edit ? <>
          <div><h3 className="font-semibold">{t('policy.change')} · {edit.answer.label}</h3>
            <bdi className="text-xs text-ink2">{edit.answer.rule.site}</bdi></div>
          <textarea aria-label={t('policy.value')} className={input} value={edit.draft} maxLength={MAX_FIELD_SIZE}
            rows={3} onChange={e => setTask({ ...edit, draft: e.target.value })} />
          {!!alternatives.length && <div className="flex flex-wrap gap-2">{alternatives.map(value =>
            <button className={secondary + ' max-w-full'} key={value} onClick={() => setTask({ ...edit, draft: value })}>
              <bdi className="truncate">{value}</bdi>
            </button>)}</div>}
          {shared(edit.answer) && <p className="text-warning text-xs">{t('policy.shared')} · {t('toolbar.crossHint')}</p>}
          <div className="flex justify-end gap-2">
            <button className={secondary} disabled={busy} onClick={close}>{t('dialog.cancel')}</button>
            <button className={primary} disabled={busy || !edit.draft.trim() || edit.draft === edit.answer.value}
              onClick={() => commit(() => changeAnswer(profileId, edit.snapshot, edit.answer.rule.sourceId, edit.answer.value, edit.draft))}>
              {t('toolbar.save')}</button>
          </div>
        </> : tab === 'recommend' ? (
          <AnswerRecommendations rows={recommendations} rules={rules} busy={busy}
            onApply={(snapshot, links) => commit(() => linkAnswers(profileId, snapshot, links), links.length)} />
        ) : tab === 'answers' ? <>
          {!!recommendations.length && <button className="fp-focus flex items-center justify-between gap-3 text-start text-xs bg-tint text-link rounded-lg px-3 py-2 w-full"
            onClick={() => { reset(); setTab('recommend'); }}>
            <span>{t('recommend.hint')}</span><b className="shrink-0">{t('recommend.title')} · {recommendations.length}</b>
          </button>}
          <p className="text-xs text-ink2 leading-relaxed">{t('policy.hint')}</p>
          <div className="flex flex-wrap items-center gap-3">
          <input type="search" className={input + ' flex-1 min-w-44'} placeholder={t('policy.find')} aria-label={t('policy.find')} value={query}
            onChange={e => { reset(); setQuery(e.target.value); }} />
          <button aria-pressed={onlyChoices} className={secondary + ' aria-pressed:text-link aria-pressed:border-primary'}
            onClick={() => { reset(); setOnlyChoices(!onlyChoices); }}>{t('policy.choices')} · {answers.filter(isChoice).length}</button>
          </div>
          {!filtered.length ? <p className="text-ink2 py-6 text-center">{t(answers.length ? 'savedPages.search.empty' : 'policy.empty')}</p> : <>
            <div className="flex flex-wrap gap-2 items-center">
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input type="checkbox" checked={selected.length === filtered.length}
                  ref={el => { if (el) el.indeterminate = selected.length > 0 && selected.length < filtered.length; }}
                  onChange={e => setSelection({ snapshot: rules, ids: e.target.checked ? filtered.map(a => a.rule.sourceId) : [] })} />
                {t('policy.selectAll')}</label>
              <span className="me-auto text-xs text-ink2">{t('policy.count', { n: selected.length })}</span>
              <button className={primary} disabled={busy || !toShare.length}
                onClick={() => { reset(); setTask({ kind: 'share', selected: toShare, snapshot: rules }); }}>{t('policy.share')}</button>
              <button className={secondary} disabled={busy || !toDisable.length} onClick={() => share(rules, toDisable, false)}>{t('policy.unshare')}</button>
            </div>
            <div className="border border-line rounded-xl divide-y divide-line">
              {filtered.map(a => {
                const { sourceId, site, field, enabled } = a.rule;
                return <div key={sourceId} className="p-3 flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-3 min-w-36 flex-1 cursor-pointer">
                    <input type="checkbox" aria-label={a.label + ' · ' + site} checked={ids.includes(sourceId)}
                      onChange={e => setSelection({ snapshot: rules, ids: e.target.checked ? [...ids, sourceId] : ids.filter(id => id !== sourceId) })} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{a.label}</span>
                      <bdi className="text-ink2 text-xs block truncate">{site}</bdi>
                      <bdi className="block truncate" title={a.value}>{a.value}</bdi>
                    </span>
                  </label>
                  {isChoice(a) && <span className="text-xs text-ink2">{t('policy.choices')}</span>}
                  {enabled === false && <span className="text-xs text-ink2">{t('rules.disabled')}</span>}
                  <span className={'rounded-full text-xs px-2 py-1 ' + (shared(a) ? 'bg-tint text-link' : 'bg-fill text-ink2')}>
                    {t(shared(a) ? 'policy.shared' : 'policy.local')}</span>
                  <button className={secondary} disabled={busy} onClick={() => configure(site, field)}>
                    <GlobeIcon size={14}/>{t('policy.' + fillMode(policies, site, field))}</button>
                  <button className={secondary} disabled={busy} onClick={() => {
                    reset(); setTask({ kind: 'edit', answer: a, draft: a.value, snapshot: rules });
                  }}><EditIcon size={14}/>{t('rules.edit')}</button>
                </div>;
              })}
            </div>
          </>}
        </> : <>
          <p className="text-xs text-ink2 leading-relaxed">{t('policy.priority')}</p>
          <form className="rounded-xl bg-sunken p-3 grid sm:grid-cols-[1.5fr_1fr_1fr_auto] gap-3 items-end" onSubmit={e => {
            e.preventDefault();
            if (!address) return setError(t('policy.invalid'));
            setSite(address);
            update({ site: address, field, mode, ...(field && { label: fields.get(field) }) });
          }}>
            <label className="min-w-0 text-xs">{t('policy.website')}
              <input className={input + ' mt-1'} dir="ltr" value={site} list="policy-sites" placeholder="https://example.com"
                onChange={e => {
                  setSite(e.target.value);
                  const matched = policies.find(p => p.site === origin(e.target.value.trim()) && p.field === field);
                  if (matched) setMode(matched.mode);
                  setError('');
                  setNotice('');
                }} />
              <datalist id="policy-sites">{[...sites].map(url => <option key={url} value={url} />)}</datalist>
            </label>
            <label className="min-w-0 text-xs">{t('policy.field')}
              <select className={input + ' mt-1'} value={field} onChange={e => {
                setField(e.target.value);
                const matched = policies.find(p => p.site === address && p.field === e.target.value);
                if (matched) setMode(matched.mode);
              }}>
                <option value="">{t('policy.all')}</option>
                {[...fields.keys()].map(key => <option value={key} key={key}>{fieldName(key)}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-xs">{t('policy.mode')}
              <select className={input + ' mt-1'} value={mode} onChange={e => setMode(e.target.value as FillMode)}>
                {modes.map(m => <option key={m} value={m}>{t('policy.' + m)}</option>)}
              </select>
            </label>
            <button className={primary} disabled={busy || !site.trim() || existing?.mode === mode}>
              {t(existing ? 'toolbar.save' : 'policy.add')}</button>
          </form>
          {!!policies.length && <div className="border border-line rounded-xl divide-y divide-line">
            {policies.map(p => <div className="flex items-center gap-2 flex-wrap px-3 py-3" key={p.site + '/' + p.field}>
              <div className="flex-1 min-w-40">
                <bdi className="block truncate font-medium">{p.site}</bdi>
                <div className="text-xs text-ink2">{fieldName(p.field)}</div>
              </div>
              <span className={'text-xs font-medium ' + (p.mode === 'never' ? 'text-danger' : p.mode === 'ask' ? 'text-warning' : 'text-link')}>
                {t('policy.' + p.mode)}</span>
              <button className={secondary} disabled={busy} onClick={() => configure(p.site, p.field)}>{t('rules.edit')}</button>
              <button className={secondary} disabled={busy} onClick={() => update(p, true)}
                aria-label={t('resume.delete') + ' · ' + p.site + ' · ' + fieldName(p.field)}><TrashIcon size={14}/></button>
            </div>)}
          </div>}
        </>}
      </div>
    </Dialog>
  );
}
