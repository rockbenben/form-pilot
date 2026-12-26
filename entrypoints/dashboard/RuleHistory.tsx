import React, { useMemo, useState } from 'react';
import Dialog, { DialogActions } from '@/components/popup/Dialog';
import type { MappingSource } from '@/lib/engine/mapping-sources';
import { arrow, useI18n } from '@/lib/i18n';
import { mappingDiff, restoreSelection, undoExceedsLimit, undoVersion } from '@/lib/storage/mapping-diff';
import { marked } from '@/lib/storage/mapping-journal';
import { applyHistoryChange, type MappingVersion, type MatchingRule } from '@/lib/storage/mapping-store';
import { EditIcon, HistoryIcon, UndoIcon } from '@/lib/ui/icons';
import { emptyFilter, filterHistory, historyIndex, type HistoryFilter } from './history-filter';
import VersionNotes, { VersionMarks } from './VersionNotes';
import HistoryBatchDialog, { type BatchRequest } from './HistoryBatchDialog';
import HistoryDiff, { RuleList, VersionRules } from './HistoryDiff';
import { CompareBar, FilterSummary, HistoryToolbar, type Pair } from './HistoryToolbar';

type Review = { head: MappingVersion; target: MappingVersion } & (
  | { action: 'undo' | 'restore'; next: MatchingRule[] }
  | { action: 'partial'; indices: number[]; next?: MatchingRule[] }
);

