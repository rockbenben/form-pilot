import { isSensitiveLabel, MAX_FIELD_SIZE } from '@/lib/capture/sensitive';
import { choiceLabel, radioGroup } from './heuristic/choices';
import { DATE_HOST, SELECT_HOST } from './doc-index';

export interface Widget {
  kind: 'radio' | 'checkbox' | 'date' | 'custom-select';
  value: string;
  key: string;
  choices?: string[];
  cascade?: boolean;
}

const cascade = '.ui-cascader-selection,.el-cascader,.ant-cascader,.ant-cascader-picker,.ivu-cascader,[aria-haspopup=tree]';
const combo = SELECT_HOST + ',.ivu-select-selection,.ui-select-selection,.ant-select-selector,.ant-c-select-selector';
const selected = '.ivu-select-selected-value,.ui-select-selected-value,.ant-select-selection-item,.ant-c-select-selection-item,.ant-cascader-picker-label,.el-select__selected-item:not(.el-select__placeholder),.el-cascader__label,.ui-cascader-label,.el-tag,.ant-select-selection-overflow-item:not(.ant-select-selection-overflow-item-suffix)';
const panel = '.ivu-date-picker-transfer,.ivu-date-picker-cells,.datepicker-panel,[role=listbox],[role=tree],[role=grid],.ant-select-dropdown,.ant-c-select-dropdown,.el-select-dropdown,.ui-select-dropdown,.ivu-select-dropdown,.el-cascader-panel,.ant-cascader-menus,.ui-cascader-menu,.ivu-cascader-menu,.ant-picker-dropdown,.el-picker-panel,.ant-c-picker-dropdown,.datepicker-pannel';
const option = '[role=option],[role=treeitem],[role=menuitemradio],.el-select-dropdown__item,.ant-select-item-option,.ant-c-select-item-option,.ivu-select-item,.ui-select-item,.ui-select-dropdown li,.el-cascader-node,.ant-cascader-menu-item,.ivu-cascader-menu-item';
const cell = '[data-date],[role=gridcell],td[title],button[aria-label],time[datetime]';
const norm = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const disabled = (el: Element) => !!el.closest(':disabled,[disabled],[aria-disabled=true],.is-disabled,.disabled,[class*="-cell-disabled"],[class*="-item-disabled"],[class*="-option-disabled"],[class*="-select-disabled"]');
const visible = (el: Element) => {
  if (el.closest('[inert],[hidden],[aria-hidden=true]')) return false;
  if (el.checkVisibility) return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') return false;
  }
  return true;
};

function refs(el: Element, attribute: string) {
  return (el.getAttribute(attribute) || '').split(/\s+/).map(id => id && el.ownerDocument.getElementById(id))
    .filter((node): node is HTMLElement => !!node);
}

function label(el: Element): string {
  return el.getAttribute('aria-label') || refs(el, 'aria-labelledby').map(e => e.textContent).join(' ').trim() ||
    (el instanceof HTMLInputElement ? choiceLabel(el) : el.textContent?.trim() || '');
}

function radios(el: Element): Element[] {
  if (el instanceof HTMLInputElement) return radioGroup(el);
  const root = el.closest('[role=radiogroup]');
  return root ? Array.from(root.querySelectorAll('[role=radio]')).filter(r => r.closest('[role=radiogroup]') === root) : [];
}

function checked(el: Element) {
  return el.matches(':checked,input[type=checkbox]:indeterminate,[aria-checked=true],[aria-checked=mixed]');
}

function display(el: Element, root: Element) {
  const input = el instanceof HTMLInputElement ? el : root.querySelector<HTMLInputElement>('input:not([type=hidden])');
  const value = input?.value || el.getAttribute('aria-valuetext') || root.getAttribute('aria-valuetext') ||
    root.querySelector(selected)?.textContent?.trim() || el.getAttribute('data-value') || root.getAttribute('data-value');
  if (value) return value;
  for (const node of linked(el)) {
    const item = node.querySelector('[role=option][aria-selected=true],[role=treeitem][aria-selected=true]');
    if (item && label(item)) return label(item);
  }
  if (root.querySelector('[class*="placeholder"]')) return '';
  const text = Array.from(root.childNodes, node =>
    node instanceof Element && node.matches(panel + ',svg,script,style') ? '' : node.textContent).join('').trim();
  if (text === root.getAttribute('aria-placeholder') || text === root.getAttribute('placeholder') ||
      /^(?:请(?:选择|输入)|select\b|choose\b|pick\b|--$)/i.test(text)) return '';
  return text;
}

