import { cssEscape } from '@/lib/capture/css-escape';

const SKIP_HEADING_TAGS = new Set(['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'FORM', 'SCRIPT', 'STYLE']);
const FORM_ITEM_CLASS_RE =
  /(?:^|\s)(?:ant(?:-[a-z]+)?-form-item|el-form-item|ivu-form-item|form-item|form-group|field-item|profileLib__item)(?=\s|$)/;
const FORM_ITEM_LABEL_SELECTOR =
  '[class*="form-item-label"], [class*="form-item__label"], [class*="item-label"], label, .label, .title, h3, h4';

const PICKER_TRIGGER = '[role=combobox],[aria-haspopup=listbox],[aria-haspopup=tree],[aria-haspopup=grid]';
export const SELECT_HOST = '[role=combobox],[aria-haspopup=listbox],[aria-haspopup=tree],.el-select,.ant-select,' +
  '.ant-c-select,.ivu-select,.ui-select,.ui-cascader-selection,.el-cascader,.ant-cascader,.ant-cascader-picker,.ivu-cascader';
export const DATE_HOST = '.el-date-editor,.ant-picker,.ant-c-picker,.ivu-date-picker,.datepicker-wrap,[aria-haspopup=grid]';

// Prefer the live input over a wrapper. Never index the options as fields.
function standaloneWidget(el: Element) {
  if (!el.hasAttribute('role') && !el.hasAttribute('aria-haspopup') && !el.hasAttribute('class')) return false;
  if (el.matches('[role=checkbox],[role=radio]')) return !el.querySelector('input');
  if (!el.matches(SELECT_HOST + ',[aria-haspopup=grid]') || el.matches('.ivu-select,.ui-select')) return false;
  return !el.querySelector('input:not([type=hidden]),select,.ivu-select-selection,.ui-select-selection,' + PICKER_TRIGGER);
}

/** True for iView / BOSS `.ivu-select-selection` and `.ui-select-selection` widgets without an inner text input. */
export function isCustomSelectSelection(el: Element): boolean {
  const cls = el.classList;
  if (!cls) return false;
  const isIvu = cls.contains('ivu-select-selection');
  const isUi = !isIvu && cls.contains('ui-select-selection');
  if (!isIvu && !isUi) return false;
  const root = el.closest(isIvu ? '.ivu-select' : '.ui-select');
  if (root?.classList.contains(isIvu ? 'ivu-select-disabled' : 'ui-select-disabled')) return false;
  if (root) {
    const inputs = root.querySelectorAll('input');
    for (let i = 0; i < inputs.length; i++) {
      if ((inputs[i].getAttribute('type') ?? 'text').toLowerCase() !== 'hidden') return false;
    }
  }
  return true;
}

function isInlineHidden(el: Element): boolean {
  if (el.hasAttribute('hidden')) return true;
  const st = (el as HTMLElement).style;
  return !!st && (st.display === 'none' || st.visibility === 'hidden');
}

function isNodeCssHidden(node: Element, win: Window | null, cache: Map<Element, boolean>): boolean {
  const cached = cache.get(node);
  if (cached !== undefined) return cached;
  let hidden = isInlineHidden(node);
  if (!hidden && win && typeof win.getComputedStyle === 'function') {
    try {
      const cs = win.getComputedStyle(node);
      if (cs.display === 'none' || cs.visibility === 'hidden') hidden = true;
    } catch { /* jsdom edge cases */ }
  }
  cache.set(node, hidden);
  return hidden;
}

function isControlHidden(el: Element, stopAt: Element, win: Window | null, cache: Map<Element, boolean>): boolean {
  // Visually hidden radio/checkbox inputs (or their decorative `<span class="radio-inner">`)
  // inside a visible `<label>` stay included; only the enclosing `<label>` or an outer
  // ancestor container (closed modal/dialog) being hidden hides the control.
  const choice = isChoiceInput(el);
  const anchor = choice ? (el.closest('label') ?? el) : el;
  if ((!choice || anchor !== el) && isNodeCssHidden(anchor, win, cache)) return true;
  let cur = anchor.parentElement;
  while (cur && cur !== stopAt && cur.tagName !== 'HTML') {
    if (isNodeCssHidden(cur, win, cache)) return true;
    cur = cur.parentElement;
  }
  return false;
}

export interface DocumentIndex {
  readonly controls: HTMLElement[];
  readonly forMap: Map<string, string>;
  readonly hasControl: WeakSet<Element>;
  readonly tagTypeOrdinal: WeakMap<Element, number>;
}

/** Walk text nodes inside `el`, skipping descendant form controls (zero cloneNode). */
export function textWithoutControls(el: Element): string {
  let out = '';
  const stack: Node[] = [el];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.nodeType === 3) {
      out += node.nodeValue ?? '';
    } else if (node.nodeType === 1) {
      const tag = (node as Element).tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') continue;
      const children = node.childNodes;
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }
  }
  return out.trim();
}

