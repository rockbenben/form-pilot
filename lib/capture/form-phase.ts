import type { FormEntriesMap, FieldDomainPrefs } from '@/lib/storage/candidate-store';
import type { ScannedItem } from '@/lib/engine/scanner';
import type { InputType } from '@/lib/engine/adapters/types';
import { resolveCandidate } from '@/lib/storage/candidate-store';
import { computeSignatureFor } from './signature';
import { detectElementKind } from './element-value';
import { normalizeCustomKey } from '@/lib/engine/heuristic/custom-match';
import { fillElement } from '@/lib/engine/heuristic/fillers';

interface FormPhaseFill {
  signature: string;
  candidateId: string;
}

export interface FormPhaseResult {
  filled: number;
  hits: FormPhaseFill[];
}

export async function runFormPhase(
  _doc: Document,
  items: ScannedItem[],
  entries: FormEntriesMap,
  domainPrefs: FieldDomainPrefs,
  currentDomain: string,
  write: typeof fillElement = fillElement,
): Promise<FormPhaseResult> {
  const hits: FormPhaseFill[] = [];
  if (Object.keys(entries).length === 0) return { filled: 0, hits };

  const byLabel = new Map<string, string | null>();
  for (const [signature, entry] of Object.entries(entries)) {
    // Manual answers are bound to their approved field by an explicit rule.
    if (signature.startsWith('manual:')) continue;
    const key = normalizeCustomKey(entry.label || '');
    if (key.length < 2 || /^(?:备注|其他|说明|other|notes?|comments?)$/i.test(key)) continue;
    byLabel.set(key, byLabel.has(key) ? null : signature);
  }
  const radioGroupsDone = new Set<string>();
  let filled = 0;

  for (const it of items) {
    if (it.status !== 'unrecognized') continue;
    if ((it.element as HTMLElement).getAttribute?.('data-formpilot-restored') === 'draft') continue;

    const kind = detectElementKind(it.element);
    if (kind === 'radio') {
      const name = (it.element as HTMLInputElement).getAttribute('name') ?? '';
      if (name && radioGroupsDone.has(name)) continue;
    }

    const exact = it.signature ?? (it.signature = computeSignatureFor(it.element));
    const label = it.signals?.labelText || it.signals?.ariaLabel;
    const sig = entries[exact] ? exact : label && byLabel.get(normalizeCustomKey(label));
    if (!sig) continue;
    const entry = entries[sig];
    if ((kind === 'checkbox') !== (entry.kind === 'checkbox')) continue;

    const candidate = resolveCandidate(entry.candidates, entry.pinnedId, currentDomain, domainPrefs[sig] ?? {});
    if (!candidate) continue;

    const fillValue = candidate.displayValue && candidate.displayValue.length > 0
      ? candidate.displayValue
      : candidate.value;
    if (!fillValue) continue;

    const inputType: InputType = kind ?? entry.kind;
    try {
      if (await write(it.element, fillValue, inputType)) {
        it.status = 'recognized';
        it.source = 'form';
        it.resumePath = '(form)';
        filled++;
        hits.push({ signature: sig, candidateId: candidate.id });
        if (kind === 'radio') {
          const name = (it.element as HTMLInputElement).getAttribute('name') ?? '';
          if (name) radioGroupsDone.add(name);
        }
      }
    } catch { /* ignore */ }
  }
  return { filled, hits };
}