export function widget(el: Element): Widget | undefined {
  const key = (kind: string, ...parts: unknown[]) => JSON.stringify([kind, el.id, el.getAttribute('name'),
    el.getAttribute('aria-label'), el.getAttribute('aria-labelledby'), el.getAttribute('placeholder'), ...parts]);
  if (el.matches('input[type=checkbox],[role=checkbox]')) {
    return { kind: 'checkbox', key: key('checkbox', label(el)), value: checked(el) ? 'true' : '', choices: ['true'] };
  }
  if (el.matches('input[type=radio],[role=radio],[role=radiogroup]')) {
    const items = radios(el);
    const labels = items.map(label);
    const index = items.findIndex(checked);
    const choices = labels.filter((s, i) => !!s && !disabled(items[i]) && labels.filter(t => norm(t) === norm(s)).length === 1);
    return { kind: 'radio', key: key('radio', labels, choices), value: index < 0 ? '' : labels[index] || 'true', choices };
  }
  if (el.matches('select,textarea,option,input[type=hidden],input[type=date],input[type=month],input[type=datetime-local]')) return;
  if (el.matches('input[type=search][role=combobox]:not([aria-controls],[aria-owns],[readonly])')) return;
  const date = el.closest(DATE_HOST);
  const root = date || (el instanceof HTMLInputElement && el.parentElement?.closest(combo)) || el.closest(combo);
  if (!root || el.closest('[role=option],[role=treeitem],[role=gridcell]')) return;
  if (date && el instanceof HTMLInputElement && !el.readOnly && !el.matches('[aria-readonly=true],[aria-haspopup=grid]')) return;
  const kind = date ? 'date' : 'custom-select';
  const path = !!el.closest(cascade);
  const raw = display(el, root);
  const value = date && /^\d{4}[/.]\d\d(?:[/.]\d\d)?$/.test(raw) ? raw.replace(/[/.]/g, '-') : raw;
  return { kind, key: key(kind, root.id, path, root.getAttribute('aria-label')), value, cascade: path };
}

function rendered(el: Element) {
  return visible(el) || (el instanceof HTMLInputElement &&
    (el.matches('[type=radio],[type=checkbox]') ? !!el.labels?.length && Array.from(el.labels).some(visible) :
      !!el.closest('.ant-select-selector,.ant-c-select-selector') && visible(el.closest('.ant-select-selector,.ant-c-select-selector')!)));
}

export function widgetSafe(el: Element): boolean {
  if (!el.isConnected || disabled(el) || el.closest('[inert],[hidden],[data-formpilot-restored]') || !rendered(el)) return false;
  const w = widget(el);
  if (!w || (w.choices && !w.choices.length)) return false;
  if (w.kind === 'custom-select' && linked(el).some(node => node.matches('[aria-multiselectable=true]'))) return false;
  const hints = [el.id, el.getAttribute('name'), el.getAttribute('placeholder'), el.getAttribute('title'),
    el.getAttribute('aria-label'), ...refs(el, 'aria-labelledby').map(l => l.textContent),
    el.closest('[role=radiogroup]')?.getAttribute('aria-label'), el.closest('fieldset')?.querySelector('legend')?.textContent,
    el.closest('label')?.textContent, ...(el instanceof HTMLInputElement ? Array.from(el.labels ?? [], l => l.textContent) : [])];
  if (w.kind === 'radio' || w.kind === 'checkbox') {
    hints.push(label(el), ...w.choices ?? []);
    if (el.matches('[readonly],[aria-readonly=true]') ||
        /consent|accept|agree|terms|privacy|authoriz|subscribe|sign.?up|declar|certify|同意|声明|条款|隐私|订阅|协议|授权|承诺|已读/i.test(hints.join(' '))) return false;
  }
  return !isSensitiveLabel(hints.join(' ')) && !el.closest('[aria-multiselectable=true],.ant-select-multiple,.ant-picker-range');
}