export function hashSignatureParts(labelText: string, placeholder: string, aria: string): string {
  const s = `${labelText}|${placeholder}|${aria}`;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

/** Single-pass O(N) DOM index shared across probe, scan, fill, serialize, and restore. */
export function indexDocument(root: Document | Element): DocumentIndex {
  const forMap = new Map<string, string>();
  const controls: HTMLElement[] = [];
  const hasControl = new WeakSet<Element>();
  const tagTypeCounts = new Map<string, number>();
  const tagTypeOrdinal = new WeakMap<Element, number>();

  const start: Element | null =
    'documentElement' in root ? (root.body ?? root.documentElement) : root;
  if (!start) return { controls, forMap, hasControl, tagTypeOrdinal };

  const doc = start.ownerDocument;
  const win = (doc?.styleSheets?.length ?? 0) > 0 ? (doc?.defaultView ?? null) : null;
  const cssHiddenCache = new Map<Element, boolean>();
  const rawControls: HTMLElement[] = [];

  const stack: Element[] = [start];
  while (stack.length > 0) {
    const el = stack.pop()!;
    // Never prune inside a `<label>` during inline-style DFS because UI kits (e.g. BOSS
    // `<label class="radio"><span class="radio-inner" style="display:none"><input type="radio"></span></label>`)
    // hide the decorative inner span while the `<label>` itself is the visible control.
    if (el !== start && !isChoiceInput(el) && isInlineHidden(el) && !el.closest('label')) continue;

    const children = el.children;
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);

    const forAttr = el.getAttribute('for');
    if (forAttr && !forMap.has(forAttr)) {
      const txt = textWithoutControls(el);
      if (txt) forMap.set(forAttr, txt);
    }

    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      rawControls.push(el as HTMLElement);
    } else if (isCustomSelectSelection(el) || standaloneWidget(el)) {
      rawControls.push(el as HTMLElement);
    } else {
      const ce = el.getAttribute('contenteditable');
      if (ce === 'true' || ce === '' || ce === 'plaintext-only' || (el as HTMLElement).isContentEditable) {
        rawControls.push(el as HTMLElement);
      }
    }
  }

  const radioGroups = new Set<Element>();
  for (let i = 0; i < rawControls.length; i++) {
    const el = rawControls[i];
    if (isControlHidden(el, start, win, cssHiddenCache)) continue;
    if (el.matches('[role=radio]:not(input)')) {
      const group = el.closest('[role=radiogroup]');
      if (!group || radioGroups.has(group) || el.matches(':disabled,[aria-disabled=true]')) continue;
      radioGroups.add(group);
    }
    let p = el.parentElement;
    while (p && !hasControl.has(p)) {
      hasControl.add(p);
      p = p.parentElement;
    }
    const tag = el.tagName;
    const key = tag === 'INPUT'
      ? (el.getAttribute('type') ? `INPUT|${el.getAttribute('type')}` : 'INPUT')
      : (isCustomSelectSelection(el) ? 'CUSTOM_SELECT' : tag);
    const n = (tagTypeCounts.get(key) ?? 0) + 1;
    tagTypeCounts.set(key, n);
    tagTypeOrdinal.set(el, n);
    controls.push(el);
  }

  return { controls, forMap, hasControl, tagTypeOrdinal };
}

function isChoiceInput(el: Element): boolean {
  if (el.tagName !== 'INPUT') return false;
  const type = (el.getAttribute('type') ?? '').toLowerCase();
  return type === 'radio' || type === 'checkbox';
}

function containsControl(el: Element, index?: DocumentIndex): boolean {
  return index ? index.hasControl.has(el) : !!el.querySelector('input,select,textarea,[contenteditable]');
}

function findGroupHeadingIndexed(el: Element, index?: DocumentIndex): string {
  const choice = isChoiceInput(el);
  let cur: Element | null = el;
  for (let depth = 0; depth < 5 && cur; depth++) {
    const parent: Element | null = cur.parentElement;
    if (choice && parent?.tagName === 'FIELDSET') {
      for (let c = parent.firstElementChild; c; c = c.nextElementSibling) {
        if (c.tagName === 'LEGEND') {
          const text = c.textContent?.trim();
          if (text) return text;
          break;
        }
      }
    }
    let sib = cur.previousElementSibling;
    while (sib) {
      if (SKIP_HEADING_TAGS.has(sib.tagName) || sib.tagName === 'LEGEND' || containsControl(sib, index) || sib.hasAttribute('for')) {
        if (!choice) return '';
        sib = sib.previousElementSibling;
        continue;
      }
      const text = sib.textContent?.trim();
      if (text && text.length > 0 && text.length <= 200) return text;
      sib = sib.previousElementSibling;
    }
    cur = parent;
    if (cur?.tagName === 'BODY') break;
  }
  return '';
}

