import React, { useState } from 'react';
import type { MappingSource } from '@/lib/engine/mapping-sources';
import { useI18n } from '@/lib/i18n';
import type { mappingDiff } from '@/lib/storage/mapping-diff';
import { ruleTargets, sameTarget, type MappingVersion, type MatchingRule } from '@/lib/storage/mapping-store';

type Catalog = ReadonlyMap<string, MappingSource>;

export default function HistoryDiff({ changes, catalog, selected, onSelect }: {
  changes: ReturnType<typeof mappingDiff>;
  catalog: Catalog;
  selected?: readonly number[];
  onSelect: (indices: number[]) => void;
}) {
  const { t } = useI18n();
  return (
    <ol className="space-y-3">
      {changes.map(({ before, after, orderOnly }, i) => {
        const kind = orderOnly ? 'order' : !before.length ? 'added' : !after.length ? 'removed' : 'changed';
        const checked = selected?.includes(i);
        const names = [...new Set([...before, ...after].flatMap(ruleTargets).map(r => r.label ?? r.field))];
        return (
          <li key={i} className={'rounded-lg border overflow-hidden ' + (checked ? 'border-link/50' : 'border-line')}>
            <label className={'flex items-center gap-2 px-3 py-2 text-xs font-medium ' +
              (selected ? 'cursor-pointer hover:bg-fill ' : '') + (checked ? 'bg-tint text-link' : 'bg-sunken')}>
              {selected && (
                <input type="checkbox" className="size-4 accent-primary" checked={checked}
                  aria-label={t('history.' + kind) + ' · ' + (i + 1) + ' · ' + names.join(' / ')}
                  onChange={() => onSelect(checked ? selected.filter(n => n !== i) : [...selected, i])} />
              )}
              <span className="text-ink2 tabular-nums">{i + 1} / {changes.length}</span>
              {t('history.' + kind)}
            </label>
            <div className={before.length && after.length ? 'grid sm:grid-cols-2' : ''}>
              {before.length > 0 && <RuleList label={t('rules.before')} rules={before} compare={after} catalog={catalog} />}
              {after.length > 0 && <RuleList label={t('rules.after')} rules={after} compare={before} catalog={catalog} />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function VersionRules({ version, catalog }: { version: MappingVersion; catalog: Catalog }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={e => setOpen(e.currentTarget.open)} className="rounded-lg border border-line">
      <summary className="fp-focus cursor-pointer p-3 font-medium text-link">
        V{version.version} · {t('rules.tab')} ({version.rules.length})
      </summary>
      {open && <RuleList label={t('rules.allStatus')} rules={version.rules} catalog={catalog} />}
    </details>
  );
}

export function RuleList({ rules, compare = [], catalog, label }: {
  rules: MatchingRule[];
  compare?: MatchingRule[];
  catalog: Catalog;
  label: string;
}) {
  const { t } = useI18n();
  const highlight = (changed: boolean) => changed ? 'font-semibold text-link bg-tint rounded px-1' : '';
  return (
    <div className="min-w-0 px-3 py-2.5 leading-normal space-y-2 even:bg-tint/30">
      <p className="text-ink2 text-xs font-medium">{label} · {rules.length}</p>
      {rules.map((rule, i) => {
        const source = catalog.get(rule.sourceId);
        const other = compare.length === 1 ? compare[0] : undefined;
        const targets = ruleTargets(rule);
        return (
          <div key={i} className="border-t border-line pt-2 [overflow-wrap:anywhere]">
            {targets.map((target, j) => {
              const match = other && ruleTargets(other).find(r => sameTarget(r, target));
              return (
                <div key={j} className="mb-1" title={[target.field, ...target.peers].join(' · ')}>
                  <bdi className={'font-semibold ' + highlight(!!match && match.label !== target.label)}>
                    {target.label ?? t('rules.legacy') + ' · ' + target.field}
                  </bdi>
                  <div className="text-ink2 text-xs">
                    <bdi dir="ltr">{target.site}</bdi> · <span className={highlight(!!match && match.scope !== target.scope)}>{t('rules.' + target.scope)}</span>
                  </div>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center gap-x-2 text-xs">
              <bdi className={source ? highlight(!!other && other.sourceId !== rule.sourceId) : 'text-warning'}>
                {source ? source.group + ' / ' + source.label : t('rules.invalid') + ' · ' + rule.sourceId}
              </bdi>
              <span className={highlight(!!other && (other.enabled === false) !== (rule.enabled === false))}>
                {t(rule.enabled === false ? 'rules.disabled' : 'rules.enabled')}
              </span>
            </div>
            {source && source.id !== source.path && <bdi className="text-ink2 text-[11px]">{rule.sourceId}</bdi>}
          </div>
        );
      })}
    </div>
  );
}
