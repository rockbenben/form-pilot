import { fillMode, type FillPolicy } from '@/lib/storage/fill-policy';
import { fieldValue } from '@/lib/engine/field-value';
import type { FieldTarget, MatchingRule } from '@/lib/storage/mapping-store';
import { addMappingLabels, sameTarget, updateMappings } from '@/lib/storage/mapping-store';
import type { FillResult } from './adapters/types';
import { hashSignatureParts } from './doc-index';
import { checkboxValue, isProtected, type FillEdit, type PlannedField } from './fill-plan';
import { canonicalLabel, normalizeCustomKey } from './heuristic/custom-match';
import { matchChoice } from './heuristic/choices';
import { mappingOverlap, mappingVariants } from './mapping-diagnostics';
import type { MappingSource } from './mapping-sources';

function identity({ scan }: PlannedField) {
  const { element, signals, inputType } = scan;
  const visible = signals?.labelText || signals?.ariaLabel || signals?.placeholder || signals?.title;
  const name = element.getAttribute('name') || element.id;
  const label = canonicalLabel(visible || name || (scan.source === 'adapter' ? scan.label : ''));
  if (!label || isProtected(scan, true)) return;
  const legend = element.closest('fieldset')?.querySelector(':scope > legend')?.textContent;
  const role = element.getAttribute('autocomplete')?.match(/\b(shipping|billing)\b/i)?.[0];
  const context = normalizeCustomKey(legend || '') + '|' + (role || '');
  return (visible ? 'label:' : 'meta:') + hashSignatureParts(label, inputType === 'custom-select' ? 'select' : inputType, context);
}

// Repeated labels need an explicit purpose, never a DOM position. Only use
// recognizable roles: a generated ID or a person's name is not a caption.
const purpose = /^(?:work|business|office|company|personal|private|home|primary|secondary|backup|alternate|alternative|billing|shipping|delivery|invoice|mobile|fax|emergency|工作|公司|个人|备用|紧急|收货|开票)$/u;
const fieldToken = /^(?:contact|email|mail|phone|tel|name|address|city|country|street|zip|code|number|input|邮箱|电话|手机|地址|姓名)$/u;

function siblingPurpose(element: Element, attr: string) {
  const raw = element.getAttribute(attr)?.trim();
  if (!raw || raw.length > 48) return;
  const marker = attr === 'autocomplete'
    ? raw.toLowerCase().split(/\s+/).find(token => token.startsWith('section-') || purpose.test(token))?.replace(/^section-/, '')
    : raw;
  if (!marker || !/^[\p{L}_-]+$/u.test(marker)) return;
  const words = normalizeCustomKey(marker).split(' ');
  const roles = words.filter(word => purpose.test(word));
  if (roles.length === 1 && words.every(word => purpose.test(word) || fieldToken.test(word))) {
    return { role: roles[0], marker };
  }
}

type PageTarget = FieldTarget & { label?: string };

function formTargets(plan: PlannedField[], site: string) {
  const groups = new Map<Node, Map<string, number[]>>();
  const targets = new Map<number, PageTarget>();
  plan.forEach((field, id) => {
    const key = identity(field);
    if (!key) return;
    const el = field.scan.element;
    const form = (el as HTMLInputElement).form || el.closest('form') || el.ownerDocument;
    const fields = groups.get(form) ?? new Map<string, number[]>();
    const ids = fields.get(key) ?? [];
    ids.push(id);
    fields.set(key, ids);
    groups.set(form, fields);
  });
  for (const fields of groups.values()) {
    const keys = [...fields.keys()].sort();
    for (const [field, ids] of fields) {
      const peers = keys.filter(k => k !== field).slice(0, 64);
      if (ids.length === 1) {
        targets.set(ids[0], { site, field, peers });
        continue;
      }
      // Preserve the original peer keys for all other saved matches.
      for (const attr of ['autocomplete', 'name', 'id']) {
        const hints = ids.map(id => siblingPurpose(plan[id].scan.element, attr));
        if (hints.some(h => !h) || new Set(hints.map(h => h?.role)).size !== ids.length) continue;
        ids.forEach((id, i) => {
          const { marker, role } = hints[i]!;
          const caption = fieldCaption(plan[id]);
          const label = caption ? caption + ' · ' + marker : marker;
          const prefix = field.startsWith('label:') ? 'label:' : 'meta:';
          targets.set(id, { site, peers, field: prefix + hashSignatureParts(field, 'role', role),
            label: label.length <= 120 ? label : marker });
        });
        break;
      }
    }
  }
  const distinct = new Map<string, number>();
  for (const [id, target] of targets) {
    const key = target.field + '|' + target.peers.join(',');
    const other = distinct.get(key);
    if (other === undefined) distinct.set(key, id);
    else {
      targets.delete(other);
      targets.delete(id);
    }
  }
  return targets;
}

