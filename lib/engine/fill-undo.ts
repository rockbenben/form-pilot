import { linked, widget } from './widget';
import { widgetIssue, captureWidget, restoreWidget, sameWidget, sameWidgetState, type WidgetSnapshot } from './widget-undo';
import { setNativeValue } from '@/lib/capture/native-set';
import { hashSignatureParts } from './doc-index';
import { isSensitiveLabel, MAX_FIELD_SIZE } from '@/lib/capture/sensitive';
import { manualValue } from './manual-forms';

export type UndoReason = 'ready' | 'changed' | 'unavailable' | 'identity' | 'options' | 'clear' | 'rejected' | 'restored' | 'missing';
export interface UndoDetail {
  element: Element;
  before?: string;
  after?: string;
  current?: string;
  reason: UndoReason;
  retryable: boolean;
  checkbox?: boolean;
}

export interface SavedUndo {
  kind: string;
  before: string;
  after: string;
  shape: string;
  widget?: { original: string; filled: string; writable: boolean };
  selection?: { original: number; filled: number };
}

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function state(el: Control) {
  const option = el instanceof HTMLSelectElement ? el.options[el.selectedIndex] : undefined;
  const caption = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/)
    .map(id => id && el.ownerDocument.getElementById(id)?.textContent);
  const shape = hashSignatureParts(JSON.stringify([el.getAttribute('aria-label'), caption, el.getAttribute('placeholder')]),
    JSON.stringify(Array.from(el.labels ?? [], label => label.textContent)),
    el instanceof HTMLSelectElement ? JSON.stringify(Array.from(el.options, o =>
      [o.label, o.value, o.matches(':disabled,[aria-disabled=true]')])) : '');
  return { value: el.value, kind: el instanceof HTMLSelectElement ? 'select' : el.type,
    option, label: option?.label, index: option?.index ?? -1, shape };
}

type State = ReturnType<typeof state>;

function unchanged(el: Control, saved: State) {
  const current = state(el);
  return current.value === saved.value && current.option === saved.option && current.label === saved.label;
}

function identity(el: Control, inspectDisabled = false) {
  if (!el.isConnected || el.ownerDocument !== document ||
    (!inspectDisabled && manualValue(el, true) === null)) return;
  const caption = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/)
    .map(id => id && document.getElementById(id)?.textContent).join(' ');
  if (isSensitiveLabel(caption)) return;
  return JSON.stringify([location.href, el.type, el.name, el.id, el.autocomplete, el.title,
    el.getAttribute('aria-label'), el.getAttribute('placeholder'), caption,
    ...Array.from(el.labels ?? [], label => label.textContent)]);
}

interface NativeEntry {
  type: 'native';
  element: Control;
  form: HTMLFormElement | null;
  key: string;
  before: State;
  after: State;
}

type Entry = NativeEntry | { type: 'widget'; before: WidgetSnapshot; after: WidgetSnapshot }
  | { type: 'unsafe' };

function originalState(entry: Entry) {
  if (entry.type === 'unsafe') return false;
  if (entry.type === 'widget') {
    const live = captureWidget(entry.before.element);
    return !!live && sameWidgetState(entry.before, live);
  }
  const { element, form, key, before } = entry;
  return element.form === form && identity(element) === key && unchanged(element, before);
}

/** One document-local batch. Never infer permission to undo from a matching value alone. */
export class FillUndo {
  private entries = new Map<Element, Entry>();
  private failed = new Map<Element, Entry>();
  private rejected = new WeakSet<Entry>();
  private previews = new WeakMap<UndoDetail, { entry: Entry; action?: Element }>();
  private detached = new WeakMap<UndoDetail, { element: Element; batch: Map<Element, Entry> }>();
  private revisions = new WeakMap<Element, number>();

  get size() { return this.entries.size; }

  get tracked() { return !!(this.entries.size || this.failed.size); }

  has(element: Element) { return this.entries.has(element) || this.failed.has(element); }

