import { cssEscape } from '@/lib/capture/css-escape';

const SKIP_HEADING_TAGS = new Set(['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'FORM', 'SCRIPT', 'STYLE']);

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

  // When scanning a sub-root element, also map `[for]` labels from the owning document
  // only if needed; for full Documents `start` already covers the whole body.
  const stack: Element[] = [start];
  while (stack.length > 0) {
    const el = stack.pop()!;
    const children = el.children;
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);

    const forAttr = el.getAttribute('for');
    if (forAttr && !forMap.has(forAttr)) {
      const txt = el.textContent?.trim();
      if (txt) forMap.set(forAttr, txt);
    }

    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      let p = el.parentElement;
      while (p && !hasControl.has(p)) {
        hasControl.add(p);
        p = p.parentElement;
      }
      const typeAttr = el.getAttribute('type');
      const key = typeAttr ? `${tag}|${typeAttr}` : tag;
      const n = (tagTypeCounts.get(key) ?? 0) + 1;
      tagTypeCounts.set(key, n);
      tagTypeOrdinal.set(el, n);
      controls.push(el as HTMLElement);
    } else {
      const ce = el.getAttribute('contenteditable');
      if (ce === 'true' || ce === '' || ce === 'plaintext-only' || (el as HTMLElement).isContentEditable) {
        controls.push(el as HTMLElement);
      }
    }
  }

  return { controls, forMap, hasControl, tagTypeOrdinal };
}

function isChoiceInput(el: Element): boolean {
  if (el.tagName !== 'INPUT') return false;
  const type = (el.getAttribute('type') ?? '').toLowerCase();
  return type === 'radio' || type === 'checkbox';
}

function findGroupHeadingIndexed(el: Element, hasControl: WeakSet<Element>): string {
  let cur: Element | null = el;
  for (let depth = 0; depth < 5 && cur; depth++) {
    const parent: Element | null = cur.parentElement;
    if (parent?.tagName === 'FIELDSET') {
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
      if (SKIP_HEADING_TAGS.has(sib.tagName) || hasControl.has(sib)) {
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

export function findLabelTextIndexed(el: Element, index: DocumentIndex): string {
  const id = el.getAttribute('id');
  const choice = isChoiceInput(el);

  if (choice) {
    const group = findGroupHeadingIndexed(el, index.hasControl);
    if (group) return group;
  }

  if (id) {
    const mapped = index.forMap.get(id);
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

  let sibling = el.previousSibling;
  while (sibling) {
    if (sibling.nodeType === 1 && (sibling as Element).tagName === 'LABEL') {
      const txt = sibling.textContent?.trim();
      if (txt) return txt;
    }
    sibling = sibling.previousSibling;
  }

  if (!choice) {
    const group = findGroupHeadingIndexed(el, index.hasControl);
    if (group) return group;
  }

  return '';
}

export function computeSignatureIndexed(el: Element, index: DocumentIndex, rawLabel?: string): string {
  const labelText = rawLabel ?? findLabelTextIndexed(el, index);
  const placeholder = el.getAttribute('placeholder') ?? '';
  const aria = el.getAttribute('aria-label') ?? '';
  return hashSignatureParts(labelText, placeholder, aria);
}

export function buildSelectorIndexed(el: Element, index: DocumentIndex): string {
  const id = el.getAttribute('id');
  if (id) return `#${cssEscape(id)}`;
  const tag = el.tagName.toLowerCase();
  const type = el.getAttribute('type');
  const base = type ? `${tag}[type="${type}"]` : tag;
  const n = index.tagTypeOrdinal.get(el) ?? 1;
  return `${base}:nth-of-type(${n})`;
}