function accepts(w: Widget, value: string) {
  if (!value.trim() || value.length > MAX_FIELD_SIZE) return false;
  if (w.choices) return w.choices.includes(value);
  if (w.kind !== 'date') return true;
  if (!/^\d{4}-\d\d(?:-\d\d)?$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

export function widgetAccepts(el: Element, value: string) {
  const w = widget(el);
  return !!w && accepts(w, value);
}

function linked(el: Element) {
  const wrapper = el.closest('[role=combobox],[aria-controls],[aria-owns]') ?? el;
  return [...new Set([el, wrapper, el.parentElement?.closest('[role=combobox]')].flatMap(node => node ?
    [...refs(node, 'aria-controls'), ...refs(node, 'aria-owns')] : []))];
}

// Only inspect an already associated, finite list. Opening a remote search
// menu while building a preview could change the page or trigger a request.
export function linkedChoices(el: Element) {
  const owners = linked(el);
  if (owners.length !== 1 || !owners[0].matches('[role=listbox]:not([aria-multiselectable=true])')) return;
  const nodes = Array.from(owners[0].querySelectorAll('[role=option]'));
  if (!nodes.length || nodes.length > 150 || nodes.some(node => Number(node.getAttribute('aria-setsize')) > nodes.length)) return;
  const labels = nodes.filter(node => !disabled(node) && !node.matches('[hidden],[aria-hidden=true]')).map(label);
  return labels.filter(text => !!text.trim() && text.length <= MAX_FIELD_SIZE &&
    labels.filter(other => norm(text) === norm(other)).length === 1);
}

// A portal is usable only when linked to this control or when exactly one
// new popup appears. Never search for an option in an unrelated open list.
function popups(el: Element) {
  const all = Array.from(el.ownerDocument.querySelectorAll(panel)).filter(visible);
  return all.filter(p => !all.some(other => p !== other && other.contains(p)));
}

// Native activation dispatches trusted input/change even for a synthetic
// click. Suppress only events synchronous with this specific activation.
const activating = new WeakSet<Element>();
export function widgetActivation(el: Element) { return activating.has(el); }

function tap(el: Element, guard: () => boolean) {
  if (disabled(el) || el.closest('a[href],input[type=submit],input[type=reset]')) return false;
  for (const type of ['mousedown', 'mouseup', 'click']) {
    if (!guard() || !el.isConnected || disabled(el)) return false;
    if (type === 'click' && el.closest('button:not([type=button])')) {
      el.addEventListener('click', e => e.preventDefault(), { once: true });
    }
    activating.add(el);
    try { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true })); }
    finally { activating.delete(el); }
  }
  return true;
}

function matches(el: Element, value: string, date: boolean) {
  if (!date) return norm(label(el)) === norm(value);
  return ['title', 'data-date', 'datetime', 'aria-label'].some(attr => el.getAttribute(attr) === value) ||
    el.textContent?.trim() === value;
}

const pause = () => new Promise(resolve => setTimeout(resolve, 20));