function findSingleFieldFormHeading(formItem: Element): string {
  const candidates: Element[] = [];
  const nearForm = formItem.closest('form');
  if (nearForm) candidates.push(nearForm);
  const nearModal = formItem.closest('[class*="item-form"], [role="dialog"], .ant-modal');
  if (nearModal && nearModal !== nearForm) candidates.push(nearModal);

  for (const host of candidates) {
    const visibleControls = Array.from(host.querySelectorAll('input, select, textarea')).filter((c) => {
      if (c.tagName !== 'INPUT') return true;
      const t = (c.getAttribute('type') ?? 'text').toLowerCase();
      return t !== 'hidden' && t !== 'submit' && t !== 'reset' && t !== 'button' && t !== 'image' && t !== 'file';
    });
    if (visibleControls.length !== 1) continue;
    const heads = host.querySelectorAll('h2, h3, h4, .title, [class*="modal-title"]');
    for (let i = 0; i < heads.length; i++) {
      const h = heads[i];
      if (formItem.contains(h) || h.contains(formItem)) continue;
      const txt = textWithoutControls(h).replace(/\s+/g, ' ').trim();
      if (txt && txt.length <= 60) return txt;
    }
  }
  return '';
}

function findFormItemLabelIndexed(el: Element, index?: DocumentIndex): string | null {
  let cur: Element | null = el.parentElement;
  let sawFormItem = false;
  for (let depth = 0; depth < 16 && cur && cur.tagName !== 'BODY' && cur.tagName !== 'FORM'; depth++) {
    const cls = typeof cur.className === 'string' ? cur.className : '';
    if (FORM_ITEM_CLASS_RE.test(cls)) {
      sawFormItem = true;
      // 1. Dedicated label element inside the form-item that does not wrap `el` or any form control
      const candidates = cur.querySelectorAll(FORM_ITEM_LABEL_SELECTOR);
      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        if (cand === el || cand.contains(el) || cand.hasAttribute('for') || containsControl(cand, index)) continue;
        if (cand.querySelector('button')) continue;
        const text = cand.textContent?.trim();
        if (text && text.length > 0 && text.length <= 60) return text;
      }
      // 2. Direct non-control child preceding the branch containing `el`
      let branch: Element | null = el;
      while (branch && branch.parentElement !== cur) branch = branch.parentElement;
      let sib = branch?.previousElementSibling ?? null;
      while (sib) {
        if (!SKIP_HEADING_TAGS.has(sib.tagName) && !sib.hasAttribute('for') && !containsControl(sib, index) && !sib.querySelector('button')) {
          const text = sib.textContent?.trim();
          if (text && text.length > 0 && text.length <= 60) return text;
        }
        sib = sib.previousElementSibling;
      }
      // 3. Single-field edit forms (e.g. BOSS 「编辑个人优势」) label their sole control via the form heading
      const singleHeading = findSingleFieldFormHeading(cur);
      if (singleHeading) return singleHeading;
      // Keep climbing in case this is an unlabeled nested form-item inside a compound row
      // (e.g. Element UI 「在校时间」 / 「期望月薪」).
    }
    cur = cur.parentElement;
  }
  return sawFormItem ? '' : null;
}

function fieldLabel(el: Element, index?: DocumentIndex): string {
  if (el.matches('[role=radio],input[type=radio]')) {
    const group = el.closest('[role=radiogroup]');
    if (group) {
      const label = fieldLabel(group, index) || group.getAttribute('aria-label');
      if (label) return label;
    }
  }
  if (el.matches('input')) {
    const host = el.parentElement?.closest(SELECT_HOST + ',' + DATE_HOST);
    if (host && (host.hasAttribute('aria-labelledby') || host.hasAttribute('aria-label'))) {
      return fieldLabel(host, index) || host.getAttribute('aria-label') || '';
    }
  }
  const id = el.getAttribute('id');
  const choice = isChoiceInput(el);
  const isRadio = choice && (el.getAttribute('type') ?? '').toLowerCase() === 'radio';

  if (isRadio) {
    const group = findGroupHeadingIndexed(el, index);
    if (group) return group;
    const itemLabel = findFormItemLabelIndexed(el, index);
    if (itemLabel) return itemLabel;
  }

  const ids = el.getAttribute('aria-labelledby')?.trim();
  if (ids) {
    const parts = ids.split(/\s+/).map((key) => el.ownerDocument.getElementById(key));
    const text = parts.map((part) => part && part !== el ? textWithoutControls(part) : '').filter(Boolean).join(' ');
    if (text) return text;
  }

  if (id) {
    const label = index ? null : el.ownerDocument.querySelector('[for="' + cssEscape(id) + '"]');
    const mapped = label ? textWithoutControls(label) : index?.forMap.get(id);
    if (mapped) return mapped;
  }

  let p = el.parentElement;
  while (p) {
    if (p.tagName === 'LABEL') {
      const text = textWithoutControls(p);
      if (text) return text;
    }
    p = p.parentElement;
  }

  if (el.getAttribute('aria-label')?.trim()) return '';
  if (el.matches('[role=checkbox]') && textWithoutControls(el)) return textWithoutControls(el);
  if (choice) return findGroupHeadingIndexed(el, index);

  const sibling = el.previousElementSibling;
  if (sibling?.tagName === 'LABEL' && !sibling.hasAttribute('for') && !containsControl(sibling, index)) {
    const txt = textWithoutControls(sibling);
    if (txt) return txt;
  }

  if (!choice) {
    const itemLabel = findFormItemLabelIndexed(el, index);
    if (itemLabel !== null) return itemLabel;
    const group = findGroupHeadingIndexed(el, index);
    if (group) return group;
  }

  return '';
}

