import { widget, widgetSafe } from './widget';
import { fieldValue } from '@/lib/engine/field-value';
import { isSensitiveLabel } from '@/lib/capture/sensitive';
import type { TranslateFn } from '@/lib/i18n/core';
import type { FillResult } from './adapters/types';
import { fieldCaption, type MappedPage } from './field-mappings';
import { isProtected } from './fill-plan';
import { manualValue, type Suggestion } from './manual-forms';

type Status = 'filled' | 'empty' | 'uncertain' | 'failed' | 'edited' | 'undone' | 'unsafe';
interface ResultRow {
  element: Element;
  label: string;
  status: Status;
  canUndo: boolean;
  retryCount?: number;
}
export interface ResultGroup { label: string; rows: ResultRow[] }

function owner(el: Element) {
  return (el as HTMLInputElement).form ?? el.closest('form,[role="form"]');
}

function formName(form: Element) {
  const labelled = form.getAttribute('aria-labelledby')?.split(/\s+/)
    .map(id => document.getElementById(id)?.textContent).join(' ');
  const title = form.getAttribute('aria-label') || labelled ||
    form.querySelector('h1,h2,h3,[role="heading"],legend')?.textContent || form.getAttribute('title');
  const text = title?.replace(/\s+/g, ' ').trim();
  return text && text.length <= 80 && !/@|\d{6}/.test(text) && !isSensitiveLabel(text) ? text : undefined;
}

// Keep identifiers local to this document. No answers are copied into the
// report, and similar captions on different forms never identify a control.
export class FormResults {
  private rows = new Map<Element, { form: Element | null; label: string; status: Status }>();

  private recommendations = new WeakMap<Element, number>();

  clear() {
    this.rows.clear();
    this.recommendations = new WeakMap();
  }

  setRecommendations(rows: { element: Element; options: unknown[] }[]) {
    this.recommendations = new WeakMap(rows.map(row => [row.element, row.options.length]));
  }

  owns(el: Element) {
    return el.isConnected && this.rows.get(el)?.form === owner(el);
  }

  status(el: Element) {
    return this.owns(el) ? this.rows.get(el)?.status : undefined;
  }

  setStatus(el: Element, status: Status) {
    const row = this.rows.get(el);
    if (!row || row.status === status) return false;
    row.status = status;
    return true;
  }

  record(page: MappedPage, statuses: Map<Element, Status>, includeBlanks: boolean) {
    for (const [element, entry] of this.rows) {
      if (entry.status !== 'unsafe' && (!element.isConnected || owner(element) !== entry.form)) this.rows.delete(element);
    }
    for (const field of page.plan) {
      const el = field.scan.element;
      if (!field.protected && !isProtected(field.scan, true) && this.rows.get(el)?.status === 'unsafe' && !statuses.has(el)) continue;
      if (field.protected || isProtected(field.scan, true) || !el.isConnected || (widget(el) && !widgetSafe(el))) {
        this.rows.delete(el);
        continue;
      }
      let status = statuses.get(el);
      if (!status && includeBlanks && !this.rows.has(el) && manualValue(el, true) === '' &&
          !fieldValue(el) && !page.occupied.has(el)) status = field.ask && field.value ? 'uncertain' : 'empty';
      if (!status) continue;
      const label = fieldCaption(field) || field.scan.label || '';
      this.rows.set(el, { form: owner(el), label, status });
    }
  }

  automatic(page: MappedPage, suggestions: Pick<Suggestion, 'element' | 'automatic'>[], filled: Element[], failed: Set<Element>) {
    const statuses = new Map<Element, Status>();
    for (const { element, automatic } of suggestions) {
      if (!automatic && !fieldValue(element)) statuses.set(element, 'uncertain');
    }
    for (const el of failed) statuses.set(el, 'failed');
    for (const el of filled) statuses.set(el, 'filled');
    this.record(page, statuses, true);
  }

  explicit(page: MappedPage, result: FillResult, pending: Element[], includeBlanks: boolean) {
    const statuses = new Map<Element, Status>();
    for (const item of result.items) {
      if (!item.element) continue;
      statuses.set(item.element, item.failed ? 'failed' : item.status === 'unrecognized' ? 'empty' : item.status);
    }
    for (const el of pending) statuses.set(el, 'uncertain');
    this.record(page, statuses, includeBlanks);
  }

  groups(t: TranslateFn, canUndo: (el: Element) => boolean, tracked?: (el: Element) => boolean) {
    const groups = new Map<Element | null, ResultGroup>();
    let index = 0;
    for (const [element, { form, status, label }] of this.rows) {
      if (status !== 'unsafe' && !this.owns(element)) continue;
      let group = groups.get(form);
      if (!group) {
        const fallback = form ? t('review.form', { n: ++index }) : t('review.other');
        const name = form && formName(form);
        group = { label: name ? fallback + ' · ' + name : fallback, rows: [] };
        groups.set(form, group);
      }
      const retryCount = this.recommendations.get(element);
      const retryable = retryCount !== undefined && ['empty', 'uncertain', 'failed'].includes(status) &&
        manualValue(element, true) === '' && !fieldValue(element);
      const reversible = canUndo(element);
      const unavailable = (status === 'filled' || status === 'uncertain') && !reversible && tracked?.(element);
      group.rows.push({ element, label: label || t('toolbar.field.unknown'),
        status: unavailable ? 'unsafe' : status, canUndo: reversible,
        ...(retryable && { retryCount }) });
    }
    return [...groups.values()];
  }

  get size() { return this.rows.size; }
}
