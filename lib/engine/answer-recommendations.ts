import type { CapturedFieldKind, PageMemoryEntry } from '@/lib/capture/types';
import { isSensitiveLabel, MAX_FIELD_SIZE } from '@/lib/capture/sensitive';
import { normalizeUrlForMemory } from '@/lib/capture/url-key';
import type { FormEntriesMap, FormEntry } from '@/lib/storage/candidate-store';
import type { MatchingRule } from '@/lib/storage/mapping-store';
import { hashSignatureParts } from './doc-index';
import { canonicalLabel } from './heuristic/custom-match';

export interface Recommendation {
  signature: string;
  label: string;
  kind: CapturedFieldKind;
  candidates: { id: string; value: string; site: string }[];
  options: { field: string; label: string }[];
  recommended: string;
  uncertain: boolean;
  peers: string[];
}

const kinds = new Set<CapturedFieldKind>(['text', 'textarea', 'date', 'select']);
const sensitive = (label: string) => isSensitiveLabel(label) ||
  /cc-|bank.?account|routing.?number|passcode|银行卡|银行账号|动态口令/i.test(label);

// The original DOM is not available. Only reconstruct ordinary visible
// labels, never generated IDs, fieldset context or ambiguous repeated roles.
export function recommendedField(label: string, kind: CapturedFieldKind): string {
  if (!kinds.has(kind) || sensitive(label) || label.length > 120 || /@|\d{6}|\p{Cc}/u.test(label)) return '';
  const key = canonicalLabel(label);
  if (!/\p{L}/u.test(key) || sensitive(key)) return '';
  return 'label:' + hashSignatureParts(key, kind, '|');
}

const weak = /^(?:备注|说明|内容|其他|未命名字段|答案|值|其他信息|字段|other|notes?|comments?|details?|field|value|answer|input|text|unknown)(?:\s*\d+)?$/i;

