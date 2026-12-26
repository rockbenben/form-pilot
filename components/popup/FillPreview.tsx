import React, { useMemo, useState } from 'react';
import type { PreviewRow, FillEdit } from '@/lib/engine/fill-plan';
import type { MappingSource } from '@/lib/engine/mapping-sources';
import { describeMatch } from '@/lib/ui/match-description';
import { useI18n } from '@/lib/i18n';
import { BookmarkIcon, CheckIcon, ChevronDownIcon, GlobeIcon, WarnIcon } from '@/lib/ui/icons';

type Source = Pick<MappingSource, 'id' | 'label' | 'group' | 'value'>;
type Draft = FillEdit & { selected: boolean };

interface Props {
  rows: PreviewRow[];
  host: string;
  busy: boolean;
  error?: string;
  sources?: Source[];
  onForget?: (id: number) => Promise<PreviewRow | null>;
  onCancel: () => void;
  onRefresh: () => void;
  onApply: (edits: FillEdit[]) => void;
}

const checkbox = 'fp-focus size-4 shrink-0 accent-primary cursor-pointer disabled:cursor-default';

function initialDraft({ id, value, selected, options }: PreviewRow): Draft {
  const resolved = options && !options.some((opt) => opt.value === value) ? '' : value;
  return { id, value: resolved, selected: selected && !!resolved.trim() };
}

function sourceOptions(sources: Source[]) {
  const groups = new Map<string, Source[]>();
  for (const source of sources) {
    const entries = groups.get(source.group);
    if (entries) entries.push(source);
    else groups.set(source.group, [source]);
  }
  return Array.from(groups, ([group, entries]) => (
    <optgroup key={group} label={group}>
      {entries.map(({ id, label, value }) => (
        <option key={id} value={id}>
          {label} · {value.length > 32 ? value.slice(0, 31) + '…' : value}
        </option>
      ))}
    </optgroup>
  ));
}

