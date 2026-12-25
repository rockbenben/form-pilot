import { matchField } from './heuristic/engine';
import { indexDocument } from './doc-index';

export interface ProbeOptions {
  target?: number;
  maxElements?: number;
}

const DEFAULT_TARGET = 5;
const DEFAULT_MAX_ELEMENTS = 300;
const SKIPPED_INPUT_TYPES = new Set(['hidden', 'submit', 'reset', 'button', 'image', 'file']);

export function probeResumeFields(doc: Document, opts?: ProbeOptions): number {
  const target = opts?.target ?? DEFAULT_TARGET;
  const maxElements = opts?.maxElements ?? DEFAULT_MAX_ELEMENTS;
  const index = indexDocument(doc);

  const paths = new Set<string>();
  let examined = 0;

  for (const el of index.controls) {
    if (examined >= maxElements) break;
    if (el.tagName === 'INPUT') {
      const type = (el.getAttribute('type') ?? 'text').toLowerCase();
      if (SKIPPED_INPUT_TYPES.has(type)) continue;
    }
    examined += 1;

    let m: ReturnType<typeof matchField> = null;
    try {
      m = matchField(el, index);
    } catch {
      continue;
    }
    if (!m || m.confidence < 0.5 || !m.resumePath) continue;

    paths.add(m.resumePath);
    if (paths.size >= target) return paths.size;
  }

  return paths.size;
}
