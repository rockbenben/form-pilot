import type { FieldTarget, MatchingRule } from '@/lib/storage/mapping-store';
import type { PlannedField } from './fill-plan';
import { mappingOverlap, STRONG_OVERLAP } from './mapping-diagnostics';

export interface MatchEvidence {
  level: 'high' | 'medium' | 'low';
  reason: 'local' | 'similar' | 'learned' | 'label' | 'conflict' | 'memory' | 'profile' | 'saved' | 'unknown' | 'manual';
  common?: number;
  /** Form overlap, not a probability. */
  overlap?: number;
  site?: string;
  ask?: boolean;
}

export function stronger(a: MatchEvidence, b: MatchEvidence) {
  const rank = { high: 3, medium: 2, low: 1 };
  if (a.level !== b.level) return rank[a.level] > rank[b.level];
  if ((a.reason === 'local') !== (b.reason === 'local')) return a.reason === 'local';
  return (a.overlap ?? 0) > (b.overlap ?? 0);
}

// A learned shape never inherits local priority. Evaluate each observation
// separately so the explanation describes exactly one applicable match.
export function ruleEvidence(target: FieldTarget, rule: MatchingRule, contexts?: string[][]): MatchEvidence | undefined {
  const local = rule.site === target.site;
  const shared = rule.scope === 'similar' && target.field.startsWith('label:');
  if (!local && !shared) return;
  const labelOnly = rule.sourceId.startsWith('form.manual:linked:') && !rule.peers.length &&
    target.field.startsWith('label:');
  let best: MatchEvidence | undefined = labelOnly ? { level: 'low', reason: 'label', site: rule.site } : undefined;
  for (const [i, peers] of [rule.peers, ...(shared ? contexts ?? [] : [])].entries()) {
    const originalLocal = i === 0 && local && !labelOnly;
    // Use the local threshold for review, retaining the unrounded score
    // for the stricter automatic decision.
    const score = mappingOverlap(target, { ...rule, peers, site: target.site });
    if (!score) continue;
    const common = peers.filter(p => p.startsWith('label:') && target.peers.includes(p)).length;
    if (!originalLocal && !common) continue;
    const strong = originalLocal || (location.protocol === 'https:' && common >= 2 && score >= STRONG_OVERLAP);
    const candidate: MatchEvidence = {
      level: strong ? 'high' : 'medium', reason: i ? 'learned' : originalLocal ? 'local' : 'similar',
      site: rule.site, common, overlap: Math.round(score * 100),
    };
    if (!best || stronger(candidate, best)) best = candidate;
  }
  return best;
}

export function scanEvidence({ scan, value }: PlannedField): MatchEvidence {
  if (!value) return { level: 'low', reason: 'unknown' };
  const reason = scan.source === 'memory' ? 'memory' : scan.source === 'form' ? 'saved' : 'profile';
  const level = scan.confidence >= 0.8 ? 'high' : scan.confidence >= 0.5 ? 'medium' : 'low';
  return { level, reason };
}
