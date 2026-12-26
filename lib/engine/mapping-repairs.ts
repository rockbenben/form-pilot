import { combineMappings, type MatchingRule } from '@/lib/storage/mapping-store';
import { canonicalLabel } from './heuristic/custom-match';
import { crossSiteConflictOnly, diagnoseMappings } from './mapping-diagnostics';
import type { MappingSource } from './mapping-sources';

// Suggest an available reference, never a remembered answer value. Only the
// user's explicit Save can replace the missing source.
export function replacementSource(rule: MatchingRule, sources: MappingSource[]) {
  const contact = rule.sourceId.match(/^(basic\.(?:email|phone)):/)?.[1];
  if (contact) return sources.find(s => s.id === contact);
  if (!rule.label) return;
  const name = canonicalLabel(rule.label);
  if (!name) return;
  const matches = sources.filter(s => canonicalLabel(s.label) === name);
  if (matches.length === 1) return matches[0];
}

export type RepairMode = 'merge' | 'repair';

export type RepairChange = {
  index: number;
  checked: boolean;
} & (
  | { kind: 'merge'; members: number[] }
  | { kind: 'repair'; related: number[]; swappable: boolean; strategy: 'site' | 'disable' | 'replace'; missing: boolean; sourceId: string }
);

export function planRepairs(
  mode: RepairMode, rules: MatchingRule[], indices: number[],
  sources: MappingSource[], catalog: ReadonlyMap<string, MappingSource>,
): RepairChange[] {
  const diagnostics = diagnoseMappings(rules, catalog);
  const pending = new Set(indices);
  const changes: RepairChange[] = [];

  if (mode === 'merge') {
    // Each connected group is one selectable change. Keeping every original
    // target means even a chain of overlapping forms retains its own scopes.
    for (const index of pending) {
      const members = [index];
      pending.delete(index);
      for (const member of members) {
        for (const next of diagnostics[member].duplicate) {
          if (pending.delete(next)) members.push(next);
        }
      }
      if (members.length > 1) changes.push({ kind: 'merge', index, members, checked: true });
    }
    return changes;
  }

  // Protect anything outside the selection. Among selected matches prefer
  // usable sources, then the most recently recorded rule.
  const order = [...pending].sort((a, b) =>
    Number(diagnostics[a].invalid) - Number(diagnostics[b].invalid) || b - a);
  const kept = new Set(rules.map((_, i) => i).filter(i => !pending.has(i)));
  const narrowed = new Set<number>();
  for (const index of order) {
    const rule = rules[index];
    const { conflict, invalid } = diagnostics[index];
    const related = conflict.filter(i => kept.has(i) &&
      !(narrowed.has(i) && crossSiteConflictOnly(rule, rules[i])));
    const strategy = invalid && !sources.length && rule.enabled !== false ? 'disable'
      : !related.length ? 'replace'
      : related.every(i => crossSiteConflictOnly(rule, rules[i])) ? 'site' : 'disable';
    if (strategy === 'site') narrowed.add(index);
    if (strategy !== 'disable') kept.add(index);
    if (!related.length && !invalid) continue;
    const sourceId = invalid ? replacementSource(rule, sources)?.id ?? '' : rule.sourceId;
    changes.push({
      kind: 'repair', index, related, strategy, missing: invalid, sourceId,
      swappable: !invalid && conflict.length === 1 && pending.has(conflict[0]) &&
        !diagnostics[conflict[0]].invalid && diagnostics[conflict[0]].conflict.length === 1,
      checked: !!sourceId,
    });
  }
  return changes;
}

export function repairedMappings(rules: MatchingRule[], changes: RepairChange[]): MatchingRule[] {
  const result: (MatchingRule | null)[] = [...rules];
  for (const change of changes) {
    if (!change.checked) continue;
    const { index } = change;
    const rule = rules[index];
    if (change.kind === 'merge') {
      result[index] = combineMappings(change.members.map(i => rules[i]));
      for (const member of change.members) if (member !== index) result[member] = null;
    } else if (change.strategy === 'disable') {
      result[index] = { ...rule, enabled: false, sourceId: change.sourceId || rule.sourceId };
    } else {
      if (!change.sourceId) throw new Error('Missing replacement');
      const next = { ...rule, sourceId: change.sourceId };
      if (change.strategy === 'site') {
        next.scope = 'site';
        if (next.alternates) next.alternates = next.alternates.map(target => ({ ...target, scope: 'site' }));
      }
      result[index] = next;
    }
  }
  return result.filter(rule => rule !== null);
}
