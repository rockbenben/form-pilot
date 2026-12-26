import React, { useMemo, useState } from 'react';
import Dialog, { DialogActions } from '@/components/popup/Dialog';
import { diagnoseMappings } from '@/lib/engine/mapping-diagnostics';
import type { RepairMode } from '@/lib/engine/mapping-repairs';
import type { MappingSource } from '@/lib/engine/mapping-sources';
import { useI18n } from '@/lib/i18n';
import { batchMappings, ruleTargets, type BatchAction, type MatchingRule } from '@/lib/storage/mapping-store';
import { EditIcon, GlobeIcon, SearchIcon, TrashIcon } from '@/lib/ui/icons';

const issues = ['duplicate', 'conflict', 'invalid'] as const;
const filters = ['allStatus', 'enabled', 'disabled', ...issues] as const;
type Filter = typeof filters[number];
type Issue = typeof issues[number];
const colors = {
  duplicate: 'text-warning bg-warn-bg',
  conflict: 'text-danger bg-danger-bg',
  invalid: 'text-warning bg-warn-bg',
};

export interface Selection {
  action: 'edit' | 'delete';
  rule: MatchingRule;
  field: string;
  index: number;
  issue?: Issue;
}

interface Props {
  profileId: string | null;
  rules: MatchingRule[];
  catalog: ReadonlyMap<string, MappingSource>;
  onRepair: (mode: RepairMode, indices: number[]) => void;
  onOpen: (selection: Selection) => void;
  onDone: (changed: boolean) => void;
}

interface Batch {
  snapshot: MatchingRule[];
  indices: number[];
  step: 'select' | 'confirm' | 'saving' | 'failed';
  action?: BatchAction;
}