async function pick(el: Element, w: Widget, value: string, guard: () => boolean, alternatives: readonly string[]) {
  const previous = popups(el);
  const trigger = el.closest('.ant-select-selector,.ant-c-select-selector') || el;
  const date = w.kind === 'date';
  const parts = w.cascade ? value.split(/\s*(?:>|›|→|\/)\s*/) : [value];
  if (!parts.every(Boolean) || parts.length > 8) return false;
  const blank = () => guard() && widget(el)?.value === '';
  const opened = !el.matches('[aria-expanded=true]') && !linked(el).some(visible);
  if (opened && !tap(trigger, blank)) return false;
  let last: Element | undefined;
  const visited = new Set<string>();
  try {
    for (let i = 0; i < parts.length; i++) {
      let picked = false;
      for (let tries = 0; tries < 20 && blank(); tries++) {
        const owned = linked(el);
        const roots = owned.length ? owned.filter(visible).map(node =>
          node.closest('.ant-select-dropdown,.ant-c-select-dropdown,.el-cascader-panel,.ant-cascader-menus') ?? node)
          : popups(el).filter(p => !previous.includes(p));
        const root = [...new Set(roots)];
        if (root.length === 1) {
          const levels = Array.from(root[0].querySelectorAll('.el-cascader-menu,.ant-cascader-menu,.ivu-cascader-menu,.ui-cascader-menu,[role=menu],[role=listbox]')).filter(visible);
          const scope = levels.length > 1 ? levels[i] : root[0];
          const items = Array.from(scope?.querySelectorAll(date ? cell : option) ?? []).filter(node =>
            node !== last && visible(node) && !disabled(node));
          const wanted = date || w.cascade ? [parts[i]] : [value, ...alternatives];
          for (const name of wanted) {
            if (!name.trim()) continue;
            const candidates = items.filter(node => matches(node, name, date));
            if (candidates.length > 1) return false;
            if (!candidates.length) continue;
            last = candidates[0];
            parts[i] = name;
            if (!tap(last, blank)) return false;
            picked = true;
            break;
          }
          if (picked) break;
          // A full ISO date on each cell identifies the visible month even
          // when neighbouring months share the same day numbers.
          if (date && value.length === 10) {
            const dates = items.map(node => node.getAttribute('data-date') || node.getAttribute('title') ||
              node.getAttribute('aria-label') || '').filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s)).sort();
            const month = dates[Math.floor(dates.length / 2)]?.slice(0, 7);
            if (month && month !== value.slice(0, 7) && !visited.has(month) && !dates.includes(value)) {
              const direction = month < value ? 'next' : 'prev';
              const links = Array.from(root[0].querySelectorAll(
                '.ant-picker-header-' + direction + '-btn,.ant-c-picker-header-' + direction +
                '-btn,.el-date-picker__' + direction + '-btn .el-icon-arrow-' + (direction === 'next' ? 'right' : 'left') +
                ',[data-action="' + direction + '-month"]')).filter(node => visible(node) && !disabled(node));
              if (links.length === 1) {
                visited.add(month);
                if (!tap(links[0], blank)) return false;
              }
            }
          }
        }
        await pause();
      }
      if (!picked) return false;
      await pause();
    }
    for (let tries = 0; tries < 10 && guard(); tries++) {
      const actual = widget(el)?.value;
      if (actual) return w.cascade ? norm(actual).replace(/\s*(?:>|›|→|\/)\s*/g, '/') === norm(parts.join('/')) :
        norm(actual) === norm(parts[0]);
      await pause();
    }
    return false;
  } finally {
    if (opened && blank() && el.matches('[aria-expanded=true]')) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }
  }
}

export async function writeWidget(el: Element, value: string, guard: () => boolean = () => true,
  alternatives: readonly string[] = []): Promise<boolean> {
  const w = widget(el);
  if (!w || w.value || !accepts(w, value) || !widgetSafe(el) || !guard()) return false;
  const owner = el.closest('form');
  let interrupted = false;
  const interrupt = (event: Event) => { if (event.isTrusted) interrupted = true; };
  const events = ['pointerdown', 'keydown', 'beforeinput'];
  const current = () => !interrupted && guard() && el.closest('form') === owner && el.isConnected &&
    !disabled(el) && widget(el)?.key === w.key;
  for (const event of events) el.ownerDocument.addEventListener(event, interrupt, true);
  try {
    if (w.kind !== 'radio' && w.kind !== 'checkbox') return await pick(el, w, value, current, alternatives);
    const target = w.kind === 'checkbox' ? el : radios(el).find(item => label(item) === value);
    if (!target || !rendered(target) || !tap(target, () => current() && !widget(el)?.value)) return false;
    await pause();
    return current() && checked(target) && widget(el)?.value === value;
  } finally {
    for (const event of events) el.ownerDocument.removeEventListener(event, interrupt, true);
  }
}

export { radios, linked, visible, disabled, tap };
