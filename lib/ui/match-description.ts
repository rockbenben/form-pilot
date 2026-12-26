import type { MatchEvidence } from '@/lib/engine/match-evidence';
import type { TranslateFn } from '@/lib/i18n/core';

export function describeMatch(evidence: MatchEvidence, t: TranslateFn) {
  const { level, reason, common, overlap, ask } = evidence;
  const detail = [
    common !== undefined && overlap !== undefined && t('match.overlap', { n: common, pct: overlap }),
    ask && t('match.ask'),
  ].filter(Boolean).join(' · ');
  return { confidence: t('match.' + level), basis: t('match.' + reason), detail };
}