function bestRule(target: FieldTarget, rules: MatchingRule[]) {
  let best: MatchingRule | undefined;
  let score = 0;
  for (const rule of rules) {
    const overlap = mappingOverlap(target, rule);
    if (!overlap) continue;
    const weight = (rule.site === target.site ? 2 : 0) + overlap;
    if (weight > score) {
      score = weight;
      best = rule;
    } else if (weight === score && best?.sourceId !== rule.sourceId) {
      best = undefined;
    }
  }
  return best;
}

function automaticSource(field: PlannedField) {
  if (field.formHit) return 'form.' + field.formHit.signature;
  const path = field.scan.resumePath;
  if (path.startsWith('custom.')) return 'custom.' + normalizeCustomKey(path.slice(7));
  return path.replace(/^(education|work|projects)\./, '$1[0].');
}

function optionValues(field: PlannedField, sources: MappingSource[]) {
  const choices = field.choices;
  if (!choices && field.scan.inputType !== 'checkbox') return;
  const values: Record<string, string> = {};
  for (const source of sources) {
    if (choices) {
      const option = matchChoice(choices, source.value, source.path);
      if (option) values[source.id] = String(choices.indexOf(option));
    } else {
      const value = checkboxValue(source.value);
      if (value) values[source.id] = value;
    }
  }
  return values;
}

export function bindMapping(field: PlannedField, source?: MappingSource): PlannedField {
  const { scan, choices } = field;
  const path = source?.path ?? (source?.formHit ? '(form)' : '');
  const choice = source && choices && matchChoice(choices, source.value, path);
  let value = source?.value ?? '';
  if (choices && !choice) value = '';
  if (scan.inputType === 'checkbox') value = checkboxValue(value);
  return {
    ...field, value, options: { resumePath: path, choice },
    scan: {
      ...scan, resumePath: path, confidence: 1,
      source: source?.formHit ? 'form' : path.startsWith('custom.') ? 'custom' : 'heuristic',
    },
    formHit: source?.formHit, profileHit: source?.profileHit,
  };
}

export function mapFields(
  plan: PlannedField[], sources: MappingSource[], rules: MatchingRule[],
  site: string, profileId: string | null, preview = true, policies: FillPolicy[] = [],
) {
  const targets = preview || rules.length || policies.length ? formTargets(plan, site) : new Map<number, PageTarget>();
  const catalog = new Map(sources.map(s => [s.id, s]));
  const occupied = new WeakSet<Element>();
  const matched = new Map<number, MatchingRule>();
  const variants = rules.flatMap(mappingVariants);
  const fields = plan.map((field, id) => {
    if (field.protected) return field;
    const target = targets.get(id);
    const mode = fillMode(policies, site, target?.field);
    if (mode === 'never') return { ...field, protected: true, value: '' };
    if (mode === 'ask') field = { ...field, ask: true };
    if (target && fieldValue(field.scan.element)) occupied.add(field.scan.element);
    const rule = target && bestRule(target, variants);
    if (!rule && !preview) return field;
    if (rule) matched.set(id, rule);
    const key = rule?.sourceId ?? automaticSource(field);
    const source = catalog.get(key) ?? (rule && sources.find(s => s.profileHit &&
      s.profileHit.resumePath + ':' + s.profileHit.candidateId === key));
    const result = rule ? bindMapping(field, source) : { ...field };
    if (preview) {
      if (target?.label) result.scan = { ...result.scan, label: target.label };
      result.match = {
        binding: source?.id ?? rule?.sourceId,
        remembered: !!rule,
        shared: rule?.scope === 'similar',
        canRemember: !!target,
        matchValues: optionValues(field, sources),
      };
    }
    return result;
  });
  return { plan: fields, sources, catalog, targets, matched, occupied, profileId, variants };
}