  clear() {
    this.failed.clear();
    this.entries = new Map();
    this.revisions = new WeakMap();
  }

  forget(element: Element) {
    this.entries.delete(element);
    this.failed.delete(element);
    this.revisions.set(element, (this.revisions.get(element) ?? 0) + 1);
  }

  // ARIA controls can change without dispatching input/change. A trusted
  // choice also invalidates undo when the user reselects the same answer.
  interaction(target: Element, keyboard = false) {
    for (const [el, entry] of [...this.entries, ...this.failed]) {
      if (entry.type !== 'widget') continue;
      const { members, action, panels, kind } = entry.after;
      if ((kind === 'radio' || kind === 'checkbox') && members.some(member => member.contains(target))) return el;
      if (action?.contains(target) || (entry.after.root.contains(target) && captureWidget(el)?.action?.contains(target)) || (keyboard && el.contains(target))) return el;
      if ([...panels, ...linked(el)].some(panel => panel.contains(target))) return el;
    }
  }

  snapshot(elements: Element[]) {
    const revisions = this.revisions;
    const pending = new Map<Element, { revision?: number; finish: (prior?: Entry) => Entry | undefined }>();
    for (const element of elements) {
      const revision = revisions.get(element);
      if (widget(element)) {
        const before = captureWidget(element);
        pending.set(element, { revision, finish: () => {
          const after = captureWidget(element, true);
          if (!before || !after || !sameWidget(before, after)) return { type: 'unsafe' };
          if (sameWidgetState(before, after)) return;
          return { type: 'widget', before, after };
        } });
        continue;
      }
      if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ||
        element instanceof HTMLSelectElement)) continue;
      const key = identity(element);
      if (!key) continue;
      const form = element.form;
      const before = state(element);
      pending.set(element, { revision, finish: previous => {
        if (element.form !== form || identity(element, true) !== key || unchanged(element, before)) return;
        const continuation = previous?.type === 'native' && previous.form === form && previous.key === key &&
          previous.after.value === before.value && previous.after.option === before.option;
        return { type: 'native', element, key, form, before: continuation ? previous.before : before, after: state(element) };
      } });
    }
    return (written: Element[], append = false) => {
      if (revisions !== this.revisions) return;
      const batch = append ? this.entries : new Map<Element, Entry>();
      for (const el of written) {
        const original = pending.get(el);
        if (!original || original.revision !== revisions.get(el)) continue;
        const entry = original.finish(batch.get(el));
        if (entry) {
          this.failed.delete(el);
          batch.set(el, entry);
        }
      }
      if (batch.size) {
        if (!append) this.failed.clear();
        this.entries = batch;
      }
      pending.clear();
    };
  }

  private check(element: Element, entry: Entry | undefined, recheck: boolean): UndoDetail {
    const detail: UndoDetail = { element, reason: 'missing', retryable: false };
    if (!entry || entry.type === 'unsafe') return detail;
    // Never read a replacement node or search by caption. A detached node
    // can still explain the failed attempt using the original page snapshots.
    if (!element.isConnected && recheck) {
      const display = (item: State | WidgetSnapshot) => 'label' in item ? item.label ?? item.value : item.value;
      return { ...detail, reason: 'unavailable', before: display(entry.before), after: display(entry.after),
        checkbox: entry.type === 'widget' && entry.before.kind === 'checkbox' };
    }
    let action: Element | undefined;
    if (entry.type === 'widget') {
      const safe = captureWidget(element);
      const live = safe ?? (recheck && captureWidget(element, true));
      if (!live) return { ...detail, reason: 'unavailable' };
      const { before, after } = entry;
      // Only an explicit review can adopt a new, uniquely scoped clear action.
      // The saved value, target, options and backing model stay immutable.
      action = recheck ? live.action : after.action;
      detail.reason = widgetIssue(before, { ...after, action }, live);
      if (detail.reason === 'identity') return detail;
      if (!safe) detail.reason = 'unavailable';
      detail.before = before.value;
      detail.after = after.value;
      detail.current = live.value;
      detail.checkbox = live.kind === 'checkbox';
    } else {
      const { element: el, form, key, before, after } = entry;
      const safe = identity(el);
      const live = safe ?? (recheck && el.matches(':disabled,[readonly],[aria-disabled=true],[aria-readonly=true]') && identity(el, true));
      if (!live) return { ...detail, reason: 'unavailable' };
      if (el.form !== form || live !== key || widget(el)) return { ...detail, reason: 'identity' };
      const display = (item: State) => item.label ?? item.value;
      detail.before = display(before);
      detail.after = display(after);
      detail.current = display(state(el));
      const option = before.option;
      if (!safe) detail.reason = 'unavailable';
      else if (unchanged(el, before)) detail.reason = 'restored';
      else if (el instanceof HTMLSelectElement && state(el).shape !== after.shape) detail.reason = 'options';
      else if (!unchanged(el, after)) detail.reason = 'changed';
      else if (option && (!(el instanceof HTMLSelectElement) || el.options[option.index] !== option ||
        option.value !== before.value || option.label !== before.label)) detail.reason = 'options';
      else detail.reason = 'ready';
    }
    if (detail.reason === 'ready') {
      detail.retryable = true;
      if (this.rejected.has(entry)) detail.reason = 'rejected';
      if (recheck) this.previews.set(detail, { entry, action });
    }
    return detail;
  }

  save(el: Element): SavedUndo | undefined {
    const entry = this.entries.get(el) ?? this.failed.get(el);
    if (!entry || entry.type === 'unsafe') return;
    const { before, after } = entry;
    if (before.value.length > MAX_FIELD_SIZE || after.value.length > MAX_FIELD_SIZE) return;
    if (entry.type === 'widget') {
      const { before, after } = entry;
      if (before.value || !after.value || before.backing.length || after.backing.length) return;
      return { kind: before.kind, before: before.value, after: after.value, shape: after.shape,
        widget: { original: before.savedState ?? hashSignatureParts(before.state, '', ''),
          filled: hashSignatureParts(after.state, '', ''), writable: before.writable } };
    }
    const a = entry.before;
    const b = entry.after;
    if (a.shape !== b.shape || a.kind !== b.kind) return;
    return { kind: a.kind, before: a.label ?? a.value, after: b.label ?? b.value, shape: a.shape,
      ...(a.kind === 'select' && { selection: { original: a.index, filled: b.index } }) };
  }

  // The caller supplies a candidate from the page/form matcher. Bind a preview
  // to this control without making it eligible for unattended undo.
  rebind(el: Element, saved: SavedUndo): UndoDetail | undefined {
    if (this.has(el) || this.revisions.has(el) || !saved || typeof saved.before !== 'string' ||
        typeof saved.after !== 'string' || saved.before.length > MAX_FIELD_SIZE || saved.after.length > MAX_FIELD_SIZE) return;
    const issue = (current: string, reason: UndoReason): UndoDetail => ({ element: el, reason, current,
      before: saved.before, after: saved.after, checkbox: saved.kind === 'checkbox', retryable: false });
    let entry: Entry;
    if (saved.widget) {
      const after = captureWidget(el);
      if (!after || after.kind !== saved.kind || saved.before || after.backing.length || !saved.widget.original) return;
      if (after.shape !== saved.shape) return issue(after.value, 'options');
      if (after.value !== saved.after || hashSignatureParts(after.state, '', '') !== saved.widget.filled) {
        return issue(after.value, after.value === '' ? 'restored' : 'changed');
      }
      entry = { type: 'widget', after, before: { ...after, value: '', writable: saved.widget.writable,
        savedState: saved.widget.original } };
    } else {
      if (widget(el) || !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement)) return;
      const key = identity(el);
      if (!key) return;
      const after = state(el);
      if (saved.kind !== after.kind) return;
      const current = after.label ?? after.value;
      if (after.shape !== saved.shape) return issue(current, el instanceof HTMLSelectElement ? 'options' : 'identity');
      if (current !== saved.after) return issue(current, current === saved.before ? 'restored' : 'changed');
      let before = { ...after, value: saved.before };
      if (el instanceof HTMLSelectElement) {
        const original = saved.selection?.original;
        if (original === undefined || !Number.isInteger(original) || original < -1 || original >= el.options.length ||
            saved.selection?.filled !== after.index) return issue(current, 'options');
        const option = el.options[original];
        if ((option?.label ?? '') !== saved.before) return issue(current, 'options');
        before = { ...before, index: original, option, label: option?.label, value: option?.value ?? '' };
      }
      entry = { type: 'native', element: el, key, before, after, form: el.form };
    }
    const detail = this.check(el, entry, true);
    if (detail.retryable) this.detached.set(detail, { element: el, batch: this.entries });
    return detail;
  }

  inspect(el: Element) {
    return this.check(el, this.failed.get(el) ?? this.entries.get(el), true);
  }

  canUndo(el: Element) {
    return this.check(el, this.entries.get(el), false).retryable;
  }

  retry(details: UndoDetail[], unsafe = new Set<Element>(), active: () => boolean = () => true) {
    return this.run(new Map(details.map(detail => [detail.element, detail])), unsafe, active);
  }

  undo(elements?: readonly Element[], unsafe = new Set<Element>(), active: () => boolean = () => true) {
    const selected = elements && new Set(elements);
    const work = new Map<Element, undefined>();
    for (const el of this.entries.keys()) if (!selected || selected.has(el)) work.set(el, undefined);
    return this.run(work, unsafe, active);
  }

  private async run(work: Map<Element, UndoDetail | undefined>, unsafe: Set<Element>, active: () => boolean) {
    const completed = new Map<Element, { entry: Entry; revision: number }>();
    const batch = this.entries;
    const failures = this.failed;
    for (const [el, detail] of work) {
      if (batch !== this.entries || !active()) break;
      const token = detail && this.previews.get(detail);
      const detached = detail && this.detached.get(detail);
      if (detached && token && detached.batch === batch && detached.element === el &&
          !this.has(el) && !this.revisions.has(el)) {
        failures.set(el, token.entry);
      }
      const entry = batch.get(el) ?? (detail && failures.get(el));
      if (detail) this.previews.delete(detail);
      if (!entry || (detail && token?.entry !== entry)) {
        if (detail) unsafe.add(el);
        continue;
      }
      const revision = this.revisions.get(el);
      const current = () => active() && batch === this.entries && (batch.get(el) ?? failures.get(el)) === entry &&
        revision === this.revisions.get(el);
      let attempted = false;
      try {
        const reviewed = token && entry.type === 'widget'
          ? { ...entry, after: { ...entry.after, action: token.action } } : entry;
        if (!this.check(el, reviewed, false).retryable) continue;
        attempted = true;
        if (reviewed.type === 'widget') {
          if (!await restoreWidget(reviewed.before, reviewed.after, current)) continue;
        } else if (reviewed.type === 'native') {
          const { element, before } = reviewed;
          if (element instanceof HTMLSelectElement) element.selectedIndex = before.option?.index ?? -1;
          else setNativeValue(element, before.value);
          element.dispatchEvent(new Event('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (current()) completed.set(el, { entry, revision: (revision ?? 0) + 1 });
      } catch { /* A rejected control must not prevent restoring the rest. */ }
      finally {
        if (current()) {
          this.forget(el);
          if (!completed.has(el)) {
            const retained = { ...entry };
            failures.set(el, retained);
            if (attempted || this.rejected.has(entry)) this.rejected.add(retained);
            unsafe.add(el);
          }
        }
      }
    }
    const restored: Element[] = [];
    for (const [el, { entry, revision }] of completed) {
      if (this.revisions.get(el) !== revision || batch !== this.entries) continue;
      if (originalState(entry)) restored.push(el);
      else {
        const retained = { ...entry };
        failures.set(el, retained);
        this.rejected.add(retained);
        unsafe.add(el);
      }
    }
    return restored;
  }
}
