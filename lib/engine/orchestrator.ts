import type { PlatformAdapter, FillResult } from './adapters/types';
import type { Resume } from '@/lib/storage/types';
import { scanFields } from './scanner';
import type { FillOptions } from './heuristic/fillers';
import { applyFillPlan, isProtected, type PlannedField } from './fill-plan';
import { matchChoice, radioGroup } from './heuristic/choices';
import { hashSignatureParts } from './doc-index';
import { parseSalaryRange, salaryBoundCandidates } from './heuristic/value-match';
import { matchCustomField } from './heuristic/custom-match';
import { runMemoryPhase } from '@/lib/capture/memory-phase';
import { runFormPhase } from '@/lib/capture/form-phase';
import type { PageMemoryEntry } from '@/lib/capture/types';
import type { FormEntry, FieldDomainPrefs } from '@/lib/storage/candidate-store';
import { resolveCandidate } from '@/lib/capture/candidate';
import { isPresent, renderPresent } from '@/lib/present-date';

// ─── Resume Path Resolver ─────────────────────────────────────────────────────

/**
 * Resolve a dotted resume path to a string value.
 *
 * basic.phone / basic.email route through resolveCandidate — using
 * currentDomain and the active resume's profileDomainPrefs, a candidate is
 * picked (domain pref > pin > hitCount > updatedAt > createdAt). Other paths
 * resolve with the legacy dotted walk.
 *
 * When a profile candidate is picked, `onProfilePick` is invoked with the
 * (resumePath, candidateId) so the caller can bump hitCount after fill.
 *
 * - 'basic.name'              → resume.basic.name
 * - 'basic.phone'             → resolved candidate's value (or '' if empty)
 * - 'basic.email'             → resolved candidate's value (or '' if empty)
 * - 'education.school'        → resume.education[0].school (first entry)
 * - 'education[1].school'     → resume.education[1].school (explicit index)
 * - 'basic.socialLinks.github'→ resume.basic.socialLinks['github']
 * - Array-of-string values are joined with ', '
 */
export function getValueFromResume(
  resume: Resume,
  path: string,
  currentDomain: string = '',
  profileDomainPrefs: Record<string, Record<string, string>> = {},
  onProfilePick?: (resumePath: string, candidateId: string) => void,
): string {
  // Empty and legacy profiles use zero for an unset age.
  if (path === 'basic.age' && !resume.basic.age) return '';
  // Phase B: profile multi-value dispatch.
  if (path === 'basic.phone') {
    const picked = resolveCandidate(
      resume.basic.phone,
      resume.basic.phonePinnedId,
      currentDomain,
      profileDomainPrefs['basic.phone'] ?? {},
    );
    if (picked && onProfilePick) onProfilePick(path, picked.id);
    return picked?.value ?? '';
  }
  if (path === 'basic.email') {
    const picked = resolveCandidate(
      resume.basic.email,
      resume.basic.emailPinnedId,
      currentDomain,
      profileDomainPrefs['basic.email'] ?? {},
    );
    if (picked && onProfilePick) onProfilePick(path, picked.id);
    return picked?.value ?? '';
  }

  // Legacy dotted-path resolver.
  const indexMatch = path.match(/^(\w+)\[(\d+)\]\.(.+)$/);
  if (indexMatch) {
    const [, section, indexStr, field] = indexMatch;
    const arr = resume[section as keyof Resume];
    if (Array.isArray(arr)) {
      const entry = arr[parseInt(indexStr, 10)];
      if (entry) return String((entry as unknown as Record<string, unknown>)[field] ?? '');
    }
    return '';
  }
  const parts = path.split('.');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let cursor: any = resume;
  for (const part of parts) {
    if (cursor === null || cursor === undefined) return '';
    if (Array.isArray(cursor)) {
      if (cursor.length === 0) return '';
      cursor = cursor[0];
    }
    cursor = cursor[part];
  }
  if (cursor === null || cursor === undefined) return '';
  if (Array.isArray(cursor)) return cursor.join(', ');
  return String(cursor);
}