export default function RuleTable({ profileId, rules, catalog, onOpen, onRepair, onDone }: Props) {
  const { t } = useI18n();
  const panel = React.useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('');
  const [filter, setFilter] = useState<Filter>('allStatus');
  const [group, setGroup] = useState<{ snapshot: MatchingRule[]; indices: number[] }>();
  const [batch, setBatch] = useState<Batch>();
  const busy = batch?.step === 'saving';
  const related = group?.snapshot === rules ? group.indices : undefined;

  // Diagnose the complete profile before filtering. A search may hide the other
  // half of a conflict, but it should not hide the warning on this row.
  const all = useMemo(() => {
    const diagnostics = diagnoseMappings(rules, catalog);
    return rules.map((rule, index) => {
      const { duplicate, conflict, invalid } = diagnostics[index];
      const flags: Record<Filter, boolean> = {
        allStatus: true, enabled: rule.enabled !== false, disabled: rule.enabled === false,
        duplicate: !!duplicate.length, conflict: !!conflict.length, invalid,
      };
      const field = rule.label || t('rules.legacy') + ' · ' + rule.field.split(':')[1];
      const source = catalog.get(rule.sourceId);
      const targets = ruleTargets(rule);
      const scopeText = [...new Set(targets.map(target => t('rules.' + target.scope)))].join(' / ');
      const text = [field, rule.field, ...targets.flatMap(target => [target.label, target.site]), rule.sourceId, source?.label ?? t('mapping.missing'),
        source?.group, scopeText].join(' ').toLowerCase();
      return { rule, index, field, source, scopeText, text, flags, duplicate, conflict };
    });
  }, [rules, catalog, t]);
  const terms = query.trim().toLowerCase().split(/\s+/);
  const matches = all.filter(({ rule, text, index }) => (!scope || ruleTargets(rule).some(target => target.scope === scope))
    && (!related || related.includes(index)) && terms.every(term => text.includes(term)));
  const rows = matches.filter(row => row.flags[filter]).reverse();
  // Selection refers to one storage snapshot, never the visual sort order.
  const selected = batch?.snapshot === rules ? rows.filter(row => batch.indices.includes(row.index)) : [];
  const n = selected.length;
  const candidates = n ? selected : rows;
  const included = new Set(candidates.map(row => row.index));
  const canMerge = candidates.some(row => row.duplicate.some(i => included.has(i)));
  const canRepair = candidates.some(row => row.flags.conflict || row.flags.invalid);
  const confirming = batch?.action === 'delete' && n > 0;
  const issue = issues.find(key => key === filter);

  function select(indices: number[]) {
    setBatch(indices.length ? { indices, snapshot: rules, step: 'select' } : undefined);
  }

  function changeFilter(next: Filter, indices?: number[]) {
    setFilter(next);
    setBatch(undefined);
    setGroup(indices && { snapshot: rules, indices });
    if (indices) {
      setQuery('');
      setScope('');
    }
  }

  function clearFilters() {
    setQuery('');
    setScope('');
    changeFilter('allStatus');
  }

  async function apply(action: BatchAction) {
    if (!batch || !n || busy) return;
    const indices = selected.map(row => row.index);
    setBatch({ ...batch, step: 'saving', action });
    try {
      const changed = await batchMappings(profileId, batch.snapshot, indices, action);
      setBatch(undefined);
      onDone(changed);
    } catch {
      setBatch({ ...batch, step: 'failed', action });
    }
  }

  function inspect(kind: Issue, row: typeof all[number]) {
    if (kind === 'invalid') {
      onOpen({ action: 'edit', rule: row.rule, field: row.field, index: row.index });
      return;
    }
    changeFilter(kind, [row.index, ...row[kind]]);
    if (panel.current && panel.current.getBoundingClientRect().top < 0) panel.current.scrollIntoView();
  }

  return (
    <div ref={panel} className="fp-card scroll-mt-28 md:scroll-mt-16">
      <div className="flex flex-col sm:flex-row gap-3 p-4 pb-3">
        <label className="relative min-w-0 flex-1">
          <SearchIcon size={18} className="absolute start-3 top-1/2 -translate-y-1/2 text-ink2" />
          <input type="search" className="fp-input ps-10!" placeholder={t('rules.search')} aria-label={t('rules.search')}
            value={query} onChange={e => { setQuery(e.target.value); setBatch(undefined); }} />
        </label>
        <div className="sm:max-w-[36%]">
          <select className="fp-input" aria-label={t('rules.scope')} value={scope}
            onChange={e => { setScope(e.target.value); setBatch(undefined); }}>
            <option value="">{t('rules.all')}</option>
            <option value="site">{t('rules.site')}</option>
            <option value="similar">{t('rules.similar')}</option>
          </select>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 px-4 pb-3">
        {filters.map(key => {
          const count = matches.filter(row => row.flags[key]).length;
          return (
            <button key={key} aria-pressed={key === filter} onClick={() => changeFilter(key)}
              className="fp-focus inline-flex gap-1.5 items-center rounded-lg py-1.5 px-2.5 text-xs text-ink2 hover:bg-fill aria-pressed:bg-tint aria-pressed:text-link aria-pressed:font-semibold">
              {t('rules.' + key)}
              <span className="tabular-nums">{count}</span>
            </button>
          );
        })}
      </div>
      {issue && rows.length > 0 && (
        <div className="mx-4 mb-3 rounded-lg bg-sunken p-3 text-xs leading-relaxed">
          <strong className="me-2">{t('rules.suggestion')}</strong>
          {t('rules.' + issue + 'Hint')}
        </div>
      )}
      {related && (
        <div className="px-4 pb-3 text-xs flex gap-3 items-center">
          <span>{t('rules.related')} · {related.length}</span>
          <button className="fp-focus text-link" onClick={clearFilters}>{t('rules.clear')}</button>
        </div>
      )}
      {!rows.length ? (
        <div className="border-t border-line text-center py-10 text-sm">
          <p>{t('savedPages.search.empty')}</p>
          <button onClick={clearFilters} className="mt-2 fp-focus text-link">{t('rules.clear')}</button>
        </div>
      ) : (
        <>
          <div className={'sticky top-[103px] md:top-[55px] z-10 flex flex-wrap items-center gap-2 px-4 py-2 border-y border-line text-xs min-h-11 ' + (n ? 'bg-tint' : 'bg-canvas')}>
            <label className="flex items-center gap-3 cursor-pointer min-h-7">
              <input type="checkbox" className="size-4 accent-primary" aria-label={t('rules.selectAll')}
                ref={el => { if (el) el.indeterminate = n > 0 && n < rows.length; }}
                checked={n === rows.length} disabled={busy}
                onChange={e => select(e.target.checked ? rows.map(row => row.index) : [])} />
              <span aria-live="polite" className="font-medium">
                {n ? t('rules.selected', { n }) : t('rules.selectAll') + ' · ' + rows.length}
              </span>
            </label>
            {(canMerge || canRepair) && (
              <div className="flex flex-wrap gap-2 ms-auto">
                {canMerge && (
                  <button className="fp-focus rounded-lg border border-line px-3 py-1.5 bg-canvas hover:bg-fill font-semibold text-link"
                    disabled={busy} onClick={() => onRepair('merge', [...included])}>
                    {t('rules.merge')}
                  </button>
                )}
                {canRepair && (
                  <button className="fp-focus rounded-lg bg-primary text-on-primary hover:bg-primary-hover px-3 py-1.5 font-semibold"
                    disabled={busy} onClick={() => onRepair('repair', [...included])}>
                    {t('rules.repair')}
                  </button>
                )}
              </div>
            )}
            {n > 0 && <>
              <button className="fp-focus text-ink2 hover:underline px-1" disabled={busy} onClick={() => select([])}>
                {t('rules.clearSelection')}
              </button>
              <div className="flex flex-wrap gap-1.5">
                {(['enable', 'disable'] as const).map(action => (
                  <button key={action}
                    className="fp-focus rounded-lg border border-line bg-canvas px-3 py-1.5 font-medium hover:bg-fill disabled:opacity-40"
                    disabled={busy || !selected.some(row => action === 'enable' ? row.flags.disabled : row.flags.enabled)}
                    onClick={() => apply(action)}>
                    {t('rules.' + action)}
                  </button>
                ))}
                <button className="fp-focus inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-danger hover:bg-danger-bg font-medium"
                  disabled={busy} onClick={() => setBatch({ snapshot: rules, indices: selected.map(row => row.index), step: 'confirm', action: 'delete' })}>
                  <TrashIcon size={15} />{t('resume.delete')}
                </button>
              </div>
              {batch?.step === 'failed' && !confirming && <span role="alert" className="text-danger">{t('status.saveFailed')}</span>}
            </>}
          </div>
          <table className="w-full table-fixed text-start text-sm block sm:table">
            <thead className="hidden sm:table-header-group bg-sunken/70 text-ink2 text-xs">
              <tr>
                <th className="w-9" aria-label={t('rules.selectAll')} />
                {[t('rules.field'), t('rules.source'), t('rules.scope'), t('savedPages.column.actions')].map((label, i) =>
                  <th key={label} scope="col" className={'font-medium py-2 px-3 ' + (i === 3 ? 'w-32 text-end' : 'text-start')}>{label}</th>)}
              </tr>
            </thead>
            <tbody className="block sm:table-row-group">
              {rows.map(row => {
                const { rule, field, source, scopeText, index, flags } = row;
                const checked = selected.includes(row);
                return (
                  <tr key={index} className={'grid grid-cols-[2rem_1fr_1fr] gap-y-2 py-3 sm:table-row border-t border-line [overflow-wrap:anywhere] ' +
                    (checked ? 'bg-tint/60' : 'hover:bg-sunken/50')}>
                    <td className="ps-4 row-span-2">
                      <input type="checkbox" className="size-4 accent-primary cursor-pointer"
                        aria-label={field + ' · ' + rule.site}
                        checked={checked} disabled={busy} onChange={e => select(e.target.checked
                          ? [...selected.map(r => r.index), index] : selected.filter(r => r !== row).map(r => r.index))} />
                    </td>
                    <td className="px-3 sm:py-4">
                      <span className="sm:hidden text-xs text-ink2 block mb-1">{t('rules.field')}</span>
                      <bdi className="font-medium">{field}</bdi>
                      <span className="flex items-center gap-1 mt-1 text-xs text-ink2" title={rule.site}>
                        <GlobeIcon size={13} className="shrink-0" /><bdi dir="ltr">{rule.site.replace(/^https?:\/\//, '')}</bdi>
                      </span>
                      {rule.alternates && (
                        <details className="mt-1 text-xs text-ink2">
                          <summary className="cursor-pointer text-link">{t('rules.merged')} · {1 + rule.alternates.length}</summary>
                          {rule.alternates.map((target, i) => (
                            <div key={i} className="mt-1">
                              <bdi>{target.label ?? target.field}</bdi> · <bdi dir="ltr">{target.site}</bdi> · {t('rules.' + target.scope)}
                            </div>
                          ))}
                        </details>
                      )}
                    </td>
                    <td className="px-3 sm:py-4">
                      <span className="sm:hidden text-xs text-ink2 block mb-1">{t('rules.source')}</span>
                      <bdi className={source ? '' : 'text-warning'}>{source?.label ?? t('mapping.missing')}</bdi>
                      <div className="text-xs text-ink2 mt-1"><bdi>{source?.group ?? rule.sourceId}</bdi></div>
                    </td>
                    <td className="px-3 self-center text-xs">
                      <div>{scopeText}</div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span className={'inline-flex items-center gap-1.5 ' + (flags.disabled ? 'text-ink2' : 'text-success')}>
                          <span className="size-1.5 rounded-full bg-current" />{t(flags.disabled ? 'rules.disabled' : 'rules.enabled')}
                        </span>
                        {issues.filter(key => flags[key]).map(key => (
                          <button key={key} className={'fp-focus rounded px-1.5 py-0.5 hover:underline ' + colors[key]}
                            title={t('rules.' + key + 'Hint')} onClick={() => inspect(key, row)}>
                            {t('rules.' + key)}{key !== 'invalid' && ' · ' + (row[key].length + 1)}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 self-center">
                      <div className="flex justify-end gap-1">
                        <button aria-label={t('rules.edit') + ' · ' + field} className="fp-focus inline-flex items-center gap-1 rounded-lg p-1.5 text-link text-xs font-medium hover:bg-tint"
                          onClick={() => onOpen({ action: 'edit', rule, field, index, issue: flags.conflict ? 'conflict' : flags.duplicate ? 'duplicate' : undefined })}>
                          <EditIcon size={15} />{t('rules.edit')}
                        </button>
                        <button className="fp-focus p-2 text-ink2 rounded-lg hover:bg-danger-bg hover:text-danger"
                          title={t('resume.delete')} aria-label={t('resume.delete') + ' · ' + field}
                          onClick={() => onOpen({ action: 'delete', rule, field, index })}>
                          <TrashIcon size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
      {confirming && (
        <Dialog title={t('rules.batchDelete', { n })} width="w-[28rem]" dismissLabel={t('import.close')}
          onClose={() => { if (!busy) select(batch.indices); }}
          footer={<DialogActions cancelLabel={t('dialog.cancel')} confirmLabel={t('resume.delete')}
            disabled={busy} onCancel={() => { if (!busy) select(batch.indices); }} onConfirm={() => apply('delete')} />}>
          <div className="p-5 overflow-y-auto text-sm">
            <p>{t('rules.keepData')}</p>
            <ul className="mt-3 divide-y divide-line text-xs [overflow-wrap:anywhere]">
              {selected.map(({ index, field, rule, source }) => (
                <li className="py-2" key={index}>
                  <bdi className="font-semibold">{field}</bdi> · <bdi>{source?.label ?? rule.sourceId}</bdi>
                  {ruleTargets(rule).map((target, i) => (
                    <div className="mt-1 text-ink2" key={i}><bdi dir="ltr">{target.site}</bdi> · {target.label ?? target.field}</div>
                  ))}
                </li>
              ))}
            </ul>
            {batch.step === 'failed' && <p role="alert" className="text-danger">{t('status.saveFailed')}</p>}
          </div>
        </Dialog>
      )}
    </div>
  );
}
