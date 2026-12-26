import React, { useMemo, useState } from 'react';
import Dialog, { DialogActions } from '@/components/popup/Dialog';
import type { MappingSource } from '@/lib/engine/mapping-sources';
import { useI18n } from '@/lib/i18n';
import { mappingDiff } from '@/lib/storage/mapping-diff';
import {
  applyHistoryBatch, ruleTargets, type HistoryBatch, type MappingVersion,
} from '@/lib/storage/mapping-store';
import { parseTags, VersionMarks } from './VersionNotes';

export type BatchRequest = {
  cleanup: boolean;
  versions: MappingVersion[];
  timeline: MappingVersion[];
};

const operations = ['tagsAdd', 'tagsRemove', 'star', 'unstar', 'keep', 'unkeep'] as const;
type Operation = typeof operations[number];

function operation(op: Operation, tags: string[]): HistoryBatch {
  if (op === 'tagsAdd' || op === 'tagsRemove') return { kind: op, tags };
  if (op === 'star' || op === 'unstar') return { kind: 'favorite', value: op === 'star' };
  return { kind: 'pinned', value: op === 'keep' };
}

// Resolve field references only. A version can outlive its original profile values.
function affectedFields(versions: MappingVersion[], row: MappingVersion, catalog: ReadonlyMap<string, MappingSource>) {
  const previous = versions[versions.indexOf(row) - 1];
  const rules = !previous || row.archived || row.action === 'initial' ? row.rules :
    mappingDiff(previous.rules, row.rules).flatMap(change => [...change.before, ...change.after]);
  return [...new Set(rules.flatMap(rule => ruleTargets(rule).map(target =>
    [target.label ?? target.field, target.site, catalog.get(rule.sourceId)?.label ?? rule.sourceId].join(' · '))))];
}

