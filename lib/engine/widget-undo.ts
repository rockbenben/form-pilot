import { setNativeChecked, setNativeValue } from '@/lib/capture/native-set';
import { DATE_HOST, SELECT_HOST, hashSignatureParts } from './doc-index';
import { disabled, linked, radios, tap, visible, widget, widgetSafe, type Widget } from './widget';

export interface WidgetSnapshot {
  element: Element;
  kind: Widget['kind'];
  value: string;
  owner: Element | null;
  root: Element;
  members: Element[];
  panels: Element[];
  options: string;
  backing: HTMLInputElement[];
  hasBackingValue: boolean;
  key: string;
  state: string;
  // Rebound snapshots never carry the original DOM or hidden model values.
  savedState?: string;
  shape: string;
  action?: Element;
  writable: boolean;
}

const containers = SELECT_HOST + ',' + DATE_HOST;
const controls = 'input:not([type=hidden]),textarea,select,[role=checkbox],[role=radiogroup],' + containers;
const clearIcons = '.ant-select-clear,.ant-c-select-clear,.ant-picker-clear,.ant-c-picker-clear,.ant-cascader-picker-clear,' +
  '.el-select__clear,.el-input__clear,.el-cascader__clearIcon,.ivu-select-clear,.ivu-date-picker-clear,[data-action=clear]';

function scope(el: Element, kind: Widget['kind']) {
  if (kind === 'radio') return el.closest('[role=radiogroup]') ?? el;
  if (kind === 'checkbox') return el;
  const host = el.parentElement?.closest(containers);
  if (host) return host;
  const parent = el.parentElement;
  if (!parent || parent.matches('form,body,fieldset,[role=form]') ||
      [...parent.querySelectorAll(controls)].some(node => node !== el && !el.contains(node))) return el;
  return parent;
}

function clearAction(root: Element, el: Element, panels: Element[]) {
  const candidates = [...root.querySelectorAll(clearIcons + ',button,[role=button]')].filter(node => {
    if (node === el || node.contains(el) || node.closest('a,input,button:not([type=button]),[role=option],[role=radio]')) return false;
    const name = node.getAttribute('aria-label') || node.getAttribute('title') || node.textContent?.trim() || '';
    const target = node.getAttribute('aria-controls');
    return (!target || target === el.id || target === root.id) && (node.matches(clearIcons) ||
      /^(?:clear(?: selection| value| date)?|清除(?:选择|日期|选中项)?|清空(?:选择|日期)?)$/i.test(name));
  });
  if (!candidates.length && panels.length === 1 && panels[0].matches('[role=listbox]')) {
    candidates.push(...panels[0].querySelectorAll('[role=option][data-value=""],[role=option][value=""]'));
  }
  if (candidates.length !== 1 || disabled(candidates[0]) || !visible(candidates[0])) return;
  return candidates[0];
}

export function captureWidget(element: Element, inspectDisabled = false): WidgetSnapshot | undefined {
  const w = widget(element);
  if (!element.isConnected || !w || element.ownerDocument !== document ||
      element.matches('input[type=password],input[type=hidden],input[type=file]')) return;
  if (!widgetSafe(element) && !(inspectDisabled && disabled(element) && visible(element))) return;
  const { kind, value } = w;
  const root = scope(element, kind);
  const owner = (element as HTMLInputElement).form ?? element.closest('form,[role=form]');
  const members = kind === 'radio' ? radios(element) : [element];
  const panels = linked(element);
  // Hidden inputs in a generic parent may belong to an entirely different
  // field. Never read them or invoke an ambiguous parent-wide clear button.
  const ambiguous = !root.matches(containers + ',[role=radiogroup]') && !!root.querySelector('input[type=hidden]');
  const backing = ambiguous ? [] : [...root.querySelectorAll<HTMLInputElement>('input[type=hidden]')];
  const group = element.closest('[role=radiogroup],fieldset');
  const props = (node: Element) => [node.id, node.getAttribute('autocomplete'), ...['role', 'name', 'type', 'aria-label', 'aria-labelledby',
    'aria-controls', 'aria-owns', 'aria-haspopup', 'title'].map(name => node.getAttribute(name)),
    node.getAttribute('aria-labelledby')?.split(/\s+/).map(id => document.getElementById(id)?.textContent)];
  const key = JSON.stringify([location.href, w.key, props(root), group && props(group),
    group?.querySelector('legend')?.textContent, members.map(node => [props(node), node.getAttribute('value'),
      node instanceof HTMLInputElement && [node.readOnly, ...Array.from(node.labels ?? [], l => l.textContent)]]),
    backing.map(node => [node.name, node.id])]);
  const state = JSON.stringify([value, members.map(node => [
    node instanceof HTMLInputElement && [node.value, node.checked, node.indeterminate],
    node.getAttribute('aria-checked'), node.getAttribute('aria-valuetext'), node.getAttribute('data-value')]),
    backing.map(node => node.value), panels.flatMap(panel => Array.from(
      panel.querySelectorAll('[aria-selected=true]'), node => [node.id, node.textContent, node.getAttribute('data-value')]))]);
  // Opening a cascade can load more options. They matter for checking drift
  // before undo, but newly cached unselected rows are not part of the answer.
  const options = JSON.stringify(panels.map(panel => Array.from(
    panel.querySelectorAll('[role=option],[role=treeitem]'), n =>
      [n.id, n.textContent, n.getAttribute('data-value'), disabled(n)])));
  const action = ambiguous || kind === 'checkbox' || (kind === 'radio' && element instanceof HTMLInputElement)
    ? undefined : clearAction(root, element, panels);
  // A raw value setter is safe only for an input which is itself the complete
  // value. Never clear a framework's search proxy or mutate hidden model data.
  const writable = element instanceof HTMLInputElement && ['text', 'search'].includes(element.type) &&
    !ambiguous && !backing.length && !element.closest('.ant-select,.ant-picker,.el-select,.el-cascader,.el-date-editor,.ivu-select') &&
    !element.hasAttribute('data-value') && !element.hasAttribute('aria-valuetext') &&
    !panels.some(panel => panel.querySelector('[aria-selected=true]')) && element.value === value;
  const shape = hashSignatureParts(JSON.stringify([kind, w.cascade, w.choices, members.map(node => [
    node.tagName, node.getAttribute('role'), node.getAttribute('aria-label'),
    node instanceof HTMLInputElement && [node.type, ...Array.from(node.labels ?? [], l => l.textContent)],
  ])]), options, group?.querySelector('legend')?.textContent || '');
  return { element, kind, value, root, owner, members, panels, options, backing, key, state, shape, action, writable,
    hasBackingValue: backing.some(node => !!node.value) };
}