function origin(url: string) {
  try {
    const parsed = new URL(url);
    if (['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password) return parsed.origin;
  } catch { /* A manually added answer may have no URL. */ }
  return '';
}

// Page memory is a merge of partial snapshots. A label alone, or two
// answers from the same hostname, is not evidence of a shared form.
function pagePeers(entry: FormEntry, entries: FormEntriesMap, memories: Record<string, PageMemoryEntry[]>) {
  if (entry.candidates.length !== 1) return [];
  const url = normalizeUrlForMemory(entry.candidates[0].lastUrl);
  const snapshot = memories[url];
  if (!snapshot || !origin(url)) return [];
  const keys = new Set<string>();
  let found = false;
  for (const item of snapshot) {
    const saved = entries[item.signature];
    if (!saved || saved.kind !== item.kind || item.index !== 0 || saved.candidates.length !== 1) return [];
    const candidate = saved.candidates[0];
    if (candidate.value !== item.value || normalizeUrlForMemory(candidate.lastUrl) !== url) return [];
    const key = recommendedField(saved.label, saved.kind);
    if (!key || keys.has(key) || weak.test(canonicalLabel(saved.label))) return [];
    keys.add(key);
    if (saved === entry) found = true;
  }
  keys.delete(recommendedField(entry.label, entry.kind));
  return found ? [...keys].sort().slice(0, 64) : [];
}

// Related terms are alternatives for review, not interchangeable labels.
const families = [
  ['姓名', '真实姓名', '名字', 'Name', 'Full name', 'Real name'],
  ['手机号码', '手机号', '手机', '电话', '联系电话', '联系方式', 'Mobile', 'Phone', 'Tel', 'Telephone', 'Mobile phone', 'Phone number'],
  ['邮箱', '电子邮件', '电子邮箱', '邮件地址', 'Email', 'E-mail', 'Email address'],
  ['公司', '公司名称', '单位', '单位名称', 'Company', 'Company name', 'Organization'],
];

export function recommendAnswers(
  entries: FormEntriesMap, rules: MatchingRule[], memories: Record<string, PageMemoryEntry[]>,
): Recommendation[] {
  const covered = new Set<string>();
  const labels = new Map<CapturedFieldKind, Map<string, string>>();
  const counts = new Map<string, number>();
  for (const kind of kinds) labels.set(kind, new Map());
  for (const rule of rules) {
    for (const target of [rule, ...(rule.alternates ?? [])]) {
      if (!target.label) continue;
      for (const [kind, set] of labels) {
        if (recommendedField(target.label, kind) === target.field) set.set(target.field, target.label);
      }
    }
    if (!rule.sourceId.startsWith('form.manual:')) continue;
    const signature = rule.sourceId.slice(5);
    covered.add(signature);
    const original = entries[signature]?.linkedSignature;
    if (original) covered.add(original);
  }
  const rows: Recommendation[] = [];
  for (const entry of Object.values(entries)) {
    const { signature, kind } = entry;
    if (covered.has(signature) || signature.startsWith('manual:linked:') || !kinds.has(kind) || sensitive(entry.label)) continue;
    const candidates = entry.candidates.flatMap(candidate => {
      const value = candidate.displayValue?.trim() || candidate.value;
      if (!candidate.id || !value.trim() || value.length > MAX_FIELD_SIZE || value.includes('\u001f')) return [];
      return [{ id: candidate.id, value, site: origin(candidate.lastUrl) }];
    });
    if (!candidates.length) continue;
    const raw = entry.label.trim();
    const recommended = candidates.some(c => c.value.trim() === raw) ? '' : recommendedField(raw, kind);
    const label = recommended ? raw : '';
    if (label) {
      const options = labels.get(kind)!;
      if (!options.has(recommended)) options.set(recommended, label);
      counts.set(recommended, (counts.get(recommended) ?? 0) + 1);
    }
    const uncertain = !recommended || weak.test(canonicalLabel(label)) || canonicalLabel(label).length < 2 ||
      candidates.length !== 1 || !candidates[0].site;
    rows.push({ signature, label, kind, candidates, options: [], recommended, uncertain, peers: [] });
  }
  for (const row of rows) {
    const family = families.find(names => names.some(name => canonicalLabel(name) === canonicalLabel(row.label)));
    const options = new Map<string, string>();
    if (row.recommended) options.set(row.recommended, row.label);
    for (const label of family ?? []) {
      const key = recommendedField(label, row.kind);
      if (key && !options.has(key) && !row.candidates.some(c => c.value.trim() === label)) options.set(key, label);
    }
    for (const [key, label] of labels.get(row.kind)!) {
      if (options.has(key) || row.candidates.some(c => c.value.trim() === label)) continue;
      options.set(key, label);
    }
    row.options = Array.from(options, ([field, label]) => ({ field, label }));
    if ((counts.get(row.recommended) ?? 0) > 1) row.uncertain = true;
    if (!row.uncertain) row.peers = pagePeers(entries[row.signature], entries, memories);
  }
  return rows;
}

// Only propagate corrections between fields whose saved form context agrees
// in both directions. Never manufacture context from the batch selection.
export function correctedPeers(rows: Recommendation[], links: { signature: string; site: string; field: string }[]) {
  const originals = new Map(rows.map(row => [row.signature, row]));
  const replacements = new Map<string, Map<string, string>>();
  const group = (row: Recommendation, site: string) =>
    site + '/' + [row.recommended, ...row.peers].sort().join('/');
  for (const link of links) {
    const row = originals.get(link.signature);
    if (!row?.peers.length) continue;
    const key = group(row, link.site);
    const edits = replacements.get(key) ?? new Map<string, string>();
    edits.set(row.recommended, link.field);
    replacements.set(key, edits);
  }
  const result = new Map<string, string[]>();
  for (const link of links) {
    const row = originals.get(link.signature);
    if (!row) continue;
    const edits = replacements.get(group(row, link.site));
    const peers = new Set(row.peers.map(key => edits?.get(key) ?? key));
    peers.delete(link.field);
    result.set(link.signature, [...peers].sort());
  }
  return result;
}
