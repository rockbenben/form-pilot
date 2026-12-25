import type { InputType } from '@/lib/engine/adapters/types';
import { cssEscape } from '@/lib/capture/css-escape';
import { setNativeValue, setNativeChecked } from '@/lib/capture/native-set';
import { isVisuallyHidden, findVisualProxy } from '@/lib/capture/widget-proxy';
import { textWithoutControls } from '@/lib/engine/doc-index';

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

export function matchSelectOption(el: HTMLSelectElement, value: string): HTMLOptionElement | undefined {
  const options = Array.from(el.options);
  const lower = value.toLowerCase();
  return (
    options.find((opt) => opt.text.trim() === value || opt.value === value)
    ?? options.find(
      (opt) => opt.text.toLowerCase().includes(lower) || opt.value.toLowerCase().includes(lower),
    )
    ?? options.find((opt) => {
      const optText = opt.text.toLowerCase().trim();
      const optValue = opt.value.toLowerCase();
      return (optText.length > 0 && lower.includes(optText)) || (optValue.length > 0 && lower.includes(optValue));
    })
  );
}

function fillText(el: HTMLInputElement | HTMLTextAreaElement, value: string): boolean {
  if (el.readOnly || el.disabled) return false;
  setNativeValue(el, value);
  dispatchInputEvents(el);
  return el.value === value;
}

function fillSelect(el: HTMLSelectElement, value: string): boolean {
  const matched = matchSelectOption(el, value);
  if (!matched) return false;
  setNativeValue(el, matched.value);
  dispatchInputEvents(el);
  return true;
}

function fillRadio(el: HTMLInputElement, value: string): boolean {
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

  const lowerValue = value.toLowerCase();
  let target = allRadios.find((r) => r.value.toLowerCase() === lowerValue);

  if (!target) {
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
  '[class*="option"]',
  '[class*="dropdown"] li',
];

function tryPickVisibleOption(doc: Document, lowerValue: string): boolean {
  const visCache = new Map<Element, boolean>();
  const isNodeVisible = (node: Element): boolean => {
    const cached = visCache.get(node);
    if (cached !== undefined) return cached;
    let ok = true;
    const st = (node as HTMLElement).style;
    if (st && (st.display === 'none' || st.visibility === 'hidden')) ok = false;
    else if (node.getAttribute?.('aria-hidden') === 'true') ok = false;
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

  for (const selector of OVERLAY_SELECTORS) {
    const raw = doc.querySelectorAll(selector);
    if (raw.length === 0) continue;
    let exact: Element | null = null;
    let partial: Element | null = null;
    for (let i = 0; i < raw.length; i++) {
      const opt = raw[i];
      if (!isNodeVisible(opt)) continue;
      const text = opt.textContent?.trim().toLowerCase() ?? '';
      if (text === lowerValue) { exact = opt; break; }
      if (!partial && text.includes(lowerValue)) partial = opt;
    }
    const match = exact ?? partial;
    if (match) {
      match.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return true;
    }
  }
  return false;
}

async function fillCustomSelect(el: Element, value: string): Promise<boolean> {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  const doc = el.ownerDocument;
  if (!doc) return false;
  const lowerValue = value.toLowerCase();

  // Fast path: synchronous dropdown already mounted
  if (tryPickVisibleOption(doc, lowerValue)) return true;

  // Async dropdown: react immediately via MutationObserver (60ms ceiling)
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      obs.disconnect();
      clearTimeout(timer);
      resolve(ok);
    };
    const obs = new MutationObserver(() => {
      if (tryPickVisibleOption(doc, lowerValue)) finish(true);
    });
    if (doc.body) obs.observe(doc.body, { childList: true, subtree: true, attributes: true });
    const timer = setTimeout(() => finish(tryPickVisibleOption(doc, lowerValue)), 60);
  });
}

export async function fillElement(
  el: Element,
  value: string,
  inputType: InputType,
): Promise<boolean> {
  if (!value) return false;
  switch (inputType) {
    case 'text':
    case 'textarea':
    case 'date':
      return fillText(el as HTMLInputElement | HTMLTextAreaElement, value);
    case 'select':
      return fillSelect(el as HTMLSelectElement, value);
    case 'radio':
      return fillRadio(el as HTMLInputElement, value);
    case 'checkbox':
      return fillCheckbox(el as HTMLInputElement, value);
    case 'custom-select':
      return fillCustomSelect(el, value);
    case 'contenteditable':
      return fillContenteditable(el as HTMLElement, value);
    default:
      return false;
  }
}
