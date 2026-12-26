import { recommendFixes, resolveOptions, type FixContext } from './flow-fixes';
import type { RetryRow } from './retry-fields';
import { changePending, type PendingChange } from '@/lib/storage/fill-session';
import { checkFields, snapshot, type CheckField, type CheckStep } from './flow-check';
import type { FormResults } from './form-results';
import { manualValue } from './manual-forms';
import { choiceLabel } from './heuristic/choices';
import { linked, radios, widget } from './widget';
import { isSensitiveLabel } from '@/lib/capture/sensitive';
import { activeStep, stepControl } from './form-step';
import { loadFillSteps, saveFillSession, type SavedStep, type Step } from '@/lib/storage/fill-session';
import { fieldCaption, type MappedPage } from './field-mappings';
import { isProtected } from './fill-plan';
import type { FillUndo, SavedUndo, UndoDetail } from './fill-undo';
import { canonicalLabel } from './heuristic/custom-match';
import { hashSignatureParts } from './doc-index';

interface Descriptor {
  label: string;
  form: string;
  namedForm: boolean;
  field?: string;
  type: string;
  anchor: string;
  context: string;
}
interface RecordRow extends Descriptor {
  saved: SavedUndo;
  edited?: boolean;
  time: number;
}
interface Live extends Descriptor { element: Element }
export interface PreviousField {
  step?: Pick<SavedStep<RecordRow>, 'title' | 'current' | 'order'>;
  original: RecordRow;
  options: { field: Live; detail?: UndoDetail; current?: string; edited: boolean }[];
  confident: boolean;
}

const lifetime = 30 * 60_000;
export const safeFieldHint = (text?: string | null) => {
  const s = text?.trim().replace(/\s+/g, ' ');
  return s && s.length <= 100 && !/@|\d{6}|\p{Cc}/u.test(s) && !isSensitiveLabel(s) ? s : '';
};

function describe(page: MappedPage): Live[] {
  return page.plan.flatMap((item, id) => {
    const { element, inputType } = item.scan;
    if (item.protected || isProtected(item.scan, true) || !element.isConnected) return [];
    const label = safeFieldHint(fieldCaption(item));
    if (!label) return [];
    const owner = (element as HTMLInputElement).form ?? element.closest('form,[role=form]');
    const form = safeFieldHint(owner?.getAttribute('aria-label') || owner?.querySelector('h1,h2,h3,legend,[role=heading]')?.textContent);
    const namedForm = !!(form || owner?.id || owner?.getAttribute('name'));
    const target = page.targets.get(id);
    const attrs = [element.id, element.getAttribute('name'), element.getAttribute('autocomplete')];
    const anchor = attrs.some(Boolean) ? hashSignatureParts(attrs[0] || '', attrs[1] || '', attrs[2] || '') : '';
    const context = hashSignatureParts(form, JSON.stringify([owner?.id, owner?.getAttribute('name')]),
      element.closest('fieldset')?.querySelector('legend')?.textContent || '');
    return [{ element, label, form, namedForm, field: target?.field, type: inputType, anchor, context }];
  });
}

// Never use a value or DOM position to decide which field was filled.
function candidates(row: Descriptor, fields: Live[]) {
  const options = fields.filter(f => f.type === row.type &&
    ((row.field && f.field === row.field) || canonicalLabel(f.label) === canonicalLabel(row.label) ||
      (row.anchor && f.anchor === row.anchor && f.context === row.context)));
  const exact = options.filter(f => f.context === row.context && f.anchor === row.anchor &&
    f.label === row.label && (row.field && f.field ? f.field === row.field : row.namedForm && !!row.anchor));
  return { options: exact.length === 1 ? exact : options, confident: exact.length === 1 };
}

function fieldKey(row: Descriptor) {
  return hashSignatureParts(row.context, row.anchor, JSON.stringify([row.label, row.type]));
}

export class FillHistory {
  private rows: RecordRow[] = [];
  private attached = new Map<RecordRow, Element>();
  private matches = new Map<Element, RecordRow[]>();
  private touched = new WeakSet<Element>();
  private profile: string | null = null;
  private url = '';
  private step: Step = { key: '', title: '' };
  private steps: SavedStep<RecordRow>[] = [];