const sameNodes = (a: Element[], b: Element[]) => a.length === b.length && a.every((el, i) => el === b[i]);

export function sameWidget(a: WidgetSnapshot, b: WidgetSnapshot) {
  return a.element === b.element && a.kind === b.kind && a.root === b.root && a.owner === b.owner &&
    a.key === b.key && sameNodes(a.members, b.members) && sameNodes(a.backing, b.backing);
}

export function sameWidgetState(a: WidgetSnapshot, b: WidgetSnapshot) {
  return sameWidget(a, b) && (a.savedState
    ? a.value === b.value && a.savedState === hashSignatureParts(b.state, '', '')
    : a.state === b.state);
}

function checkedMember(snapshot: WidgetSnapshot) {
  const checked = snapshot.members.filter(node => node.matches(':checked,[aria-checked=true]'));
  return checked.length === 1 && !disabled(checked[0]) ? checked[0] : undefined;
}

export function widgetIssue(before: WidgetSnapshot, after: WidgetSnapshot, live: WidgetSnapshot) {
  if (!sameWidget(before, after) || !sameWidget(after, live)) return 'identity';
  if (sameWidgetState(before, live)) return 'restored';
  if (!sameWidgetState(live, after)) return 'changed';
  if (!sameNodes(live.panels, after.panels) || live.options !== after.options) return 'options';
  if (before.value || before.hasBackingValue || !after.value) return 'clear';
  if (after.kind === 'checkbox') return checkedMember(live) ? 'ready' : 'clear';
  if (after.kind === 'radio' && after.element instanceof HTMLInputElement) {
    const member = checkedMember(live);
    return member instanceof HTMLInputElement && member.checked ? 'ready' : 'clear';
  }
  if (after.action) return live.action === after.action ? 'ready' : 'clear';
  return after.writable && before.writable && live.writable ? 'ready' : 'clear';
}

export function canRestoreWidget(before: WidgetSnapshot, after: WidgetSnapshot) {
  const live = captureWidget(after.element);
  return !!live && widgetIssue(before, after, live) === 'ready';
}

function notify(input: HTMLInputElement) {
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

export async function restoreWidget(before: WidgetSnapshot, after: WidgetSnapshot, guard: () => boolean) {
  const el = after.element;
  const ready = () => guard() && canRestoreWidget(before, after);
  if (!ready()) return false;
  if (after.kind === 'radio' && el instanceof HTMLInputElement) {
    const member = checkedMember(after) as HTMLInputElement;
    setNativeChecked(member, false);
    notify(member);
  } else if (after.kind === 'checkbox' || after.action) {
    if (!tap(after.action ?? el, ready)) return false;
  } else if (el instanceof HTMLInputElement && after.writable) {
    setNativeValue(el, '');
    notify(el);
  } else return false;

  // Let controlled inputs settle. Never try a second mutation after rejection.
  let matched = false;
  for (let i = 0; i < 6; i++) {
    await new Promise(resolve => setTimeout(resolve, 25));
    if (!guard()) return false;
    const live = captureWidget(el);
    if (!live || !sameWidget(before, live)) return false;
    const restored = sameWidgetState(before, live);
    if (matched && restored) return true;
    matched = restored;
    if (live.value && live.value !== after.value) return false;
  }
  return false;
}
