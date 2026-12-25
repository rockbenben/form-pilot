import type { InputType } from '@/lib/engine/adapters/types';
import { cssEscape } from '@/lib/capture/css-escape';
import { setNativeValue, setNativeChecked } from '@/lib/capture/native-set';
import { isVisuallyHidden, findVisualProxy } from '@/lib/capture/widget-proxy';
import { textWithoutControls } from '@/lib/engine/doc-index';
import { expandValueCandidates, parseYearMonth } from './value-match';

export interface FillOptions {
  resumePath?: string;
  candidates?: string[];
}

export function dispatchInputEvents(el: Element): void {
  el.dispatchEvent(new FocusEvent('focus', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new FocusEvent('blur', { bubbles: true, cancelable: true }));
}

export function syncHiddenProxy(el: HTMLInputElement): void {
  if (isVisuallyHidden(el)) {
    const proxy = findVisualProxy(el);
    if (proxy) { try { proxy.click(); } catch { /* ignore */ } }
  }
}

export function matchSelectOption(
  el: HTMLSelectElement,
  value: string,
  resumePath?: string,
): HTMLOptionElement | undefined {
  const options = Array.from(el.options);
  const candidates = expandValueCandidates(value, resumePath);
  for (const cand of candidates) {
    const lower = cand.toLowerCase();
    const hit =
      options.find((opt) => opt.text.trim() === cand || opt.value === cand)
      ?? options.find(
        (opt) => opt.text.toLowerCase().includes(lower) || opt.value.toLowerCase().includes(lower),
      )
      ?? options.find((opt) => {
        const optText = opt.text.toLowerCase().trim();
        const optValue = opt.value.toLowerCase();
        return (optText.length > 0 && lower.includes(optText)) || (optValue.length > 0 && lower.includes(optValue));
      });
    if (hit) return hit;
  }
  return undefined;
}

function fillText(el: HTMLInputElement | HTMLTextAreaElement, value: string): boolean {
  if (el.readOnly || el.disabled) return false;
  // Focus BEFORE mutating `.value`: React controlled widgets with an onFocus
  // state update (e.g. Ant Design TextArea on 猎聘) re-render on focus and
  // reset `.value` to the previous state if focus fires after setNativeValue.
  try { el.focus?.(); } catch { /* ignore */ }
  el.dispatchEvent(new FocusEvent('focus', { bubbles: true, cancelable: true }));
  setNativeValue(el, value);
  const inputEvt = typeof InputEvent === 'function'
    ? new InputEvent('input', { bubbles: true, cancelable: true, data: value, inputType: 'insertText' })
    : new Event('input', { bubbles: true, cancelable: true });
  el.dispatchEvent(inputEvt);
  el.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new FocusEvent('blur', { bubbles: true, cancelable: true }));
  return el.value === value;
}

function fillSelect(el: HTMLSelectElement, value: string, resumePath?: string): boolean {
  const matched = matchSelectOption(el, value, resumePath);
  if (!matched) return false;
  setNativeValue(el, matched.value);
  dispatchInputEvents(el);
  return true;
}