export default function FillPreview({ rows, host, busy, error, sources = [], onForget, onCancel, onRefresh, onApply }: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(() => rows.map(initialDraft));
  const byId = useMemo(() => new Map(sources.map(s => [s.id, s])), [sources]);
  const groups = useMemo(() => sourceOptions(sources), [sources]);
  const available = draft.filter((item) => item.value.trim()).length;
  const selected = draft.filter((item) => item.selected);
  const bulk = draft.filter((item, i) => item.value.trim() && !rows[i].current && !rows[i].skipBulk);
  const all = available > 0 && available === selected.length;
  const rescan = !!error || !rows.length;

  function update(index: number, next: Draft) {
    setDraft((prev) => prev.map((item, i) => i === index ? next : item));
  }

  function chooseSource(index: number, sourceId: string) {
    const row = rows[index];
    if (!sourceId) return update(index, initialDraft(row));
    const value = row.matchValues ? row.matchValues[sourceId] : byId.get(sourceId)?.value;
    if (!value?.trim()) return;
    const scope = row.canRemember ? draft[index].mapping?.scope ?? 'site' : 'once';
    update(index, { id: row.id, value, selected: true, mapping: { sourceId, scope } });
  }

  return (
    <main className="w-[400px] max-h-[500px] flex flex-col bg-canvas text-ink" aria-busy={busy}>
      <header className="shrink-0 border-b border-line">
        <div className="px-4 pt-3 pb-2.5">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-base font-semibold">{t('preview.title')}</h1>
            {host && (
              <span className="inline-flex items-center gap-1 min-w-0 max-w-1/2 text-xs text-ink2">
                <GlobeIcon size={14} />
                <bdi dir="ltr" className="truncate" title={host}>{host}</bdi>
              </span>
            )}
          </div>
          {rows.length > 0 && <p className="text-xs text-ink2 mt-1">{t('preview.hint')}</p>}
        </div>
        {rows.length > 0 && (
          <div className="flex items-center justify-between gap-2 px-4 bg-sunken">
            <label className="inline-flex items-center gap-2 py-2.5 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                className={checkbox}
                disabled={busy || rescan || (!bulk.length && !selected.length)}
                checked={all}
                ref={(el) => { if (el) el.indeterminate = !!selected.length && !all; }}
                onChange={() => {
                  const clear = selected.length > 0 && bulk.every(item => item.selected);
                  setDraft(draft.map(item => ({ ...item, selected: !clear && (item.selected || bulk.includes(item)) })));
                }}
              />
              {t('preview.all')}
            </label>
            <span className="text-xs text-ink2 tabular-nums" dir="ltr" aria-live="polite">
              <strong className="text-link">{selected.length}</strong> / {available}
            </span>
          </div>
        )}
      </header>

      <ul className="min-h-0 overflow-y-auto overscroll-contain divide-y divide-line">
        {rows.map((row, index) => {
          const item = draft[index];
          const { value, selected, mapping } = item;
          const label = row.label || t('preview.field', { n: index + 1 });
          const source = byId.get(mapping?.sourceId ?? row.binding ?? '');
          const { matchValues } = row;
          const availableSource = source && (!matchValues || matchValues[source.id]);
          const compatible = matchValues
            ? sourceOptions(sources.filter(s => matchValues[s.id]))
            : groups;
          const options = row.kind === 'checkbox' ? [
            { value: 'true', label: t('preview.yes') },
            { value: 'false', label: t('preview.no') },
          ] : row.options;
          const current = row.kind === 'checkbox' && row.current
            ? t(row.current === 'true' ? 'preview.yes' : 'preview.no') : row.current;
          const manual = !mapping && (value !== row.value || !row.value);
          const evidence = mapping || (manual && value) ? { level: 'high', reason: 'manual' } as const : row.evidence;
          const description = evidence && describeMatch(evidence, t);
          const saved = row.source === 'memory' || row.source === 'form';
          const warning = row.uncertain && !mapping && !manual;
          const status = manual ? t('preview.manual') : saved ? t('preview.saved') : t('preview.profile');
          const caption = manual ? (value ? status : t('mapping.change')) : source?.label ?? status;
          const control = {
            'aria-label': label,
            'aria-describedby': row.current ? `current-${row.id}` : undefined,
            className: 'fp-input min-w-0',
            autoComplete: 'off',
            disabled: busy || rescan,
            value,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
              update(index, { ...item, value: e.target.value, selected: !!e.target.value.trim() }),
          };
          return (
            <li key={row.id} className="px-4 py-2.5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="flex items-center gap-2 min-w-0 text-sm font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    className={checkbox}
                    checked={selected}
                    disabled={busy || rescan || !value.trim()}
                    onChange={(e) => update(index, { ...item, selected: e.target.checked })}
                  />
                  <bdi className="wrap-anywhere min-w-0">{label}</bdi>
                </label>
                {compatible.length ? (
                  <div className="relative inline-flex items-center gap-1 px-2 py-1 max-w-[54%] shrink-0 rounded-lg bg-tint text-link text-xs font-medium hover:bg-fill focus-within:ring-2 focus-within:ring-primary">
                    {warning && <WarnIcon size={14} className="text-warning" />}
                    <bdi className="truncate">{caption}</bdi>
                    <ChevronDownIcon size={14} />
                    <select
                      className="absolute inset-0 w-full h-full opacity-0 bg-canvas text-ink cursor-pointer disabled:cursor-default"
                      aria-label={t('mapping.choose', { field: label })}
                      value={mapping?.sourceId ?? ''}
                      onChange={e => chooseSource(index, e.target.value)}
                      disabled={busy || rescan}
                    >
                      <option value="">{mapping ? t('mapping.original') : caption}</option>
                      {compatible}
                    </select>
                  </div>
                ) : (
                  <span className="text-xs text-ink2 shrink-0">{warning ? t('preview.check') : status}</span>
                )}
              </div>
              <div className="ms-6">
                {options ? (
                  <select {...control}>
                    {!value && <option value="" disabled>—</option>}
                    {options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </select>
                ) : row.kind === 'textarea' || row.kind === 'contenteditable' || (source?.value ?? row.value).length > 80 ? (
                  <textarea {...control} dir="auto" rows={3} className="fp-input block resize-y" />
                ) : (
                  <input {...control} dir="auto" type="text" />
                )}
                {description && (
                  <div className="mt-1.5 text-xs text-ink2 wrap-anywhere">
                    <span className={evidence?.level === 'low' ? 'text-warning' : 'text-link'}>{description.confidence}</span>
                    {' · '}{description.basis}
                    {description.detail && <div>{description.detail}</div>}
                    {row.evidence?.site && evidence === row.evidence && <bdi dir="ltr">{row.evidence.site}</bdi>}
                  </div>
                )}
                {row.current && (
                  <p id={`current-${row.id}`} className="mt-1 text-xs text-ink2 truncate" title={current}>{t('preview.current', { value: current })}</p>
                )}
                {warning && compatible.length > 0 && <p className="mt-1 text-xs text-warning">{t('preview.check')}</p>}
                {!mapping && !row.remembered && row.canRemember && selected && !manual && source &&
                  value === (matchValues ? matchValues[source.id] : source.value) && (
                  <button type="button" className="fp-focus inline-flex items-center gap-1 mt-1.5 text-xs text-link hover:underline"
                    disabled={busy || rescan} onClick={() => chooseSource(index, source.id)}
                    title={t('mapping.hint')} aria-label={t('mapping.site') + ' · ' + label}>
                    <BookmarkIcon size={13} />{t('mapping.site')}
                  </button>
                )}
                {mapping ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink2">
                    <select
                      className="fp-focus max-w-full bg-sunken border border-line rounded-md text-ink py-1 px-1.5"
                      aria-label={t('mapping.scope', { field: label })}
                      value={mapping.scope}
                      disabled={busy || rescan || !row.canRemember || !selected}
                      onChange={e => update(index, { ...item, mapping: { ...mapping, scope: e.target.value as typeof mapping.scope } })}
                    >
                      <option value="once">{t('mapping.once')}</option>
                      {row.canRemember && <option value="site">{t('mapping.site')}</option>}
                      {row.canRemember && <option value="similar">{t('mapping.similar')}</option>}
                    </select>
                    {selected && mapping.scope !== 'once' && <span>{t('mapping.hint')}</span>}
                  </div>
                ) : row.remembered && (
                  <div className="mt-1 flex flex-wrap gap-x-2 items-center justify-between text-xs">
                    <span className={`inline-flex gap-1 items-center ${availableSource ? 'text-success' : 'text-warning'}`}>
                      <BookmarkIcon size={13} />{t(!availableSource ? 'mapping.missing' : row.shared ? 'mapping.similar' : 'mapping.saved')}
                    </span>
                    {onForget && (
                      <button
                        type="button"
                        className="fp-focus py-1 text-ink2 hover:text-danger hover:underline"
                        disabled={busy || rescan}
                        onClick={async () => {
                          const fallback = await onForget(row.id);
                          if (fallback) update(index, initialDraft(fallback));
                        }}
                      >
                        {t('mapping.forget')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!rows.length && !error && <p className="p-6 text-center text-sm text-ink2" role="status">{t('preview.empty')}</p>}
      <footer className="sticky bottom-0 bg-canvas shrink-0 border-t border-line px-4 py-3">
        {error && <p className="mb-2 text-xs text-danger" role="alert">{error}</p>}
        <div className="flex items-center gap-3">
          <button type="button" disabled={busy} className="fp-focus px-4 py-2.5 text-sm font-medium rounded-lg text-ink2 hover:bg-fill" onClick={onCancel}>
            {t('dialog.cancel')}
          </button>
          <button
            type="button"
            disabled={busy || (!rescan && !selected.length)}
            className="fp-focus flex-1 min-h-10 py-2 px-3 inline-flex items-center justify-center gap-1.5 text-sm font-semibold rounded-lg bg-primary hover:bg-primary-hover text-on-primary disabled:opacity-50"
            onClick={() => {
              if (rescan) onRefresh();
              else onApply(selected.map(({ selected: _, ...edit }) => edit));
            }}
          >
            {rescan ? t('preview.refresh') : (
              <><CheckIcon />{busy ? t('popup.filling') : t('preview.apply', { n: selected.length })}</>
            )}
          </button>
        </div>
      </footer>
    </main>
  );
}
