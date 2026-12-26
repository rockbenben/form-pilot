import { loadAutoSources, sameTarget, saveManualMatches, type MatchingRule } from '@/lib/storage/mapping-store';
import type { FillResult } from './adapters/types';
import { rememberCorrections, type Correction, type MappedPage } from './field-mappings';
import { manualRows, manualValue, type ManualRow, type Suggestion } from './manual-forms';

export async function rememberChoices(page: MappedPage, chosen: Suggestion[], filled: ManualRow[]) {
  const sources = new Map(chosen.map(({ element, options: [option] }) =>
    [element, page.variants.find(r => r.sourceId === option.sourceId && r.site === option.site)]));
  // A later change handler can invalidate an earlier successful write.
  const current = filled.filter(row => manualValue(row.element) ===
    (row.displayValue === undefined ? row.value : JSON.stringify([row.value, row.displayValue])));
  return saveChoices(page, sources, current);
}

async function saveChoices(page: MappedPage, sources: Map<Element, MatchingRule | undefined>, current: ManualRow[]) {
  const evidence = current.flatMap(({ element, target, displayValue, value }) => {
    const rule = sources.get(element);
    return rule?.scope === 'similar' ? [{ rule, target, value: displayValue || value }] : [];
  });
  // A confirmation in ask mode must not reset an existing sharing grant.
  const changed = current.filter(row => !page.variants.some(rule =>
    sameTarget(row.target, rule) && rule.enabled !== false &&
    page.catalog.get(rule.sourceId)?.value === (row.displayValue || row.value)));
  await saveManualMatches(page.profileId, changed, true, false, true, evidence);
}

// A second rule pointing at a shared manual source would invalidate its
// single-source consent. Save the local choice separately, as in the toolbar.
export async function rememberPreview(page: MappedPage, changes: Correction[], result: FillResult) {
  const shared = new Map(page.variants.filter(r => r.scope === 'similar' && r.sourceId.startsWith('form.manual:'))
    .map(r => [r.sourceId, r]));
  if (!shared.size) return rememberCorrections(page.profileId, changes, result);
  const grants = await loadAutoSources(page.profileId, location.origin);
  const written = new Set(result.items.filter(i => i.status === 'filled').map(i => i.element));
  const snapshots = new Map<Element, string>();
  const sources = new Map<Element, MatchingRule>();
  const ordinary: Correction[] = [];
  for (const change of changes) {
    const { element, rule } = change;
    const source = shared.get(rule.sourceId);
    if (!source || source.field !== rule.field || !grants.has(rule.sourceId)) {
      ordinary.push(change);
      continue;
    }
    if (!written.has(element) || page.occupied.has(element)) continue;
    const value = manualValue(element);
    if (!value) continue;
    snapshots.set(element, value);
    sources.set(element, source);
  }
  const rows = manualRows(page, snapshots, '').filter(row => {
    const source = sources.get(row.element);
    return source && page.catalog.get(source.sourceId)?.value === (row.displayValue || row.value);
  });
  if (rows.length) await saveChoices(page, sources, rows);
  return rows.length + await rememberCorrections(page.profileId, ordinary, result);
}
