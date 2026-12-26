import { sameTarget, type FieldTarget } from '@/lib/storage/mapping-store';
import { manualRows, manualValue, type ManualRow } from './manual-forms';
import type { MatchEvidence } from './match-evidence';
import type { MappedPage } from './field-mappings';
import { choiceLabel } from './heuristic/choices';

interface Written {
  profileId: string | null;
  target: FieldTarget;
  snapshot: string;
  display: string;
  evidence?: MatchEvidence;
}

// Keep the before-value only in this document. An empty edit is meaningful
// only for a control we actually wrote, on the same form and profile.
export class FillFeedback {
  private written = new WeakMap<Element, Written>();
  readonly edits = new Map<Element, string>();

  record(profileId: string | null, element: Element, target: FieldTarget, evidence?: MatchEvidence) {
    const snapshot = manualValue(element);
    if (!snapshot) return;
    const display = element instanceof HTMLSelectElement ? choiceLabel(element.selectedOptions[0]) : snapshot;
    this.written.set(element, { profileId, target, snapshot, display, evidence });
    this.edits.delete(element);
  }

  forget(element: Element) {
    this.written.delete(element);
    this.edits.delete(element);
  }

  edit(element: Element) {
    const prior = this.written.get(element);
    const value = manualValue(element, !!prior);
    if (value === null || value === prior?.snapshot) this.edits.delete(element);
    else this.edits.set(element, value);
  }

  review(page: MappedPage, unknown: string): ManualRow[] {
    for (const [element, value] of this.edits) {
      if (manualValue(element, this.written.has(element)) !== value) this.edits.delete(element);
    }
    return manualRows(page, this.edits, unknown).filter(row => {
      const prior = this.written.get(row.element);
      if (!prior) return !!row.value;
      if (prior.profileId !== page.profileId || !sameTarget(prior.target, row.target)) return false;
      row.previous = prior.display;
      row.evidence = prior.evidence;
      row.cleared = row.value === '';
      return true;
    });
  }

  accept(profileId: string | null, rows: ManualRow[]) {
    for (const row of rows) {
      if (row.cleared) this.written.delete(row.element);
      else if (row.previous !== undefined) this.record(profileId, row.element, row.target);
    }
  }

  reset(navigated: boolean) {
    this.edits.clear();
    if (navigated) this.written = new WeakMap();
  }
}