function fillRadio(el: HTMLInputElement, value: string, resumePath?: string): boolean {
  const name = el.getAttribute('name');
  let allRadios: HTMLInputElement[];

  if (name) {
    const root = el.closest('form') ?? el.ownerDocument;
    if (!root) return false;
    allRadios = Array.from(
      root.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${cssEscape(name)}"]`),
    );
  } else {
    const parent = el.parentElement?.closest('div, fieldset, form') ?? el.parentElement;
    allRadios = parent
      ? Array.from(parent.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
      : [];
  }
  if (allRadios.length === 0) return false;

  const candidates = expandValueCandidates(value, resumePath);
  let target: HTMLInputElement | undefined;

  for (const cand of candidates) {
    const lowerValue = cand.toLowerCase();
    target = allRadios.find((r) => r.value.toLowerCase() === lowerValue);
    if (target) break;

    target = allRadios.find((r) => {
      const id = r.getAttribute('id');
      if (id) {
        try {
          const label = r.ownerDocument.querySelector(`[for="${cssEscape(id)}"]`);
          if (label?.textContent?.trim().toLowerCase().includes(lowerValue)) return true;
        } catch { /* fall through */ }
      }
      const parentLabel = r.closest('label');
      if (parentLabel && textWithoutControls(parentLabel).toLowerCase().includes(lowerValue)) return true;

      for (const dir of ['previousSibling', 'nextSibling'] as const) {
        let sibling: Node | null = r[dir];
        while (sibling) {
          const text = sibling.textContent?.trim().toLowerCase() ?? '';
          if (text && text.includes(lowerValue)) return true;
          sibling = sibling[dir];
        }
      }
      const wrapper = r.parentElement?.parentElement;
      if (wrapper && textWithoutControls(wrapper).toLowerCase().includes(lowerValue)) return true;
      return false;
    });
    if (target) break;
  }

  if (!target) return false;
  setNativeChecked(target, true);
  dispatchInputEvents(target);
  syncHiddenProxy(target);
  return true;
}

function fillCheckbox(el: HTMLInputElement, value: string): boolean {
  const shouldCheck = ['true', 'yes', '是', '1'].includes(value.toLowerCase().trim());
  const prior = el.checked;
  setNativeChecked(el, shouldCheck);
  dispatchInputEvents(el);
  if (prior !== shouldCheck) syncHiddenProxy(el);
  return true;
}

function fillContenteditable(el: HTMLElement, value: string): boolean {
  el.textContent = value;
  dispatchInputEvents(el);
  return (el.textContent ?? '') === value;
}

const OVERLAY_SELECTORS = [
  '.moka-select-dropdown [class*="option"]',
  '.moka-dropdown-item',
  '[class*="select-dropdown"] [class*="option"]',
  '[class*="dropdown-option"]',
  '[role="listbox"] [role="option"]',
  '[role="option"]',
  '.dropdown-menu li',
  '.dropdown-item',
  '.el-select-dropdown__item',
  '.ant-select-item-option',
  '.ant-c-select-item-option',
  '.ivu-select-item',
  '.ui-select-item',
  '.ui-select-dropdown li',
  '[class*="option"]',
  '[class*="dropdown"] li',
];

const IGNORED_OPTION_RE = /^(无匹配数据|暂无数据|加载中|请选择|不限|no data|loading)$/i;

function dispatchMouseTap(el: Element): void {
  el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}

const HIDDEN_OVERLAY_CLASS_RE =
  /(?:^|\s)(?:[\w-]*leave-active|[\w-]*leave-to|ant(?:-[a-z]+)?-(?:select|picker)-dropdown-hidden)(?=\s|$)/i;

function makeVisibilityChecker(doc: Document): (node: Element) => boolean {
  const visCache = new Map<Element, boolean>();
  const isNodeVisible = (node: Element): boolean => {
    const cached = visCache.get(node);
    if (cached !== undefined) return cached;
    let ok = true;
    const st = (node as HTMLElement).style;
    const cls = typeof node.className === 'string' ? node.className : '';
    if (st && (st.display === 'none' || st.visibility === 'hidden')) ok = false;
    else if (node.getAttribute?.('aria-hidden') === 'true') ok = false;
    else if (cls && HIDDEN_OVERLAY_CLASS_RE.test(cls)) ok = false;
    else if (typeof doc.defaultView?.getComputedStyle === 'function') {
      const cs = doc.defaultView.getComputedStyle(node as HTMLElement);
      if (cs.display === 'none' || cs.visibility === 'hidden') ok = false;
    }
    if (ok && node.parentElement && node.parentElement !== doc.documentElement) {
      ok = isNodeVisible(node.parentElement);
    }
    visCache.set(node, ok);
    return ok;
  };
  return isNodeVisible;
}

function tryPickVisibleOption(doc: Document, candidates: string[], scope?: Element | null): Element | null {
  const isNodeVisible = makeVisibilityChecker(doc);
  const lowers = candidates.map((c) => c.toLowerCase().trim()).filter(Boolean);
  if (lowers.length === 0) return null;

  const roots: ParentNode[] = scope ? [scope, doc] : [doc];
  for (const root of roots) {
    for (const selector of OVERLAY_SELECTORS) {
      const raw = root.querySelectorAll(selector);
      if (raw.length === 0) continue;

      const visible: Array<{ el: Element; text: string }> = [];
      for (let i = 0; i < raw.length; i++) {
        const opt = raw[i];
        if (!isNodeVisible(opt)) continue;
        if (opt.classList?.contains('disabled') || opt.getAttribute('aria-disabled') === 'true') continue;
        const text = opt.textContent?.trim().toLowerCase() ?? '';
        if (!text || IGNORED_OPTION_RE.test(text)) continue;
        visible.push({ el: opt, text });
      }
      if (visible.length === 0) continue;

      let exact: Element | null = null;
      let partial: Element | null = null;
      let reverse: Element | null = null;

      for (const lower of lowers) {
        for (let i = 0; i < visible.length; i++) {
          const { el: opt, text } = visible[i];
          if (text === lower) { exact = opt; break; }
          if (!partial && text.includes(lower)) partial = opt;
          else if (!reverse && text.length >= 2 && lower.includes(text)) reverse = opt;
        }
        if (exact) break;
      }
      const match = exact ?? partial ?? reverse;
      if (match) {
        dispatchMouseTap(match);
        return match;
      }
    }
  }
  return null;
}

const nextTick = (ms = 20) => new Promise<void>((r) => setTimeout(r, ms));

async function finishCascaderSubmenu(doc: Document, picked: Element, rawValue: string): Promise<void> {
  if (!picked.classList?.contains('ui-select-item-arrow')) return;
  await nextTick(25);
  const menus = Array.from(doc.querySelectorAll('.ui-cascader-menu'));
  if (menus.length < 2) return;
  const subMenu = menus[menus.length - 1];
  const isVis = makeVisibilityChecker(doc);
  if (!isVis(subMenu)) return;
  const items = Array.from(subMenu.querySelectorAll('.ui-select-item, li')).filter(isVis);
  const wantSub = /非全日制/.test(rawValue) ? '非全日制' : '全日制';
  const sub = items.find((i) => (i.textContent?.trim() ?? '') === wantSub) ?? items[0];
  if (sub) dispatchMouseTap(sub);
}

async function fillCustomSelect(el: Element, value: string, opts?: FillOptions): Promise<boolean> {
  // Ant Design (rc-select) opens its dropdown on mousedown against the selector wrapper,
  // ignoring click events dispatched solely to the opacity:0 combobox input.
  const triggerTarget = el.closest('.ant-select-selector, .ant-c-select-selector') ?? el;
  const localScope = el.closest('.el-select, .ui-select, .ivu-select');
  dispatchMouseTap(triggerTarget);
  const doc = el.ownerDocument;
  if (!doc) return false;
  const candidates = opts?.candidates?.length ? opts.candidates : expandValueCandidates(value, opts?.resumePath);

  // Fast path: synchronous dropdown already mounted
  const immediate = tryPickVisibleOption(doc, candidates, localScope);
  if (immediate) {
    await finishCascaderSubmenu(doc, immediate, value);
    await nextTick(20);
    return true;
  }

  // Async dropdown: react immediately via MutationObserver (60ms ceiling)
  const picked = await new Promise<Element | null>((resolve) => {
    let settled = false;
    const finish = (hit: Element | null) => {
      if (settled) return;
      settled = true;
      obs.disconnect();
      clearTimeout(timer);
      if (!hit) {
        doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }
      resolve(hit);
    };
    const obs = new MutationObserver(() => {
      const hit = tryPickVisibleOption(doc, candidates, localScope);
      if (hit) finish(hit);
    });
    if (doc.body) obs.observe(doc.body, { childList: true, subtree: true, attributes: true });
    const timer = setTimeout(() => finish(tryPickVisibleOption(doc, candidates, localScope)), 60);
  });

  if (picked) {
    await finishCascaderSubmenu(doc, picked, value);
    await nextTick(20);
    return true;
  }
  return false;
}

// ─── Read-Only JS Month/Year DatePicker Filler ────────────────────────────────

const MONTH_ALIASES: readonly (readonly string[])[] = [
  ['一月', '1月', '01月', 'jan', 'january'],
  ['二月', '2月', '02月', 'feb', 'february'],
  ['三月', '3月', '03月', 'mar', 'march'],
  ['四月', '4月', '04月', 'apr', 'april'],
  ['五月', '5月', '05月', 'may'],
  ['六月', '6月', '06月', 'jun', 'june'],
  ['七月', '7月', '07月', 'jul', 'july'],
  ['八月', '8月', '08月', 'aug', 'august'],
  ['九月', '9月', '09月', 'sep', 'sept', 'september'],
  ['十月', '10月', 'oct', 'october'],
  ['十一月', '11月', 'nov', 'november'],
  ['十二月', '12月', 'dec', 'december'],
];

const PICKER_PANEL_SELECTOR =
  '.ant-c-picker-dropdown, .ant-picker-dropdown, .el-picker-panel, .datepicker-pannel, .ivu-date-picker .ivu-select-dropdown';

function findVisiblePickerPanel(doc: Document): Element | null {
  const isVis = makeVisibilityChecker(doc);
  const panels = doc.querySelectorAll(PICKER_PANEL_SELECTOR);
  for (let i = panels.length - 1; i >= 0; i--) {
    if (isVis(panels[i])) return panels[i];
  }
  return null;
}

function isDisabledCell(el: Element): boolean {
  const cls = typeof el.className === 'string' ? el.className : '';
  return (
    /\bdisabled\b|picker-cell-disabled/i.test(cls)
    || el.getAttribute('aria-disabled') === 'true'
    || (el as HTMLButtonElement).disabled === true
  );
}

async function fillDatePicker(el: HTMLInputElement, value: string): Promise<boolean> {
  const parsed = parseYearMonth(value);
  if (!parsed) return false;
  const doc = el.ownerDocument;
  if (!doc) return false;

  try { el.focus?.(); } catch { /* ignore */ }
  dispatchMouseTap(el);

  let panel = findVisiblePickerPanel(doc);
  if (!panel) {
    panel = await new Promise<Element | null>((resolve) => {
      let settled = false;
      const done = (p: Element | null) => {
        if (settled) return;
        settled = true;
        obs.disconnect();
        clearTimeout(t);
        resolve(p);
      };
      const obs = new MutationObserver(() => {
        const p = findVisiblePickerPanel(doc);
        if (p) done(p);
      });
      if (doc.body) obs.observe(doc.body, { childList: true, subtree: true, attributes: true });
      const t = setTimeout(() => done(findVisiblePickerPanel(doc)), 80);
    });
  }
  if (!panel) return false;

  const isVis = makeVisibilityChecker(doc);

  if (parsed.isPresent) {
    const presentBtn = Array.from(panel.querySelectorAll('button, span, a, td, li')).find(
      (n) => isVis(n) && !isDisabledCell(n) && /^(至今|present)$/i.test(n.textContent?.trim() ?? ''),
    );
    if (presentBtn) {
      dispatchMouseTap(presentBtn);
      return true;
    }
    doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return false;
  }

  const { year, month } = parsed;
  const ymTitle = `${year}-${String(month).padStart(2, '0')}`;

  // Step 1: navigate to the target year (handles decade grids like BOSS and single-year month panels like Ant/Element/iView)
  for (let step = 0; step < 50; step++) {
    panel = findVisiblePickerPanel(doc);
    if (!panel) return false;

    // 1a. Decade / year-grid mode (BOSS `.datepicker-year`, Element `.el-year-table`, Ant `.ant-picker-year-panel`)
    const yearCells = Array.from(
      panel.querySelectorAll('.cell.year, .el-year-table .cell, .ant-c-picker-year-panel .ant-c-picker-cell-inner, .ant-picker-year-panel .ant-picker-cell-inner'),
    ).filter((c) => isVis(c));
    if (yearCells.length > 0) {
      const targetYearCell = yearCells.find((c) => c.textContent?.trim().replace(/年$/, '') === String(year) && !isDisabledCell(c));
      if (targetYearCell) {
        dispatchMouseTap(targetYearCell);
        await nextTick(20);
        break;
      }
      const nums = yearCells
        .map((c) => parseInt(c.textContent?.trim() ?? '', 10))
        .filter((n) => n >= 1900 && n <= 2100);
      if (nums.length === 0) break;
      const minY = Math.min(...nums);
      const maxY = Math.max(...nums);
      const navSel = year < minY
        ? '.prev, .el-icon-d-arrow-left, .ant-c-picker-header-super-prev-btn, .ant-picker-header-super-prev-btn'
        : (year > maxY ? '.next, .el-icon-d-arrow-right, .ant-c-picker-header-super-next-btn, .ant-picker-header-super-next-btn' : '');
      const navBtn = navSel ? panel.querySelector(navSel) : null;
      if (!navBtn || isDisabledCell(navBtn)) break;
      dispatchMouseTap(navBtn);
      await nextTick(15);
      continue;
    }

    // 1b. Single-year month panel mode (Ant Design, Element UI, iView, BOSS `.datepicker-month`)
    const yearHeader = panel.querySelector(
      '.ant-c-picker-year-btn, .ant-picker-year-btn, .el-date-picker__header-label, .ivu-date-picker-header-label, .month-year-btn, .picker-header span',
    );
    const headerMatch = yearHeader?.textContent?.match(/(\d{4})/);
    if (!headerMatch) break;
    const shownYear = parseInt(headerMatch[1], 10);
    if (shownYear === year) break;

    const navSel = year < shownYear
      ? '.ant-c-picker-header-super-prev-btn, .ant-picker-header-super-prev-btn, .el-icon-d-arrow-left, [aria-label="前一年"], .ivu-date-picker-prev-btn-arrow-double, .picker-header .prev'
      : '.ant-c-picker-header-super-next-btn, .ant-picker-header-super-next-btn, .el-icon-d-arrow-right, [aria-label="后一年"], .ivu-date-picker-next-btn-arrow-double, .picker-header .next';
    const navBtn = panel.querySelector(navSel);
    if (!navBtn || isDisabledCell(navBtn)) break;
    dispatchMouseTap(navBtn);
    await nextTick(15);
  }

  // Step 2: pick the target month cell
  panel = findVisiblePickerPanel(doc);
  if (!panel) return false;

  const byTitle = panel.querySelector(`td[title="${ymTitle}"], [title="${ymTitle}"]`);
  if (byTitle && isVis(byTitle) && !isDisabledCell(byTitle)) {
    dispatchMouseTap(byTitle);
    await nextTick(25);
    return true;
  }

  const aliases = MONTH_ALIASES[month - 1] ?? [];
  const monthCells = Array.from(
    panel.querySelectorAll(
      '.el-month-table .cell, .cell.month, .ant-c-picker-cell-inner, .ant-picker-cell-inner, .ivu-date-picker-cells-cell em, .ivu-date-picker-cells-cell',
    ),
  ).filter((c) => isVis(c) && !isDisabledCell(c));

  const targetMonthCell = monthCells.find((c) => {
    const txt = c.textContent?.trim().toLowerCase() ?? '';
    return aliases.includes(txt);
  });
  if (targetMonthCell) {
    dispatchMouseTap(targetMonthCell);
    await nextTick(25);
    return true;
  }

  doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return false;
}

export async function fillElement(
  el: Element,
  value: string,
  inputType: InputType,
  opts?: FillOptions,
): Promise<boolean> {
  if (!value) return false;
  switch (inputType) {
    case 'text':
    case 'textarea':
      return fillText(el as HTMLInputElement | HTMLTextAreaElement, value);
    case 'date': {
      const inp = el as HTMLInputElement;
      if (inp.readOnly) return fillDatePicker(inp, value);
      return fillText(inp, value);
    }
    case 'select':
      return fillSelect(el as HTMLSelectElement, value, opts?.resumePath);
    case 'radio':
      return fillRadio(el as HTMLInputElement, value, opts?.resumePath);
    case 'checkbox':
      return fillCheckbox(el as HTMLInputElement, value);
    case 'custom-select':
      return fillCustomSelect(el, value, opts);
    case 'contenteditable':
      return fillContenteditable(el as HTMLElement, value);
    default:
      return false;
  }
}