export default function HistoryBatchDialog({ profileId, name, request, catalog, onClose, onSaved }: {
  profileId: string | null;
  name: string;
  request: BatchRequest;
  catalog: ReadonlyMap<string, MappingSource>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const { versions, timeline, cleanup } = request;
  const head = versions.at(-1)!;
  const eligible = timeline.filter(v => !cleanup || (v !== head && !v.pinned));
  const [ids, setIds] = useState<string[]>([]);
  const [op, setOp] = useState<Operation>('tagsAdd');
  const [input, setInput] = useState('');
  // Freeze the review list so unchecking a row never shifts another version under the pointer.
  const [reviewIds, setReviewIds] = useState<Set<string>>();
  const preview = !!reviewIds;
  const [status, setStatus] = useState<'idle' | 'saving' | 'failed' | 'stale'>('idle');
  const selected = new Set(ids);
  const tags = parseTags(input);
  const tagging = !cleanup && (op === 'tagsAdd' || op === 'tagsRemove');
  const invalid = tagging && (tags.length > 10 || tags.some(tag => tag.length > 24) ||
    (op === 'tagsAdd' && eligible.some(v => selected.has(v.id) &&
      new Set([...(v.tags ?? []), ...tags].map(tag => tag.toLowerCase())).size > 10)));
  const busy = status === 'saving';
  const disabled = busy || !ids.length || invalid || (tagging && !tags.length) || status === 'stale';
  const rows = useMemo(() => timeline.map(v => ({ v, fields: affectedFields(versions, v, catalog) })),
    [versions, timeline, catalog]);
  const date = new Intl.DateTimeFormat(locale.replace('_', '-'), { dateStyle: 'medium', timeStyle: 'short' });
  const close = () => { if (!busy) onClose(); };

  async function submit() {
    if (disabled) return;
    if (cleanup && !preview) {
      setReviewIds(new Set(ids));
      return;
    }
    setStatus('saving');
    try {
      const action = cleanup ? { kind: 'cleanup' } as const : operation(op, tags);
      if (await applyHistoryBatch(profileId, versions, ids, action)) await onSaved();
      else setStatus('stale');
    } catch {
      setStatus('failed');
    }
  }

  return (
    <Dialog width="w-[44rem]" dismissLabel={t('import.close')} onClose={close} dismissOnBackdrop={false}
      title={t(preview ? 'history.cleanPreview' : cleanup ? 'history.cleanup' : 'history.batch') + ' · ' + name}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 w-full text-xs">
          <span className="me-auto text-ink2">{t('rules.selected', { n: ids.length })}</span>
          {(status === 'failed' || status === 'stale' || invalid) && (
            <span role="alert" className="text-danger">{t(invalid ? 'history.tagError' : status === 'failed' ? 'status.saveFailed' : 'rules.stale')}</span>
          )}
          <DialogActions cancelLabel={t(preview ? 'dialog.cancel' : 'history.back')}
            onCancel={() => preview && !busy ? setReviewIds(undefined) : close()} disabled={disabled}
            confirmLabel={t(preview ? 'history.deleteSelected' : cleanup ? 'history.cleanPreview' : 'history.apply')}
            confirmIsDanger={preview} onConfirm={submit} />
        </div>
      }>
      <div className="px-4 sm:px-5 py-3 space-y-3 bg-sunken/50 border-b border-line text-xs">
        <p className="text-ink2 leading-relaxed">{t(cleanup ? 'history.cleanHint' : 'history.batchHint')}</p>
        {preview && <p className="text-danger">{t('history.irreversible')}</p>}
        {!cleanup && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <select className="fp-input text-xs! sm:max-w-48" disabled={busy}
              aria-label={t('history.action')} value={op} onChange={e => setOp(e.target.value as Operation)}>
              {operations.map(key => <option key={key} value={key}>{t('history.' + key)}</option>)}
            </select>
            {tagging && <input type="text" className="fp-input text-xs!" value={input} disabled={busy}
              aria-label={t('history.tags')} placeholder={t('history.tagHint')} onChange={e => setInput(e.target.value)} />}
          </div>
        )}
        {!cleanup && op === 'unkeep' && <p className="text-warning">{t('history.unpinHint')}</p>}
        {!cleanup && <p className="text-ink2">{t('history.transfer')}</p>}
        {!preview && (
          <div className="flex flex-wrap justify-between gap-2">
            <label className="flex items-center gap-2 cursor-pointer font-medium">
              <input type="checkbox" className="size-4 accent-primary" disabled={busy || !eligible.length}
                ref={el => { if (el) el.indeterminate = !!ids.length && ids.length < eligible.length; }}
                checked={!!eligible.length && ids.length === eligible.length}
                onChange={e => setIds(e.target.checked ? eligible.map(v => v.id) : [])} />
              {t('rules.selectAll')} · {eligible.length}
            </label>
            {timeline.length < versions.length && <span className="text-ink2">{t('history.scope')} · {timeline.length} / {versions.length}</span>}
            {cleanup && <span className="text-ink2">{t('history.skip')} · {timeline.length - eligible.length}</span>}
          </div>
        )}
      </div>
      <div className="min-h-0 overflow-y-auto px-4 sm:px-5 max-h-[54dvh]" key={String(preview)}>
        {!eligible.length && <p role="status" className="py-4 text-sm text-ink2">{t('history.none')}</p>}
        <ol className="divide-y divide-line text-xs">
          {rows.map(({ v, fields }) => {
            if (reviewIds && !reviewIds.has(v.id)) return null;
            const skipped = cleanup && (v.pinned || v === head);
            return (
              <li key={v.id} className={'py-3 space-y-1.5 ' + (preview && !selected.has(v.id) ? 'opacity-60' : '')}>
                <label className="flex gap-2.5 items-start cursor-pointer">
                  <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={selected.has(v.id)}
                    disabled={busy || skipped} aria-label={'V' + v.version + ' · ' + t('history.' + v.action)}
                    onChange={e => setIds(e.target.checked ? [...ids, v.id] : ids.filter(id => id !== v.id))} />
                  <span className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
                    <span className="flex flex-wrap gap-1.5 items-center">
                      <bdi className="font-semibold">V{v.version}</bdi>
                      <span className="font-medium">{t('history.' + v.action)}</span>
                      <VersionMarks version={v} />
                      {v === head && <span className="text-link">{t('history.current')}</span>}
                      {(skipped || (preview && !selected.has(v.id))) && <span className="text-ink2">{t('history.skip')}</span>}
                      {!!v.time && <span className="ms-auto text-ink2">{date.format(v.time)}</span>}
                    </span>
                    {v.note && <bdi className="block">{v.note}</bdi>}
                    {!!v.tags?.length && <bdi className="block text-link">#{v.tags.join(' #')}</bdi>}
                    {!!fields.length && <bdi className="block text-ink2">{fields[0]}</bdi>}
                  </span>
                </label>
                {fields.length > 1 && (
                  <details className="ms-7 text-ink2 [overflow-wrap:anywhere]">
                    <summary className="fp-focus cursor-pointer text-link">{t('history.fields')} · {fields.length}</summary>
                    {fields.slice(1).map(field => <bdi key={field} className="block mt-1">{field}</bdi>)}
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </Dialog>
  );
}