export type MappedPage = ReturnType<typeof mapFields>;

export interface Correction {
  element: Element;
  rule: MatchingRule;
  previous?: MatchingRule;
}

// Only use captions from the page. Placeholders, field values and suggestions
// can contain a person's actual answers and should never become display names.
export function fieldCaption({ scan }: PlannedField) {
  const signals = scan.signals;
  const text = signals?.labelText || signals?.ariaLabel || signals?.title ||
    signals?.nameAttr || signals?.idAttr;
  const caption = text?.replace(/\s+/g, ' ').trim();
  if (!caption || caption.length > 120 || /@|\d{6}|\p{Cc}/u.test(caption)) return;
  return caption;
}

// Upgrade old, signature-only rules after an actual fill on their original form.
// Never rename a target from a cross-site suggestion or a cancelled preview.
export async function labelLegacyMatches(page: MappedPage, result: FillResult, changes: Correction[]) {
  const missing = [...page.matched].filter(([, rule]) => !rule.label);
  if (!missing.length) return;
  const filled = new Set(result.items.filter(item => item.status === 'filled').map(item => item.element));
  const captions: (FieldTarget & { label: string })[] = [];
  for (const [id, rule] of missing) {
    const field = page.plan[id];
    const target = page.targets.get(id);
    if (!target || !sameTarget(rule, target) || !filled.has(field.scan.element) ||
        changes.some(change => change.element === field.scan.element)) continue;
    const label = target.label ?? fieldCaption(field);
    if (label) captions.push({ ...target, label });
  }
  if (captions.length) await addMappingLabels(page.profileId, captions);
}

export function applyCorrections(before: MappedPage, fresh: MappedPage, edits: FillEdit[]) {
  if (before.profileId !== fresh.profileId) throw new Error('Profile changed');
  const changes: Correction[] = [];
  for (const { id, mapping } of edits) {
    if (!mapping) continue;
    const { sourceId, scope } = mapping;
    const source = fresh.catalog.get(sourceId);
    const field = fresh.plan[id];
    if (!source || before.catalog.get(sourceId)?.value !== source.value ||
      !field || field.protected || (field.match?.matchValues && !field.match.matchValues[sourceId])) {
      throw new Error('Unavailable source');
    }
    fresh.plan[id] = bindMapping(field, source);
    if (scope === 'once') continue;
    const target = fresh.targets.get(id);
    const prior = before.targets.get(id);
    if (!target || !prior || !sameTarget(target, prior) || (scope !== 'site' && scope !== 'similar')) {
      throw new Error('Invalid mapping target');
    }
    const previous = fresh.matched.get(id);
    changes.push({
      element: field.scan.element, rule: { ...target, sourceId, scope, label: target.label ?? fieldCaption(field) },
      previous: previous?.site === target.site || scope === 'similar' ? previous : undefined,
    });
  }
  return changes;
}

export async function rememberCorrections(profileId: string | null, changes: Correction[], result: FillResult) {
  const written = new Set(result.items.filter(item => item.status === 'filled').map(item => item.element));
  const saved = changes.filter(change => written.has(change.element));
  if (!saved.length) return 0;
  await updateMappings(profileId, saved.map(c => c.rule), saved.flatMap(c => c.previous ? [c.previous] : []));
  return saved.length;
}
