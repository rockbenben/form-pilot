import type { PageMemoryEntry } from './types';
import type { ScannedItem } from '@/lib/engine/scanner';
import { computeSignatureFor } from './signature';
import { detectElementKind } from './element-value';
import { fillElement } from '@/lib/engine/heuristic/fillers';

export async function runMemoryPhase(
  _doc: Document,
  items: ScannedItem[],
  entries: PageMemoryEntry[],
  write: typeof fillElement = fillElement,
): Promise<number> {
  if (entries.length === 0) return 0;

  const unrecognizedBySignature = new Map<string, ScannedItem[]>();
  for (const it of items) {
    if (it.status !== 'unrecognized') continue;
    if ((it.element as HTMLElement).getAttribute?.('data-formpilot-restored') === 'draft') continue;
    const sig = it.signature ?? (it.signature = computeSignatureFor(it.element));
    const arr = unrecognizedBySignature.get(sig);
    if (arr) arr.push(it);
    else unrecognizedBySignature.set(sig, [it]);
  }

  let filled = 0;
  for (const entry of entries) {
    const target = unrecognizedBySignature.get(entry.signature)?.[entry.index];
    if (!target) continue;
    const inputType = detectElementKind(target.element) ?? entry.kind;
    if (inputType !== entry.kind) continue;
    try {
      if (await write(target.element, entry.value, inputType)) {
        target.status = 'recognized';
        target.source = 'memory';
        target.resumePath = '(memory)';
        filled++;
      }
    } catch { /* ignore */ }
  }
  return filled;
}