export default function RuleHistory({ profileId, name, versions, catalog, onClose, refresh }: {
  profileId: string | null;
  name: string;
  versions: MappingVersion[];
  catalog: ReadonlyMap<string, MappingSource>;
  onClose: () => void;
  refresh: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const [filter, setFilter] = useState(emptyFilter);
  const [batch, setBatch] = useState<BatchRequest>();
  const [editing, setEditing] = useState<MappingVersion>();
  const [selected, setSelected] = useState<string>();
  const [pair, setPair] = useState<Pair>();
  const [review, setReview] = useState<Review>();
  const [status, setStatus] = useState<'idle' | 'saving' | 'stale' | 'failed' | 'done' | 'annotated' | 'cleaned'>('idle');
  const format = useMemo(() => new Intl.DateTimeFormat(locale.replace('_', '-'), {
    dateStyle: 'medium', timeStyle: 'medium',
  }), [locale]);
  const searching = !!filter.query.trim();
  const searchIndex = useMemo(() => searching ? historyIndex(versions, catalog, t) : [], [searching, versions, catalog, t]);
  const timeline = useMemo(() => filterHistory(versions, searchIndex, filter), [versions, searchIndex, filter]);
  const filtered = !!(searching || filter.action || filter.from || filter.to || filter.pinned || filter.favorite || filter.tag);
  const head = versions.at(-1)!;
  const base = versions.find(v => v.id === pair?.base);
  const end = versions.find(v => v.id === pair?.target);
  const comparing = !!base && !!end;
  const visible = timeline.find(v => v.id === selected) ?? timeline[0];
  const target = review?.target ?? (comparing ? end : visible) ?? head;
  const index = versions.indexOf(target);
  const snapshot = !!target.archived || target.action === 'initial';
  const undo = useMemo(() => !review && !comparing ? undoVersion(versions, index) : null, [versions, index, comparing, review]);
  const same = useMemo(() => target === head || !mappingDiff(head.rules, target.rules).length, [head, target]);
  const busy = status === 'saving';
  const stale = status === 'stale' || (!!review && !busy && review.head.id !== head.id);
  const close = () => { if (!busy) onClose(); };
  const picking = review?.action === 'partial' && !review.next ? review : undefined;
  // Comparison is historical. A restore must always preview against the live head
  // that was captured when the user started reviewing the operation.
  const before = review ? review.head.rules : comparing ? base.rules : snapshot ? target.rules : versions[index - 1]?.rules ?? [];
  const after = review?.next ?? target.rules;
  const changes = useMemo(() => mappingDiff(before, after), [before, after]);
  const partial = picking?.indices.length ? restoreSelection(before, after, picking.indices) : null;

  function choose(id?: string) {
    setStatus('idle');
    setSelected(id);
  }
  function filterBy(next: HistoryFilter) {
    setFilter(next);
    choose();
  }
  function back() {
    if (busy || !review) return;
    setStatus('idle');
    if (review.action === 'partial' && review.next && !stale) {
      setReview({ ...review, next: undefined });
    } else {
      setReview(undefined);
      if (!comparing) choose(review.target.id);
    }
  }
  async function confirm() {
    if (!review || busy || stale) return;
    if (picking) {
      if (partial) setReview({ ...picking, next: partial });
      return;
    }
    setStatus('saving');
    try {
      const ok = await applyHistoryChange(profileId, review.head, review.target, review.action,
        review.action === 'partial' ? review.indices : undefined);
      await refresh();
      if (ok) {
        setReview(undefined);
        setPair(undefined);
        filterBy(emptyFilter);
      }
      setStatus(ok ? 'done' : 'stale');
    } catch {
      setStatus('failed');
    }
  }

  const title = (v: MappingVersion) => t('history.' + v.action) +
    (v.targetVersion === undefined ? '' : ' · V' + v.targetVersion);
  const date = (v: MappingVersion) => v.time ? format.format(v.time) : '';
  const describe = (v: MappingVersion) => [
    'V' + v.version, title(v), v.note?.slice(0, 44), v === head ? t('history.current') : date(v),
  ].filter(Boolean).join(' · ');
  function heading() {
    const range = (v: MappingVersion) => 'V' + v.version + ' ' + arrow(locale) + ' V' + target.version;
    if (review) {
      if (picking || review.action === 'restore') return range(review.head);
      return t(review.action === 'partial' ? 'history.partial' : 'history.undoAction') + ' · V' + target.version;
    }
    return comparing ? range(base) : 'V' + target.version + ' · ' + title(target);
  }

  if (batch) {
    return <HistoryBatchDialog profileId={profileId} name={name} request={batch} catalog={catalog}
      onClose={() => setBatch(undefined)} onSaved={async () => {
        await refresh();
        setBatch(undefined);
        filterBy(emptyFilter);
        setStatus(batch.cleanup ? 'cleaned' : 'annotated');
      }} />;
  }
  if (editing) {
    return <VersionNotes profileId={profileId} version={editing} onClose={() => setEditing(undefined)}
      onSaved={async () => {
        await refresh();
        setEditing(undefined);
        setSelected(editing.id);
        setStatus('annotated');
      }} />;
  }
  if (versions.length === 1 && !head.rules.length && !review && !marked(head)) {
    return (
      <Dialog title={t('history.title') + ' · ' + name} width="w-[28rem]" onClose={close} dismissLabel={t('import.close')}>
        <div className="px-6 py-10 text-center">
          <HistoryIcon size={26} className="mx-auto mb-3 text-ink2" />
          <p className="font-semibold text-sm">{t(status === 'cleaned' ? 'history.cleaned' : 'history.empty')}</p>
          <p className="mt-2 text-xs text-ink2">{t('history.hint')}</p>
        </div>
      </Dialog>
    );
  }
  const footer = review ? (
    <div className="flex w-full flex-wrap items-center justify-end gap-2">
      {(stale || status === 'failed' || (picking && picking.indices.length > 0 && !partial)) && (
        <p role="alert" className="text-xs text-danger me-auto">
          {t(stale ? 'rules.stale' : status === 'failed' ? 'status.saveFailed' : 'history.pickLimit')}
        </p>
      )}
      <DialogActions onCancel={back} onConfirm={confirm}
        cancelLabel={t(review.action === 'partial' && !picking && !stale ? 'history.pick' : 'history.back')}
        confirmLabel={t(picking ? 'history.preview' : review.action === 'partial' ? 'history.applySelected' : 'history.' + review.action + 'Action')}
        disabled={stale || busy || (!!picking && !partial)} confirmIsDanger={!picking && review.action !== 'undo'} />
    </div>
  ) : versions.length > 1 && (comparing || visible) && (
    <div className="flex w-full flex-wrap items-center justify-end gap-2 text-xs font-medium">
      {comparing && <span className="me-auto text-ink2 max-sm:hidden">{t('history.target')} · V{target.version}</span>}
      {!comparing && !snapshot && (
        <button disabled={!undo} onClick={() => undo && setReview({ action: 'undo', target, head, next: undo })}
          className="fp-focus inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-3 py-2 hover:bg-fill disabled:opacity-50">
          <UndoIcon size={15} />{t('history.undoAction')}
        </button>
      )}
      {target !== head && (
        <>
          <button disabled={same} onClick={() => setReview({ action: 'restore', target, head, next: target.rules })}
            className="fp-focus inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-3 py-2 hover:bg-fill disabled:opacity-50">
            <HistoryIcon size={15} />{t('history.restoreAction')}
          </button>
          <button disabled={same} onClick={() => setReview({ action: 'partial', target, head, indices: [] })}
            className="fp-focus rounded-full bg-primary text-on-primary px-4 py-2 hover:bg-primary-hover disabled:opacity-50">
            {t('history.pick')}
          </button>
        </>
      )}
    </div>
  );

  return (
    <Dialog title={t(picking ? 'history.pick' : review ? 'history.preview' : 'history.title') + ' · ' + name +
      (review ? ' · V' + target.version : '')}
      width="w-[62rem]" dismissOnBackdrop={!review} onClose={close} dismissLabel={t('import.close')} footer={footer}>
      {!review && (comparing ? (
        <CompareBar base={base} target={end} describe={describe} versions={[...versions].reverse()} onChange={setPair} />
      ) : (
        <HistoryToolbar versions={versions} filter={filter} onFilter={filterBy} compare={() => {
          setStatus('idle');
          setPair({ base: (versions[index - 1] ?? head).id, target: target.id });
        }} />
      ))}
      <div className="flex min-h-0 flex-col text-[13px] sm:flex-row h-[min(68dvh,38rem)] max-sm:overflow-y-auto">
        <aside className={(review || comparing ? 'hidden' : 'flex') +
          ' shrink-0 flex-col min-h-0 p-3 bg-sunken border-b sm:border-b-0 sm:border-e border-line sm:w-60'}>
          <div className="flex gap-1 mb-2 flex-wrap text-xs font-medium">
            {[false, true].map(cleanup => (
              <button key={String(cleanup)} disabled={!timeline.length}
                onClick={() => setBatch({ cleanup, versions, timeline })}
                className="fp-focus flex-1 px-2 py-1.5 bg-canvas rounded-md border border-line hover:bg-fill disabled:opacity-50">
                {t(cleanup ? 'history.cleanup' : 'history.batch')}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-2 mb-2 text-xs font-medium">
            {(['favorite', 'pinned'] as const).map(key => (
              <label key={key} className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" className="accent-primary" checked={!!filter[key]}
                  onChange={e => filterBy({ ...filter, [key]: e.target.checked })} />
                {t(key === 'favorite' ? 'history.favorites' : 'history.pinned')}
              </label>
            ))}
            {filter.tag && <button className="fp-focus text-link break-all" onClick={() => filterBy({ ...filter, tag: undefined })}>
              #{filter.tag} ×
            </button>}
          </div>
          {filtered ? <FilterSummary count={timeline.length} total={versions.length} onFilter={filterBy} /> :
            <p className="mb-3 text-xs text-ink2 leading-relaxed max-sm:hidden">{t('history.hint')}</p>}
          {!!timeline.length && (
            <select className="fp-input sm:hidden" value={visible.id} aria-label={t('history.title')}
              onChange={e => choose(e.target.value)}>
              {timeline.map(v => <option key={v.id} value={v.id}>{describe(v)}</option>)}
            </select>
          )}
          <div className="hidden sm:block overflow-y-auto space-y-1 p-1 -m-1" key={timeline[0]?.id}>
            {timeline.map(v => (
              <button key={v.id} aria-pressed={visible === v} onClick={() => choose(v.id)}
                className="fp-focus block w-full text-start px-3 py-2.5 rounded-lg border border-transparent hover:bg-fill aria-pressed:bg-tint aria-pressed:border-link/30 aria-pressed:text-link">
                <span className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1">
                    <bdi className="font-semibold">V{v.version}</bdi>
                    <VersionMarks version={v} />
                  </span>
                  {v === head && <span className="text-[11px] font-medium">{t('history.current')}</span>}
                </span>
                <span className="block mt-1 font-medium">{title(v)}</span>
                {v.note && <bdi className="block truncate text-ink2 text-xs mt-1">{v.note}</bdi>}
                {!!v.tags?.length && <bdi className="block truncate text-link text-xs mt-1">#{v.tags.join(' #')}</bdi>}
                {v.time > 0 && <span className="block text-ink2 mt-1 text-[11px] tabular-nums">{date(v)}</span>}
              </button>
            ))}
          </div>
        </aside>
        {!visible && !comparing && !review ? (
          <div role="status" className="m-auto py-8 text-ink2">
            {status === 'annotated' && <p className="text-success">{t('status.saved')}</p>}
            {t(filter.to && filter.from > filter.to ? 'history.invalidDates' : 'history.noResults')}
          </div>
        ) : (
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 sm:px-5 pb-4 space-y-4 max-sm:min-h-40"
            key={picking ? 'pick' : review?.action ?? (comparing ? base.id : '') + target.id}>
            <div aria-live="polite" className="space-y-2 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 font-semibold text-sm">
                  {heading()}
                  {!review && !comparing && <VersionMarks version={target} />}
                </h3>
                <span className="rounded-full bg-fill px-2.5 py-1 text-ink2 text-xs tabular-nums">
                  {t('rules.tab')} · {before.length !== after.length && <>{before.length} {arrow(locale)} </>}{after.length}
                </span>
              </div>
              {!review && !comparing && (
                <div className="space-y-2">
                  <div className="flex gap-1.5 flex-wrap items-center">
                    <button className="fp-focus inline-flex items-center gap-1.5 text-xs font-medium text-link bg-tint rounded-lg px-2.5 py-1.5"
                      onClick={() => setEditing(target)}>
                      <EditIcon size={14} />{t('history.annotate')}
                    </button>
                    {target.tags?.map(tag => (
                      <button key={tag} aria-pressed={filter.tag === tag}
                        onClick={() => filterBy({ ...filter, tag: filter.tag === tag ? undefined : tag })}
                        className="fp-focus text-xs text-ink2 rounded-full px-2 py-1 border border-line hover:bg-fill aria-pressed:text-link aria-pressed:bg-tint">
                        <bdi>#{tag}</bdi>
                      </button>
                    ))}
                  </div>
                  {target.note && <p className="text-ink2 bg-sunken rounded-lg px-3 py-2 whitespace-pre-wrap [overflow-wrap:anywhere]"><bdi>{target.note}</bdi></p>}
                  {target.archived && <p className="text-xs text-ink2">{t('history.archive')}</p>}
                </div>
              )}
              {!review && !comparing && !filtered && <p className="sm:hidden text-xs text-ink2">{t('history.hint')}</p>}
              {review && <p className="text-ink2">{review.action === 'partial'
                ? picking ? t('history.pickHint') : t('rules.selected', { n: review.indices.length })
                : t('history.' + review.action + 'Hint')}</p>}
              {status === 'cleaned' && !review && <p role="status" className="text-success">{t('history.cleaned')}</p>}
              {status === 'done' && <p role="status" className="text-success">{t('history.done')}</p>}
              {status === 'annotated' && !review && <p role="status" className="text-success">{t('status.saved')}</p>}
              {!review && (
                <>
                  {versions.length === 1 && !marked(head) && <p className="text-ink2">{t('history.empty')}</p>}
                  {comparing && !changes.length && <p className="text-ink2">{t('history.equal')}</p>}
                  {same && target !== head && <p className="text-ink2">{t('history.same')}</p>}
                  {!comparing && !snapshot && !undo && (
                    <p className="text-warning">
                      {t(undoExceedsLimit(head.rules, before, after) ? 'history.limit' : 'history.blocked')}
                    </p>
                  )}
                </>
              )}
            </div>
            {picking && (
              <label className="sticky top-0 flex items-center gap-2 py-2.5 bg-canvas border-b border-line cursor-pointer font-medium">
                <input type="checkbox" className="size-4 accent-primary" aria-label={t('history.selectAll')}
                  ref={el => { if (el) el.indeterminate = !!picking.indices.length && picking.indices.length < changes.length; }}
                  checked={picking.indices.length === changes.length}
                  onChange={e => setReview({ ...picking, indices: e.target.checked ? changes.map((_, i) => i) : [] })} />
                {t('history.selectAll')}
                <span className="ms-auto text-link">{t('rules.selected', { n: picking.indices.length })}</span>
              </label>
            )}
            {review || comparing || !snapshot ? (
              <HistoryDiff changes={changes} catalog={catalog} selected={picking?.indices}
                onSelect={indices => { if (picking) setReview({ ...picking, indices }); }} />
            ) : target.rules.length ? (
              <div className="rounded-lg border border-line">
                <RuleList label={t('rules.tab')} rules={target.rules} catalog={catalog} />
              </div>
            ) : <p className="text-ink2">{t('rules.empty')}</p>}
            {!review && (comparing || !snapshot) && before.length > 0 && after.length > 0 && (
              <VersionRules version={target} catalog={catalog} />
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
