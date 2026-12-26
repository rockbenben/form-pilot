import { ruleTargets, type FieldTarget, type MatchingRule } from '@/lib/storage/mapping-store';

export const STRONG_OVERLAP = 0.75;

/** A merge shares the source and enabled flag, never a target's scope or peers. */
export function mappingVariants(rule: MatchingRule): MatchingRule[] {
  if (!rule.alternates?.length) return [rule];
  return ruleTargets(rule).map(({ site, field, peers, scope, label }) => ({
    site, field, peers, scope, label, sourceId: rule.sourceId, enabled: rule.enabled,
  }));
}

/** Zero means the rule is ineligible. Local priority is applied separately. */
export function mappingOverlap(target: FieldTarget, rule: MatchingRule): number {
  if (rule.enabled === false || rule.field !== target.field) return 0;
  const local = rule.site === target.site;
  if (!local && (rule.scope !== 'similar' || !target.field.startsWith('label:'))) return 0;
  // Targets and stored peers are sorted, so counting matches takes one pass.
  let common = 0;
  let i = 0;
  for (const peer of rule.peers) {
    while (i < target.peers.length && target.peers[i] < peer) i++;
    if (target.peers[i] === peer) common++;
  }
  if (!common && (!local || (rule.peers.length && target.peers.length))) return 0;
  // Include the target itself, but crossing sites requires at least one other match.
  const overlap = (common + 1) / (Math.max(target.peers.length, rule.peers.length) + 1);
  return overlap >= (local ? 0.5 : STRONG_OVERLAP) ? overlap : 0;
}

interface MappingDiagnosis {
  duplicate: number[];
  conflict: number[];
  invalid: boolean;
}

// A single local conflict means narrowing cross-site scope cannot fix the pair.
function pairOverlap(left: MatchingRule[], right: MatchingRule[]) {
  let shared = false;
  for (const a of left) {
    if (a.enabled === false) continue;
    for (const b of right) {
      // A site-only override cannot compete with a shared rule on a third site.
      if (a.site !== b.site && a.scope !== 'similar') continue;
      const overlap = mappingOverlap(a, b);
      if (!overlap) continue;
      // For equal-sized contexts the common subset alone would tie both scores.
      const tie = a.sourceId !== b.sourceId && a.peers.length === b.peers.length;
      if (overlap < STRONG_OVERLAP && !tie) continue;
      if (a.site === b.site) return 'local';
      shared = true;
    }
  }
  return shared ? 'shared' : undefined;
}

export function crossSiteConflictOnly(a: MatchingRule, b: MatchingRule): boolean {
  return a.sourceId !== b.sourceId && pairOverlap(mappingVariants(a), mappingVariants(b)) === 'shared';
}

/** Compare the whole profile, never just the rows visible after filtering.
 * Each link is the other rule's original index, including identical legacy copies.
 */
export function diagnoseMappings(rules: MatchingRule[], catalog: ReadonlyMap<string, unknown>): MappingDiagnosis[] {
  const issues: MappingDiagnosis[] = rules.map(rule => ({
    duplicate: [], conflict: [], invalid: !catalog.has(rule.sourceId),
  }));
  const variants = rules.map(mappingVariants);
  for (const [i, a] of rules.entries()) {
    if (a.enabled === false) continue;
    for (let j = i + 1; j < rules.length; j++) {
      const b = rules[j];
      if (a.field !== b.field || b.enabled === false || !pairOverlap(variants[i], variants[j])) continue;
      const kind = a.sourceId === b.sourceId ? 'duplicate' : 'conflict';
      issues[i][kind].push(j);
      issues[j][kind].push(i);
    }
  }
  return issues;
}
