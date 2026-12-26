import type { MappingSource } from '@/lib/engine/mapping-sources';
import type { TranslateFn } from '@/lib/i18n/core';
import { mappingDiff } from '@/lib/storage/mapping-diff';
import { ruleTargets, type MappingVersion, type MatchingRule } from '@/lib/storage/mapping-store';

export interface HistoryFilter {
  favorite?: boolean;
  pinned?: boolean;
  tag?: string;
  query: string;
  action: string;
  from: string;
  to: string;
}

export const emptyFilter: HistoryFilter = { query: '', action: '', from: '', to: '' };

/** Index each operation against its actual predecessor, even when filters hide it. */
export function historyIndex(
  versions: MappingVersion[], catalog: ReadonlyMap<string, MappingSource>, t: TranslateFn,
): string[] {
  function describe(rule: MatchingRule) {
    const source = catalog.get(rule.sourceId);
    return [
      rule.sourceId, source?.group, source?.label ?? t('rules.invalid'),
      t(rule.enabled === false ? 'rules.disabled' : 'rules.enabled'),
      ...ruleTargets(rule).flatMap(target => [
        target.site, target.label ?? t('rules.legacy'), target.field, t('rules.' + target.scope),
      ]),
    ].join(' ');
  }

  return versions.map((version, i) => {
    const changed = i === 0 || version.archived || version.action === 'initial' ? version.rules : mappingDiff(versions[i - 1].rules, version.rules)
      .flatMap(change => [...change.before, ...change.after]);
    return [
      'V' + version.version, t('history.' + version.action),
      version.targetVersion === undefined ? '' : 'V' + version.targetVersion,
      version.note, ...(version.tags ?? []), ...changed.map(describe),
    ].join(' ').normalize('NFKC').toLowerCase();
  });
}

// Compare local calendar days as shown by the dashboard, without a UTC shift.
function localDay(time: number) {
  const date = new Date(time);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function filterHistory(versions: MappingVersion[], index: string[], filter: HistoryFilter): MappingVersion[] {
  const { from, to, action, query } = filter;
  const terms = query.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
  return versions.filter((version, i) => {
    if (filter.favorite && !version.favorite || filter.pinned && !version.pinned) return false;
    if (filter.tag && !version.tags?.some(tag => tag.toLowerCase() === filter.tag?.toLowerCase())) return false;
    if (action && version.action !== action) return false;
    if (from || to) {
      if (!version.time) return false;
      const day = localDay(version.time);
      if ((from && day < from) || (to && day > to)) return false;
    }
    return terms.every(term => index[i]?.includes(term));
  }).reverse();
}
