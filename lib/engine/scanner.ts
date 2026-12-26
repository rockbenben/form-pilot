import type { PlatformAdapter, FillSource, InputType } from './adapters/types';
import { matchFieldFromSignals, rehomeAmbiguousDates } from './heuristic/engine';
import { extractSignals, type ElementSignals } from './heuristic/signals';
import { computeSignatureIndexed, findLabelTextIndexed, indexDocument, type DocumentIndex } from './doc-index';

type ScannedStatus = 'recognized' | 'unrecognized';

export interface ScannedItem {
  element: Element;
  resumePath: string;
  label: string;
  inputType: InputType;
  confidence: number;
  source: FillSource;
  status: ScannedStatus;
  /** Precomputed during single-pass scan so downstream phases never re-walk the DOM. */
  signature?: string;
  signals?: ElementSignals;
}

const SKIPPED_INPUT_TYPES = new Set(['hidden', 'submit', 'reset', 'button', 'image', 'file', 'password']);

export async function scanFields(
  doc: Document,
  adapter: PlatformAdapter | null,
  existingIndex?: DocumentIndex,
): Promise<ScannedItem[]> {
  const index = existingIndex ?? indexDocument(doc);
  const items: ScannedItem[] = [];
  const handled = new Set<Element>();

  if (adapter) {
    let mappings: ReturnType<typeof adapter.scan> = [];
    try {
      mappings = adapter.scan(doc);
    } catch {
      mappings = [];
    }
    for (const m of mappings) {
      handled.add(m.element);
      items.push({
        element: m.element,
        resumePath: m.resumePath,
        label: m.label,
        inputType: m.inputType,
        confidence: m.confidence,
        source: 'adapter',
        status: m.resumePath ? 'recognized' : 'unrecognized',
      });
    }
  }

  const signalsByEl = new Map<Element, ElementSignals>();

  for (const el of index.controls) {
    if (handled.has(el)) continue;
    if (el.tagName === 'INPUT') {
      const type = (el.getAttribute('type') ?? 'text').toLowerCase();
      if (SKIPPED_INPUT_TYPES.has(type)) continue;
    }

    const rawLabel = findLabelTextIndexed(el, index);
    const signals = extractSignals(el, index, rawLabel);
    const signature = computeSignatureIndexed(el, index, rawLabel);
    let m: ReturnType<typeof matchFieldFromSignals> = null;
    try {
      m = matchFieldFromSignals(el, signals);
    } catch {
      m = null;
    }

    if (!m || m.confidence < 0.5) {
      const label = signals.labelText || signals.ariaLabel || signals.placeholder ||
        signals.title || signals.nameAttr || signals.idAttr || el.getAttribute('autocomplete') || '';
      items.push({
        element: el,
        resumePath: '',
        label,
        inputType: m?.inputType ?? signals.inputType,
        confidence: m?.confidence ?? 0,
        source: 'heuristic',
        status: 'unrecognized',
        signature,
        signals,
      });
      continue;
    }

    signalsByEl.set(el, signals);
    items.push({
      element: el,
      resumePath: m.resumePath,
      label: m.label,
      inputType: m.inputType,
      confidence: m.confidence,
      source: 'heuristic',
      status: 'recognized',
      signature,
      signals,
    });
  }

  const rehomed = rehomeAmbiguousDates(
    items
      .filter((it) => it.status === 'recognized' && it.source === 'heuristic')
      .map((it) => ({
        element: it.element,
        resumePath: it.resumePath,
        label: it.label,
        inputType: it.inputType,
        confidence: it.confidence,
        source: 'heuristic' as const,
      })),
    signalsByEl,
  );
  const byElement = new Map(rehomed.map((m) => [m.element, m.resumePath]));
  for (const it of items) {
    const p = byElement.get(it.element);
    if (p && p !== it.resumePath) it.resumePath = p;
  }

  return items;
}