export async function prepareFill(
  doc: Document,
  resume: Resume,
  adapter: PlatformAdapter | null,
  memoryEntries: PageMemoryEntry[] = [],
  formEntries: Record<string, FormEntry> = {},
  domainPrefs: FieldDomainPrefs = {},
  currentDomain: string = '',
  profileDomainPrefs: Record<string, Record<string, string>> = {},
  skipSensitive = true,
): Promise<PlannedField[]> {
  const scanned = await scanFields(doc, adapter);
  const plan: PlannedField[] = [];
  const radios = new Set<Element>();
  const prosePathsSeen = new Set<string>();
  const isProse = (path: string) => path.endsWith('.description') || path === 'basic.summary';
  const salarySelectCount = scanned.filter(
    (s) => s.resumePath === 'jobPreference.salaryRange' && s.inputType === 'custom-select',
  ).length;
  let salarySelectIdx = 0;

  for (const s of scanned) {
    const el = s.element;
    if (radios.has(el) || el.matches('[data-formpilot-restored=draft],:disabled,input[type=password]')) continue;
    if (isProtected(s, skipSensitive)) {
      plan.push({ scan: { ...s, status: 'unrecognized', resumePath: '' }, value: '', protected: true });
      continue;
    }
    const field: PlannedField = { scan: s, value: '' };
    plan.push(field);
    if (s.inputType === 'radio' && el instanceof HTMLInputElement && el.type === 'radio') {
      const group = radioGroup(el);
      group.forEach(r => radios.add(r));
      field.choices = group.filter(r => !r.matches(':disabled,[aria-disabled=true]'));
    } else if (s.inputType === 'select') {
      field.choices = Array.from((el as HTMLSelectElement).options).filter(o =>
        o.value && !o.matches(':disabled,[aria-disabled=true]'));
    }
    let pickedProfile: { resumePath: string; candidateId: string } | null = null;
    const raw = s.resumePath && getValueFromResume(
      resume,
      s.resumePath,
      currentDomain,
      profileDomainPrefs,
      (path, candidateId) => { pickedProfile = { resumePath: path, candidateId }; },
    );
    // A still-current job stores the PRESENT sentinel, which is not a date and
    // must never reach a form as the literal string "present".
    let value = isPresent(raw) ? renderPresent(doc) : raw;
    if (value && isProse(s.resumePath)) {
      if (prosePathsSeen.has(s.resumePath)) value = '';
      else prosePathsSeen.add(s.resumePath);
    }
    let fillOpts: FillOptions = { resumePath: s.resumePath };
    if (value && s.resumePath === 'jobPreference.salaryRange' && s.inputType === 'custom-select' && salarySelectCount >= 2) {
      const parsed = parseSalaryRange(value);
      const idx = salarySelectIdx++;
      if (parsed) {
        if (idx === 0) {
          fillOpts = { resumePath: s.resumePath, candidates: salaryBoundCandidates(parsed.low, 'low') };
        } else if (idx === 1) {
          fillOpts = { resumePath: s.resumePath, candidates: salaryBoundCandidates(parsed.high, 'high') };
        } else if (idx === 2 && parsed.months) {
          fillOpts = {
            resumePath: s.resumePath,
            candidates: [`${parsed.months}月`, `${parsed.months}薪`, String(parsed.months)],
          };
        } else {
          // Extra salary-months dropdown with no months stored in profile: skip cleanly.
          value = '';
        }
      }
    }

    const custom = s.source !== 'adapter' && (!value || s.confidence < 0.8 || s.resumePath.startsWith('work.'))
      ? matchCustomField(el, resume.custom, skipSensitive, s.signals) : null;
    if (custom) {
      field.scan = { ...s, status: 'recognized', source: 'custom', resumePath: 'custom.' + custom.key, confidence: 1 };
      field.value = custom.value;
    } else {
      field.value = value;
      field.options = fillOpts;
      if (pickedProfile) field.profileHit = pickedProfile;
    }
  }

  // Resolve remembered answers without writing to the page or recording hits.
  const emptySignature = hashSignatureParts('', '', '');
  const unresolved = new Map(plan.filter(f => !f.value && !f.protected &&
    f.scan.signature !== emptySignature).map(f => [f.scan.element, f]));
  const targets = Array.from(unresolved.values(), f => ({ ...f.scan, status: 'unrecognized' as const }));
  const remember = async (el: Element, value: string) => {
    const field = unresolved.get(el);
    if (!field || !value) return false;
    field.value = value;
    return true;
  };
  if (memoryEntries.length) await runMemoryPhase(doc, targets, memoryEntries, remember);
  if (Object.keys(formEntries).length) {
    const { hits } = await runFormPhase(doc, targets, formEntries, domainPrefs, currentDomain, remember);
    const matched = targets.filter(target => target.source === 'form');
    hits.forEach((hit, i) => { unresolved.get(matched[i].element)!.formHit = hit; });
  }
  for (const target of targets) {
    if (target.source !== 'form' && target.source !== 'memory') continue;
    const field = unresolved.get(target.element)!;
    field.scan = { ...target, confidence: target.source === 'form' ? 0.75 : 1 };
    field.options = undefined;
  }
  for (const field of plan) {
    if (field.choices && field.value) {
      const choice = matchChoice(field.choices, field.value, field.scan.resumePath);
      field.options = { ...field.options, choice };
    }
  }
  return plan;
}

export async function orchestrateFill(...args: Parameters<typeof prepareFill>): Promise<FillResult> {
  return applyFillPlan(await prepareFill(...args), args[2]);
}