export const OTHER_PERSON = /紧急联系|备用联系|监护人|家长|推荐人|配偶|亲属|父亲|母亲|emergency|guardian|parent|referee|spouse|alternate contact/i;

export function findLabelTextIndexed(el: Element, index?: DocumentIndex): string {
  const label = fieldLabel(el, index);
  const legend = el.closest('fieldset')?.querySelector(':scope > legend')?.textContent?.trim();
  if (OTHER_PERSON.test(label)) return label;
  const group = [legend, el.getAttribute('name'), el.id].find(value => value && OTHER_PERSON.test(value));
  if (!group) return label;
  const field = label || el.getAttribute('aria-label') || el.getAttribute('placeholder');
  return field && !OTHER_PERSON.test(field) ? group + ' ' + field : field || group;
}

export function computeSignatureIndexed(el: Element, index?: DocumentIndex, rawLabel?: string): string {
  const labelText = rawLabel ?? findLabelTextIndexed(el, index);
  const placeholder = el.getAttribute('placeholder') ?? '';
  const aria = el.getAttribute('aria-label') ?? '';
  if (!labelText && !placeholder && !aria) {
    const identity = el.getAttribute('title') || el.getAttribute('name') || el.id || el.getAttribute('autocomplete');
    if (identity) return hashSignatureParts('metadata:' + identity, '', '');
  }
  return hashSignatureParts(labelText, placeholder, aria);
}

function nthOfTypeInParent(el: Element): number {
  let n = 1;
  let sib = el.previousElementSibling;
  while (sib) {
    if (sib.tagName === el.tagName) n += 1;
    sib = sib.previousElementSibling;
  }
  return n;
}

export function buildSelectorIndexed(el: Element, _index?: DocumentIndex): string {
  const id = el.getAttribute('id');
  if (id) return `#${cssEscape(id)}`;

  const doc = el.ownerDocument;
  const tag = el.tagName.toLowerCase();
  const name = el.getAttribute('name');
  if (name && (tag === 'input' || tag === 'select' || tag === 'textarea')) {
    const type = tag === 'input' ? el.getAttribute('type') : null;
    const isRadio = tag === 'input' && (type ?? '').toLowerCase() === 'radio';
    const val = isRadio ? el.getAttribute('value') : null;
    const sel = isRadio && val !== null
      ? `input[type="radio"][name="${cssEscape(name)}"][value="${cssEscape(val)}"]`
      : `${tag}[name="${cssEscape(name)}"]`;
    try {
      if (doc && doc.querySelectorAll(sel).length === 1) return sel;
    } catch { /* fall through to structural path */ }
  }

  const parts: string[] = [];
  let cur: Element | null = el;
  for (let depth = 0; depth < 20 && cur && cur.tagName !== 'HTML'; depth++) {
    if (cur.tagName === 'BODY') {
      parts.unshift('body');
      break;
    }
    const curId = cur.getAttribute('id');
    if (curId && cur !== el) {
      parts.unshift(`#${cssEscape(curId)}`);
      break;
    }
    const curTag = cur.tagName.toLowerCase();
    const n = nthOfTypeInParent(cur);
    if (cur === el && curTag === 'input') {
      const type = cur.getAttribute('type');
      const typeAttr = type ? `[type="${cssEscape(type)}"]` : '';
      parts.unshift(`${curTag}${typeAttr}:nth-of-type(${n})`);
    } else {
      parts.unshift(`${curTag}:nth-of-type(${n})`);
    }
    cur = cur.parentElement;
  }
  return parts.join(' > ');
}
