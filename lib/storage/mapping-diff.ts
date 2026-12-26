import { MAX_TARGETS, type MappingVersion } from './mapping-journal';
import type { MatchingRule, RuleTarget } from './mapping-store';

type Change = { before: MatchingRule[]; after: MatchingRule[]; orderOnly?: boolean };

const targets = (rule: MatchingRule) => [rule, ...(rule.alternates ?? [])];
const identity = (t: RuleTarget) => JSON.stringify([t.site, t.field, t.peers]);
const signature = (rule: MatchingRule) => JSON.stringify([
  rule.sourceId, rule.enabled !== false, targets(rule).map(t => [identity(t), t.scope, t.label]),
]);

export function mappingDiff(before: MatchingRule[], after: MatchingRule[]): Change[] {
  // Cancel exact matches one at a time. Legacy snapshots may contain identical copies.
  const signatures = new Map([...before, ...after].map(rule => [rule, signature(rule)] as const));
  const key = (rule: MatchingRule) => signatures.get(rule)!;
  // Reserve equal slots first so editing one of several identical copies
  // leaves the other copies at their original priority.
  const stationary = after.map((rule, i) => i < before.length && key(before[i]) === key(rule));
  const unmatched = after.map((rule, i) => stationary[i] ? '' : key(rule));
  const removed = before.filter((rule, i) => {
    if (stationary[i]) return false;
    const match = unmatched.indexOf(key(rule));
    if (match < 0) return true;
    unmatched[match] = '';
    return false;
  });
  const added = after.filter((_, index) => unmatched[index]);

  // Connected targets make a merge, split or partial edit a single comparison.
  const rows = [...removed, ...added];
  const keys = rows.map(rule => targets(rule).map(identity));
  const byTarget = new Map<string, number[]>();
  keys.forEach((ids, i) => {
    for (const id of ids) {
      if (!byTarget.has(id)) byTarget.set(id, []);
      byTarget.get(id)!.push(i);
    }
  });
  const changes: Change[] = [];
  const seen = new Set<number>();
  rows.forEach((_, i) => {
    if (seen.has(i)) return;
    const group = new Set([i]);
    for (const index of group) {
      seen.add(index);
      for (const key of keys[index]) {
        for (const neighbor of byTarget.get(key) ?? []) group.add(neighbor);
        byTarget.delete(key);
      }
    }
    changes.push({
      before: removed.filter((_, index) => group.has(index)),
      after: added.filter((_, index) => group.has(removed.length + index)),
    });
  });
  // A restore can change both content and the relative priority of other rows.
  // Exclude indistinguishable copies of changed rows when checking relative order.
  const changed = new Set(rows.map(key));
  const unchanged = (rule: MatchingRule) => !changed.has(key(rule));
  const retained = before.filter(unchanged);
  const kept = after.filter(unchanged);
  const moved = retained.map((rule, i) => key(rule) !== key(kept[i]));
  if (moved.some(Boolean)) changes.push({
    before: retained.filter((_, i) => moved[i]),
    after: kept.filter((_, i) => moved[i]),
    orderOnly: true,
  });
  return changes;
}

/** Apply exactly the checked groups from mappingDiff(current, target). */
export function restoreSelection(
  current: MatchingRule[], target: MatchingRule[], indices: readonly number[],
): MatchingRule[] | null {
  // The journal interns rows. Give every occurrence its own identity for
  // placement, even when two legacy copies reference the same object.
  const live = current.map(rule => ({ ...rule }));
  const historical = target.map(rule => ({ ...rule }));
  const changes = mappingDiff(live, historical);
  if (!Array.isArray(indices) || !indices.length || new Set(indices).size !== indices.length ||
      [...indices].some(i => !Number.isInteger(i) || i < 0 || i >= changes.length)) return null;
  if (indices.length === changes.length) return target.flatMap(targets).length <= MAX_TARGETS ? target.slice() : null;

  // Reuse each group's slots for edits, priority changes and merges. Extra
  // rows from additions or splits are inserted in historical order below.
  const slots: (MatchingRule | null)[] = live.slice();
  const insert = new Set<MatchingRule>();
  for (const i of indices) {
    const { before, after } = changes[i];
    before.forEach((row, j) => { slots[live.indexOf(row)] = after[j] ?? null; });
    for (const row of after.slice(before.length)) insert.add(row);
  }
  const kept = slots.filter(rule => rule !== null);
  if (kept.flatMap(targets).length + [...insert].flatMap(targets).length > MAX_TARGETS) return null;
  if (!insert.size) return kept;

  // Keep the relative order of unchecked rows even if the target version
  // gives them another priority. An edited neighbor can still be an anchor.
  return insertAtNeighbors(kept, historical, row => insert.has(row));
}

export function undoExceedsLimit(current: MatchingRule[], before: MatchingRule[], after: MatchingRule[]) {
  const count = (rules: MatchingRule[]) => rules.flatMap(targets).length;
  return count(current) - count(after) + count(before) > MAX_TARGETS;
}

/** Reverse one change without rolling back unrelated edits made since then. */
export function undoVersion(versions: readonly MappingVersion[], targetIndex: number): MatchingRule[] | null {
  if (!Number.isInteger(targetIndex) || targetIndex <= 0 || targetIndex >= versions.length) return null;
  if (versions[targetIndex].archived || versions[targetIndex].action === 'initial') return null;
  const before = versions[targetIndex - 1].rules;
  const after = versions[targetIndex].rules;
  const changes = mappingDiff(before, after);
  if (!changes.length) return null;
  const current = versions[versions.length - 1].rules;
  if (undoExceedsLimit(current, before, after)) return null;
  if (targetIndex === versions.length - 1) return before.slice();
  const keys = new Set(changes.flatMap(c => [...c.before, ...c.after]).flatMap(targets).map(identity));
  const affected = (rule: MatchingRule) => targets(rule).some(t => keys.has(identity(t)));

  // Check intermediate versions too, including priority changes and reverted edits.
  for (let i = targetIndex + 1; i < versions.length; i++) {
    // Removed intermediate operations may have touched the same target.
    if (versions[i].archived || versions[i].action === 'initial') return null;
    const later = mappingDiff(versions[i - 1].rules, versions[i].rules);
    if (later.some(c => c.before.some(affected) || c.after.some(affected))) return null;
  }

  // For in-place edits preserve each current slot, even if neighbors have moved.
  const layout = (rules: MatchingRule[]) => JSON.stringify(rules.map(rule => targets(rule).map(identity)));
  if (layout(before) === layout(after)) {
    const previous = before.filter(affected);
    let index = 0;
    return current.map(rule => affected(rule) ? previous[index++] : rule);
  }

  // Surviving neighbors anchor restored rows even if they were edited or merged.
  return insertAtNeighbors(current.filter(rule => !affected(rule)), before, affected);
}

function insertAtNeighbors(retained: MatchingRule[], before: MatchingRule[], affected: (rule: MatchingRule) => boolean) {
  const anchors = retained.map(rule => targets(rule).map(identity));
  const result: MatchingRule[] = [];
  let slot = 0;
  let pending: MatchingRule[] = [];
  for (const rule of before) {
    if (affected(rule)) {
      pending.push(rule);
      continue;
    }
    const ids = targets(rule).map(identity);
    const next = anchors.findIndex((keys, i) => i >= slot && keys.some(id => ids.includes(id)));
    if (next < 0) continue;
    result.push(...retained.slice(slot, next), ...pending, retained[next]);
    slot = next + 1;
    pending = [];
  }
  result.push(...pending, ...retained.slice(slot));
  return result;
}