  get changedStep() {
    return !!this.url && (this.url !== location.href || this.step.key !== activeStep().key);
  }
  private generation = 0;
  private page?: MappedPage;
  readonly contexts = new WeakMap<MappedPage, FixContext>();
  fixes = new Map<string, RetryRow>();

  get queued() {
    return this.steps.find(group => group.current)?.pending?.filter(fix => fix.time > Date.now() - lifetime) ?? [];
  }

  get pendingCount() {
    return this.steps.reduce((sum, s) => sum + (s.pending?.filter(f => f.time > Date.now() - lifetime).length ?? 0), 0);
  }

  untouched(el: Element) {
    return !this.touched.has(el);
  }

  async change(changes: PendingChange[]) {
    const steps = this.steps;
    if (!changes.length || this.changedStep || !this.step.flow) return false;
    const batch = changes.map(change => {
      const prior = steps.find(group => group.order === change.order)?.pending?.find(f => f.key === change.key);
      return { ...change, expected: change.expected ?? prior?.time };
    });
    if (!await changePending(this.profile, this.step, batch) || steps !== this.steps || this.changedStep) return false;
    for (const { order, key, fix } of changes) {
      const group = steps.find(s => s.order === order)!;
      group.pending = (group.pending ?? []).filter(f => f.key !== key);
      if (fix) group.pending.push(fix);
    }
    return true;
  }
  private targets = new Map<string, Element | null>();
  private focus?: { key: string; until: number };
  private loading?: Promise<void>;

  constructor(private undo: FillUndo, private blocked: WeakSet<Element>) {}

  reset() {
    this.generation++;
    this.url = '';
    this.steps = [];
    this.page = this.focus = undefined;
    this.targets.clear();
    this.fixes.clear();
    this.step = { key: '', title: '' };
    this.rows = [];
    this.attached.clear();
    this.matches.clear();
    this.touched = new WeakSet();
    this.loading = undefined;
  }

  async load(profile: string | null) {
    const step = activeStep();
    if (this.url === location.href && this.profile === profile && this.step.key === step.key) return this.loading;
    if (this.url) this.reset();
    this.step = step;
    this.url = location.href;
    this.profile = profile;
    const generation = this.generation;
    this.loading = loadFillSteps<RecordRow>(profile, step).then(({ flow, steps }) => {
      if (generation !== this.generation || this.url !== location.href) return;
      this.step.flow = flow;
      if (!steps.length) steps.push({ current: true, title: step.title, order: 1, rows: [] });
      this.steps = steps.map(group => ({ ...group, rows: group.rows.filter(row =>
        row?.saved && typeof row.label === 'string' && row.time > Date.now() - lifetime) }));
      const current = this.steps.find(group => group.current);
      this.rows = current?.rows ?? [];
      this.step.skipped = current?.skipped;
      this.step.check = current?.check && current.check.time > Date.now() - lifetime ? current.check : undefined;
      if (current?.focus) this.focus = { key: current.focus, until: Date.now() + 15_000 };
    });
    await this.loading;
  }

