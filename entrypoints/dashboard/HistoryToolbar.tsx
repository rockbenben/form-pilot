import React from 'react';
import { useI18n } from '@/lib/i18n';
import type { MappingVersion as Version } from '@/lib/storage/mapping-store';
import { SearchIcon } from '@/lib/ui/icons';
import { emptyFilter, type HistoryFilter } from './history-filter';

export type Pair = { base: string; target: string };

const input = 'fp-input min-w-0 text-xs! h-9 px-2!';
const button = 'fp-focus text-xs font-medium text-link px-2 py-2 hover:bg-tint rounded-lg';

export function HistoryToolbar({ versions, filter, onFilter, compare }: {
  versions: Version[];
  filter: HistoryFilter;
  onFilter: (filter: HistoryFilter) => void;
  compare: () => void;
}) {
  const { t } = useI18n();
  const actions = [...new Set(versions.map(v => v.action))];
  return (
    <div className="grid grid-cols-2 md:grid-cols-[minmax(0,1fr)_9rem_9rem_9rem_auto] items-end gap-2 px-3 sm:px-5 py-3 border-b border-line text-[11px] text-ink2">
      <label className="relative min-w-0 col-span-2 md:col-span-1">
        <span className="hidden md:block mb-1">{t('history.keyword')}</span>
        <SearchIcon size={16} className="absolute start-2.5 bottom-2.5 text-ink2 pointer-events-none" />
        <input type="search" className="fp-input h-9 ps-8! text-xs!" value={filter.query}
          aria-label={t('history.search')} placeholder={t('history.search')}
          onChange={e => onFilter({ ...filter, query: e.target.value })} />
      </label>
      <label className="min-w-0">
        <span className="hidden md:block mb-1">{t('history.action')}</span>
        <select className={input} value={filter.action} aria-label={t('history.action')}
          onChange={e => onFilter({ ...filter, action: e.target.value })}>
          <option value="">{t('history.all')}</option>
          {actions.map(action => <option key={action} value={action}>{t('history.' + action)}</option>)}
        </select>
      </label>
      {(['from', 'to'] as const).map(key => (
        <label key={key} className="min-w-0 text-[11px] text-ink2 order-last md:order-none">
          {t('history.' + key)}
          <input className={input + ' block mt-1 [color-scheme:light_dark]'} type="date" value={filter[key]}
            onChange={e => onFilter({ ...filter, [key]: e.target.value })} />
        </label>
      ))}
      <button type="button" onClick={compare} disabled={versions.length < 2}
        className="fp-focus flex items-center justify-center gap-1.5 min-h-9 text-xs font-semibold text-link bg-tint hover:bg-fill px-3 rounded-lg disabled:opacity-50">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinejoin="round">
          <path d="M3 5h6v14H3zM15 5h6v14h-6z" />
        </svg>
        {t('history.compare')}
      </button>
    </div>
  );
}

export function CompareBar({ versions, base, target, describe, onChange }: {
  versions: Version[];
  base: Version;
  target: Version;
  describe: (version: Version) => string;
  onChange: (pair?: Pair) => void;
}) {
  const { t } = useI18n();
  const swap = () => onChange({ base: target.id, target: base.id });
  const picker = (key: keyof Pair, value: Version) => (
    <label className="min-w-0 text-xs font-medium text-ink2">
      {t('history.' + key)}
      <select className={input + ' block mt-1'} value={value.id} aria-label={t('history.' + key)}
        onChange={e => onChange({ base: base.id, target: target.id, [key]: e.target.value })}>
        {versions.map(v => (
          <option key={v.id} value={v.id} disabled={v === (key === 'base' ? target : base)}>{describe(v)}</option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="px-3 sm:px-5 py-3 border-b border-line bg-sunken/60">
      <div className="flex items-center justify-between gap-2 mb-1">
        <h3 className="font-semibold text-sm">{t('history.compare')}</h3>
        <button className={button} onClick={() => onChange()}>{t('history.endCompare')}</button>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
        {picker('base', base)}
        <button className={button} onClick={swap} aria-label={t('history.swap')} title={t('history.swap')}>
          <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 8h17l-4-4M21 16H4l4 4" />
          </svg>
        </button>
        {picker('target', target)}
      </div>
    </div>
  );
}

export function FilterSummary({ count, total, onFilter }: {
  count: number;
  total: number;
  onFilter: (filter: HistoryFilter) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-between gap-1 mb-2 text-xs">
      <span role="status" className="text-ink2 tabular-nums">{count} / {total}</span>
      <button className={button} onClick={() => onFilter(emptyFilter)}>{t('rules.clear')}</button>
    </div>
  );
}