  get tracking() {
    return this.keepStep || this.pendingCount > 0 || this.steps.some(group => group.check?.fields.length) ||
      /(?:[?&#/](?:step|stage|wizardStep)[=_/-]?\d+)/i.test(location.href) ||
      (!!document.querySelector('form,[role=form]') &&
        Array.from(document.querySelectorAll('a,button,input[type=submit],[role=button]')).some(stepControl));
  }

  check(report: FormResults, page = this.page): CheckStep[] {
    if (!page || page.profileId !== this.profile || this.url !== location.href || this.changedStep) return [];
    if (!this.contexts.has(page) && this.page && this.contexts.has(this.page)) page = this.page;
    this.page = page;
    const { fields, targets } = checkFields(page, report, this.step.check, el => this.touched.has(el));
    this.targets = targets;
    const context = this.contexts.get(page) ?? { suggestions: [], grants: new Set<string>() };
    this.fixes = recommendFixes(page, fields, targets, context);
    for (const field of fields) {
      const el = targets.get(field.key);
      if (field.edited && el) this.blocked.add(el);
    }
    if (fields.length) {
      const next = snapshot(fields);
      if (JSON.stringify(next.fields) !== JSON.stringify(this.step.check?.fields)) {
        this.step.check = next;
        this.persist();
      }
    }
    return this.steps.map(group => {
      const saved = group.check && group.check.time > Date.now() - lifetime ? group.check.fields : [];
      const items: CheckField[] = group.current ? fields : saved.map(field => resolveOptions(field, page, context.grants));
      for (const fix of group.pending ?? []) {
        if (fix.time <= Date.now() - lifetime) continue;
        let field = items.find(f => f.key === fix.key);
        if (!field && fix.label) {
          field = { key: fix.key, label: fix.label, unavailable: true, filled: false, failed: false,
            edited: false, invalid: false, missing: false };
          items.push(field);
        }
        if (field) field.fix = { ...(field.fix ?? { locked: true, options: [], sources: [], stamp: fix.stamp }),
          pending: fix.value };
      }
      return { order: group.order, title: group.title, current: group.current, fields: items };
    }).filter(group => group.fields.length);
  }

  target(key: string) {
    const el = this.targets.get(key);
    if (el?.isConnected && !this.changedStep) return el;
  }

  takeFocus() {
    if (!this.focus || this.focus.until < Date.now()) return;
    const el = this.target(this.focus.key);
    if (el) this.focus = undefined;
    return el;
  }

  destination(order: number) {
    return this.steps.find(step => step.order === order)?.url;
  }

  async requestFocus(order: number, key: string) {
    const group = this.steps.find(step => !step.current && step.order === order);
    if (!group?.url || !group.check?.fields.some(field => field.key === key) ||
        new URL(group.url).origin !== location.origin || this.changedStep) return;
    await saveFillSession(this.profile, this.rows, { ...this.step, locate: { order, key } });
    return group.url;
  }

  persist(advance = false) {
    if (this.url === location.href && (!advance || this.rows.length || this.multi || this.step.check)) void saveFillSession(this.profile, this.rows, { ...this.step, advance });
  }

  private get multi() {
    return this.steps.some(s => !s.current && s.rows.some(r => r.time > Date.now() - lifetime));
  }

  get keepStep() {
    return !!this.step.key || this.multi;
  }

  get needsScan() {
    return !!this.reviewRows.length || !!this.step.skipped?.length;
  }

  get reviewRows() {
    if (!this.multi) return this.pending;
    return this.steps.flatMap(s => s.current ? this.rows : s.rows).filter(r => r.time > Date.now() - lifetime);
  }

  review(page: MappedPage): PreviousField[] {
    if (this.changedStep || page.profileId !== this.profile || this.url !== location.href) return [];
    const live = this.scan(page);
    if (!this.multi) return live;
    return this.steps.flatMap(({ rows, ...step }): PreviousField[] => step.current
      ? live.map(row => ({ ...row, step }))
      : rows.filter(r => r.time > Date.now() - lifetime).map(original => ({ original, options: [], confident: false, step })));
  }

  get pending() {
    return this.rows.filter(row => row.time > Date.now() - lifetime && !this.attached.get(row)?.isConnected);
  }

  record(page: MappedPage, written: Element[], append: boolean) {
    if (!written.length) return;
    if (this.url !== location.href || page.profileId !== this.profile) {
      this.reset();
      this.url = location.href;
      this.profile = page.profileId;
      this.step = activeStep();
    }
    this.generation++;
    if (!append && !this.keepStep) {
      this.rows = [];
      this.attached.clear();
      this.matches.clear();
    }
    const fields = describe(page);
    for (const element of written) {
      const source = fields.find(f => f.element === element);
      const saved = this.undo.save(element);
      if (!source || !saved) continue;
      const { element: _, ...descriptor } = source;
      for (const row of this.rows) {
        const prior = this.attached.get(row);
        if (prior?.isConnected && prior !== element) continue;
        const match = candidates(row, fields);
        if (prior === element || (match.confident && match.options[0].element === element)) {
          this.remove(row);
        }
      }
      const row = { ...descriptor, saved, time: Date.now() };
      this.step.skipped = this.step.skipped?.filter(key => key !== fieldKey(row));
      this.touched.delete(element);
      this.attached.set(row, element);
      this.rows.push(row);
    }
    this.persist();
  }

  private remove(row: RecordRow) {
    const el = this.attached.get(row);
    if (el && !el.isConnected) this.undo.forget(el);
    this.attached.delete(row);
    for (const [candidate, rows] of this.matches) {
      const remaining = rows.filter(item => item !== row);
      if (remaining.length) this.matches.set(candidate, remaining);
      else this.matches.delete(candidate);
    }
    this.rows = this.rows.filter(item => item !== row);
  }

  interaction(target: Element, keyboard: boolean) {
    for (const el of new Set([...this.matches.keys(), ...this.targets.values()])) {
      if (!el || !el.isConnected) continue;
      const state = widget(el);
      if (!state) continue;
      if ((state.kind === 'checkbox' || keyboard) && el.contains(target)) return el;
      if (state.kind === 'radio' && radios(el).some(item => item.contains(target))) return el;
      if (linked(el).some(panel => panel.contains(target))) return el;
    }
  }

  edited(element: Element) {
    this.touched.add(element);
    const rows = this.rows.filter(row => this.attached.get(row) === element || this.matches.get(element)?.includes(row));
    if (!rows.some(row => !row.edited)) return;
    for (const row of rows) row.edited = true;
    this.persist();
  }

  retain(row: RecordRow, element: Element) {
    this.attached.set(row, element);
  }

  restored(elements: Element[], reviewed?: Map<Element, PreviousField>) {
    for (const row of [...this.rows]) {
      if (elements.some(el => this.attached.get(row) === el || reviewed?.get(el)?.original === row)) {
        if (this.keepStep) (this.step.skipped ??= []).push(fieldKey(row));
        this.remove(row);
      }
    }
    if (elements.length) this.persist();
  }

  scan(page: MappedPage): PreviousField[] {
    if (this.url !== location.href || page.profileId !== this.profile) return [];
    this.matches.clear();
    const fields = describe(page);
    if (this.step.skipped?.length) {
      const skipped = new Set(this.step.skipped);
      for (const field of fields) if (skipped.has(fieldKey(field))) this.blocked.add(field.element);
    }
    const result: PreviousField[] = [];
    for (const row of this.multi ? this.rows : this.pending) {
      if (row.time <= Date.now() - lifetime) continue;
      const previous = this.attached.get(row);
      if (previous?.isConnected) {
        const field = fields.find(f => f.element === previous);
        const detail = !row.edited && this.undo.has(previous) ? this.undo.inspect(previous) : undefined;
        const current = row.edited ? manualValue(previous, true) ?? undefined : undefined;
        result.push({ original: row, confident: !!field, options: field ? [
          { field, edited: !!row.edited, detail, current },
        ] : [] });
        continue;
      }
      if (previous) {
        this.undo.forget(previous);
        this.attached.delete(row);
      }
      const match = candidates(row, fields);
      const options = match.options.map(field => {
        const el = field.element;
        const other = this.matches.get(el) ?? [];
        other.push(row);
        this.matches.set(el, other);
        if (this.touched.has(el) && !row.edited) {
          row.edited = true;
          this.persist();
        }
        const edited = !!row.edited || this.touched.has(el);
        if (edited || !match.confident) this.blocked.add(el);
        const detail = edited || this.undo.has(el) ? undefined : this.undo.rebind(el, row.saved);
        const value = edited ? manualValue(el, true) : null;
        const current = value && el instanceof HTMLSelectElement ? choiceLabel(el.selectedOptions[0]) : value ?? undefined;
        return { field, detail, edited, current };
      });
      result.push({ original: row, options, confident: match.confident });
    }
    for (const row of result) {
      if (row.options.some(o => (this.matches.get(o.field.element)?.length ?? 0) > 1)) {
        row.confident = false;
        for (const option of row.options) this.blocked.add(option.field.element);
      }
    }
    return result;
  }
}
