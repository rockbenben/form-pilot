import { isSensitiveLabel } from '@/lib/capture/sensitive';
import { serializeKey } from './candidate-store';
import { isRecord } from './coerce';
import { restoreSelection, undoVersion } from './mapping-diff';
import { appendVersion, baseline, decodeJournal, encodeJournal, marked, metadata, MAX_TARGETS, type VersionMeta, type MappingAction, type MappingVersion } from './mapping-journal';
import { RESUME_KEYS } from './resume-schema';

export type { MappingAction, MappingVersion } from './mapping-journal';

export interface FieldTarget {
  site: string;
  field: string;
  peers: string[];
}

export interface RuleTarget extends FieldTarget {
  scope: 'site' | 'similar';
  /** A display hint only. Earlier versions stored only the field signature. */
  label?: string;
}

export interface MatchingRule extends RuleTarget {
  sourceId: string;
  /** Rules saved before batch controls were introduced are active by default. */
  enabled?: boolean;
  /** Merged targets keep their original site, scope and form context. */
  alternates?: RuleTarget[];
}

export type BatchAction = 'enable' | 'disable' | 'delete';

export const mappingKey = (profileId: string | null) => 'formpilot:fieldMappings:' + (profileId ?? '');
const undoKey = (key: string) => 'formpilot:repairUndo:' + key;
export const historyKey = (profileId: string | null) => 'formpilot:mappingHistory:' + (profileId ?? '');
const SIGNATURE = /^(label|meta):[0-9a-f]{1,8}$/;

// Dashboard tabs and the popup share an extension origin, but have separate
// JS queues. Never expose an extension lock name to a web page's lock manager.
function serializeMapping<T>(key: string, write: () => Promise<T>): Promise<T> {
  if (globalThis.location?.protocol === 'chrome-extension:' && navigator.locks) {
    return navigator.locks.request(key, write);
  }
  return serializeKey(key, write);
}

// Validate references against the schema, not the currently populated fields.
// A source missing from this profile may become available again after an edit.
const profileSources = new Set([
  ...RESUME_KEYS.basicStrings.filter(k => k !== 'avatar').map(k => 'basic.' + k),
  ...['github', 'linkedin', 'portfolio', 'wechat'].map(k => 'basic.socialLinks.' + k),
  ...RESUME_KEYS.skillsArrays.filter(k => k !== 'frameworks').map(k => 'skills.' + k),
  ...[...RESUME_KEYS.jobPrefArrays, ...RESUME_KEYS.jobPrefStrings].map(k => 'jobPreference.' + k),
  ...[...RESUME_KEYS.educationStrings, 'honors'].map(k => 'education[0].' + k),
  ...RESUME_KEYS.workStrings.map(k => 'work[0].' + k),
  ...[...RESUME_KEYS.projectStrings, 'techStack'].map(k => 'projects[0].' + k),
]);

function validSource(id: string): boolean {
  if (id.startsWith('custom.')) {
    const key = id.slice(7);
    return !!key && key === key.trim().toLowerCase() && !/[_-]|\s{2}|\p{Cc}/u.test(key) && !isSensitiveLabel(key);
  }
  if (/^basic\.(phone|email)(:[\w.:-]+)?$/.test(id) || /^form\.[\w:-]+$/.test(id)) return true;
  return profileSources.has(id.replace(/\[[1-9]\d*\]/, '[0]'));
}

function validSite(site: string): boolean {
  try {
    const url = new URL(site);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === site;
  } catch {
    return false;
  }
}

function parseTarget(value: unknown): RuleTarget | null {
  if (!isRecord(value)) return null;
  const { site, field, peers, scope, label } = value;
  if (typeof site !== 'string' || !validSite(site) ||
      typeof field !== 'string' || !SIGNATURE.test(field) ||
      !Array.isArray(peers) || peers.length > 64 ||
      (scope !== 'site' && scope !== 'similar')) return null;
  for (const [i, peer] of peers.entries()) {
    if (typeof peer !== 'string' || !SIGNATURE.test(peer) || peer === field ||
        (i > 0 && peer <= peers[i - 1])) return null;
  }
  const target: RuleTarget = { site, field, peers, scope };
  if (label !== undefined) {
    if (typeof label !== 'string' || !label.trim() || label.length > 120 ||
        /\p{Cc}/u.test(label) || isSensitiveLabel(label)) return null;
    target.label = label;
  }
  return target;
}

function parseRule(value: unknown): MatchingRule | null {
  if (!isRecord(value)) return null;
  const target = parseTarget(value);
  const { sourceId, enabled, alternates } = value;
  if (!target || typeof sourceId !== 'string' || !validSource(sourceId)) return null;
  const rule: MatchingRule = { ...target, sourceId };
  if (enabled !== undefined) {
    if (typeof enabled !== 'boolean') return null;
    rule.enabled = enabled;
  }
  if (alternates !== undefined) {
    if (!Array.isArray(alternates) || alternates.length >= MAX_TARGETS) return null;
    const others: RuleTarget[] = [];
    for (const item of alternates) {
      if (!isRecord(item) || 'alternates' in item || 'enabled' in item || 'sourceId' in item) return null;
      const other = parseTarget(item);
      if (!other || other.field !== target.field || sameTarget(target, other) ||
          others.some(t => sameTarget(t, other))) return null;
      others.push(other);
    }
    if (others.length) rule.alternates = others;
  }
  return rule;
}

export function ruleTargets(rule: MatchingRule): RuleTarget[] {
  return [rule, ...(rule.alternates ?? [])];
}

function withTargets(rule: MatchingRule, targets: RuleTarget[]): MatchingRule {
  const [primary, ...others] = targets;
  const result: MatchingRule = { ...primary, sourceId: rule.sourceId };
  if (rule.enabled !== undefined) result.enabled = rule.enabled;
  if (others.length) result.alternates = others;
  else delete result.alternates;
  return result;
}

/** Preserve each form signature, including each site's original reuse scope. */
export function combineMappings(rules: MatchingRule[]): MatchingRule {
  const targets: RuleTarget[] = [];
  for (const { site, field, peers, scope, label } of rules.flatMap(ruleTargets)) {
    const existing = targets.find(t => sameTarget(t, { site, field, peers }));
    if (existing) {
      if (scope === 'similar') existing.scope = scope;
      if (!existing.label && label) existing.label = label;
    } else {
      targets.push({ site, field, peers, scope, ...(label ? { label } : {}) });
    }
  }
  return withTargets(rules[0], targets);
}

// Local snapshots can include legacy duplicates that need to be repaired or
// restored by undo. Backups must still reject any ambiguous target.
function parseSnapshot(value: unknown, unique = false): MatchingRule[] | null {
  if (!Array.isArray(value) || value.length > MAX_TARGETS) return null;
  const rules: MatchingRule[] = [];
  const targets: RuleTarget[] = [];
  for (const item of value) {
    const rule = parseRule(item);
    if (!rule) return null;
    for (const target of ruleTargets(rule)) {
      if (targets.length >= MAX_TARGETS || (unique && targets.some(t => sameTarget(t, target)))) return null;
      targets.push(target);
    }
    rules.push(rule);
  }
  return rules;
}

export function parseMappings(value: unknown): MatchingRule[] | null {
  return value === undefined ? [] : parseSnapshot(value, true);
}

// If a group straddles the cap, retain its remaining targets instead of
// dropping the entire group. Keep the newest targets.
function limitTargets(rules: MatchingRule[]): MatchingRule[] {
  let remaining = MAX_TARGETS;
  for (let i = rules.length - 1; i >= 0; i--) {
    const rule = rules[i];
    const size = 1 + (rule.alternates?.length ?? 0);
    if (size > remaining) {
      const tail = rules.slice(i + 1);
      if (remaining) tail.unshift(withTargets(rule, ruleTargets(rule).slice(-remaining)));
      return tail;
    }
    remaining -= size;
  }
  return rules;
}

export async function loadMappings(profileId: string | null): Promise<MatchingRule[]> {
  const key = mappingKey(profileId);
  const stored = (await chrome.storage.local.get(key))[key];
  return localRules(stored);
}

function localRules(stored: unknown) {
  return Array.isArray(stored)
    ? limitTargets(stored.slice(-MAX_TARGETS).map(parseRule).filter(rule => rule !== null))
    : [];
}

export function sameTarget(a: FieldTarget, b: FieldTarget): boolean {
  return a.site === b.site && a.field === b.field &&
    a.peers.length === b.peers.length && a.peers.every((p, i) => p === b.peers[i]);
}

function sameRule(a: MatchingRule, b: MatchingRule, exact = true) {
  const others = b.alternates ?? [];
  const enabled = exact ? a.enabled === b.enabled : (a.enabled !== false) === (b.enabled !== false);
  return sameTarget(a, b) && a.sourceId === b.sourceId && a.scope === b.scope && enabled &&
    (a.alternates?.length ?? 0) === others.length && (a.alternates ?? []).every((t, i) =>
      sameTarget(t, others[i]) && t.scope === others[i].scope && t.label === others[i].label);
}

function sameSnapshot(a: MatchingRule[], b: MatchingRule[], exact = true): boolean {
  return a.length === b.length && a.every((rule, i) => sameRule(rule, b[i], exact) && rule.label === b[i].label);
}

// Read all three keys together so the displayed head always matches the actual
// rules. Never replay a detached journal or a legacy undo for a different state.
async function readState(profileId: string | null) {
  const key = mappingKey(profileId);
  const journal = historyKey(profileId);
  const undo = undoKey(key);
  const data = await chrome.storage.local.get([key, journal, undo]);
  const current = parseSnapshot(data[key] === undefined ? [] : data[key]);
  const rules = current ?? localRules(data[key]);
  if (current) {
    const history = decodeJournal(data[journal], parseRule);
    if (history && sameSnapshot(current, history.at(-1)!.rules)) return { history, rules, valid: true };
    const legacy = data[undo];
    if (data[journal] === undefined && isRecord(legacy)) {
      const before = parseSnapshot(legacy.before);
      const after = parseSnapshot(legacy.after);
      if (before?.length && after?.length && sameSnapshot(current, after) && !sameSnapshot(before, after, false)) {
        const repair: MappingVersion = { id: 'legacy:' + key, version: 1, time: 0, action: 'repair', rules: after };
        return { history: [baseline(before), repair], rules, valid: true };
      }
    }
  }
  return { history: [baseline(structuredClone(rules))], rules, valid: !!current };
}

export async function loadMappingHistory(profileId: string | null): Promise<MappingVersion[]> {
  return (await readState(profileId)).history;
}

export function saveVersionMeta(profileId: string | null, expected: MappingVersion, meta: Required<VersionMeta>) {
  const clean = metadata(meta);
  return serializeMapping(mappingKey(profileId), async () => {
    const { history, valid } = await readState(profileId);
    const row = history.find(v => v.id === expected.id);
    if (!valid || !row || !clean || !sameVersion(row, expected) ||
        JSON.stringify(metadata(row)) !== JSON.stringify(metadata(expected))) return false;
    delete row.note;
    delete row.tags;
    delete row.favorite;
    delete row.pinned;
    Object.assign(row, clean);
    await chrome.storage.local.set({ [historyKey(profileId)]: encodeJournal(history) });
    return true;
  });
}

export async function exportMappingData(profileId: string | null) {
  const { rules, history } = await readState(profileId);
  return {
    ...(rules.length ? { fieldMappings: rules } : {}),
    ...(history.some(marked) ? { mappingHistory: encodeJournal(history) } : {}),
  };
}

export function parseMappingHistory(raw: unknown, current: MatchingRule[]): MappingVersion[] | null {
  if (raw === undefined) return [];
  const history = decodeJournal(raw, parseRule);
  return history && sameSnapshot(current, history.at(-1)!.rules) ? history : null;
}

export function importedMappingWrites(profileId: string | null, rules: MatchingRule[], history: MappingVersion[] = []) {
  return {
    [mappingKey(profileId)]: rules,
    [historyKey(profileId)]: history.length ? encodeJournal(history) : appendVersion([baseline([])], rules, 'import'),
  };
}

async function writeMappings(
  profileId: string | null, history: MappingVersion[], rules: MatchingRule[],
  action: Exclude<MappingAction, 'initial'>, targetVersion?: number,
) {
  const key = mappingKey(profileId);
  const next = parseSnapshot(rules);
  // Implicit and explicit enabled rules behave identically. Changing only
  // that representation would create a history entry with an empty diff.
  if (!next || sameSnapshot(history.at(-1)!.rules, next, false)) return false;
  await chrome.storage.local.set({
    [key]: next, [historyKey(profileId)]: appendVersion(history, next, action, targetVersion),
    [undoKey(key)]: null,
  });
  // An empty array is already the committed state. Keep older clients that
  // check key presence working, unless another context just added a rule.
  if (!next.length) {
    try {
      const stored = (await chrome.storage.local.get(key))[key];
      if (Array.isArray(stored) && !stored.length) await chrome.storage.local.remove([key, undoKey(key)]);
    } catch {
      // The empty version was committed. Do not invite a retry of a completed undo.
    }
  }
  return true;
}

function sameVersion(stored: MappingVersion, supplied: MappingVersion): boolean {
  const rules = parseSnapshot(supplied?.rules);
  return !!rules && stored.id === supplied.id && stored.version === supplied.version &&
    stored.time === supplied.time && stored.action === supplied.action &&
    stored.targetVersion === supplied.targetVersion && stored.archived === supplied.archived && sameSnapshot(stored.rules, rules);
}

export type HistoryBatch =
  | { kind: 'tagsAdd' | 'tagsRemove'; tags: string[] }
  | { kind: 'favorite' | 'pinned'; value: boolean }
  | { kind: 'cleanup' };

function updateBatchMeta(row: MappingVersion, change: Exclude<HistoryBatch, { kind: 'cleanup' }>) {
  switch (change.kind) {
    case 'favorite':
    case 'pinned':
      if (typeof change.value !== 'boolean') return false;
      if (change.value) row[change.kind] = true;
      else delete row[change.kind];
      return true;
    case 'tagsAdd':
    case 'tagsRemove': {
      const tags = metadata({ tags: change.tags })?.tags;
      if (!tags) return false;
      const byName = new Map(row.tags?.map(tag => [tag.toLowerCase(), tag]));
      for (const tag of tags) {
        const key = tag.toLowerCase();
        if (change.kind === 'tagsRemove') byName.delete(key);
        else if (!byName.has(key)) byName.set(key, tag);
      }
      if (byName.size > 10) return false;
      if (byName.size) row.tags = [...byName.values()];
      else delete row.tags;
      return true;
    }
    default: return false;
  }
}

/** Persist only the journal. Current field matches are never rewritten by maintenance. */
export function applyHistoryBatch(
  profileId: string | null, expected: MappingVersion[], selectedIds: string[], change: HistoryBatch,
): Promise<boolean> {
  if (!Array.isArray(expected) || !Array.isArray(selectedIds) || !selectedIds.length || !change) {
    return Promise.resolve(false);
  }
  const selected = new Set(selectedIds);
  if (selected.size !== selectedIds.length) return Promise.resolve(false);
  const preview = structuredClone(expected);
  const operation = structuredClone(change);
  return serializeMapping(mappingKey(profileId), async () => {
    const { history, valid } = await readState(profileId);
    if (!valid || history.length !== preview.length || history.some((v, i) =>
      !sameVersion(v, preview[i]) || JSON.stringify(metadata(v)) !== JSON.stringify(metadata(preview[i])))) return false;

    const kept: MappingVersion[] = [];
    const head = history.at(-1);
    for (const [i, row] of history.entries()) {
      if (selected.delete(row.id)) {
        if (operation.kind === 'cleanup') {
          if (row !== head && !row.pinned) continue;
        } else if (!updateBatchMeta(row, operation)) return false;
      }
      if (i && kept.at(-1) !== history[i - 1] && row.action !== 'initial') row.archived = true;
      kept.push(row);
    }
    if (selected.size || (operation.kind === 'cleanup' && kept.length === history.length)) return false;
    // Repack the pool and clear legacy undo in one write. A removed rule must
    // not survive as an unused reference or a previous-format repair.
    await chrome.storage.local.set({
      [historyKey(profileId)]: encodeJournal(kept),
      [undoKey(mappingKey(profileId))]: null,
    });
    return true;
  });
}

export function applyHistoryChange(
  profileId: string | null, head: MappingVersion, target: MappingVersion, action: 'undo' | 'restore' | 'partial',
  indices?: readonly number[],
): Promise<boolean> {
  const selected = Array.isArray(indices) ? indices.slice() : undefined;
  return serializeMapping(mappingKey(profileId), async () => {
    const history = await loadMappingHistory(profileId);
    const index = history.findIndex(version => version.id === target?.id);
    const current = history.at(-1)!;
    if (history.length < 2 || index < 0 || !sameVersion(current, head) || !sameVersion(history[index], target)) return false;
    // Group indices only have meaning for this exact pair of snapshots.
    // Recompute under the write lock, never accept proposed rows from the UI.
    let next: MatchingRule[] | null;
    if (action === 'partial') next = restoreSelection(current.rules, history[index].rules, selected ?? []);
    else if (indices !== undefined) return false;
    else if (action === 'restore') next = history[index].rules;
    else if (action === 'undo') next = undoVersion(history, index);
    else return false;
    return !!next && writeMappings(profileId, history, next, action, history[index].version);
  });
}

export function applyMappingRepair(
  profileId: string | null, before: MatchingRule[], after: MatchingRule[], action: 'repair' | 'merge' = 'repair',
) {
  return serializeMapping(mappingKey(profileId), async () => {
    const next = parseSnapshot(after);
    if (!next?.length || sameSnapshot(before, next)) return false;
    const { rules: current, history, valid } = await readState(profileId);
    if (!valid || !sameSnapshot(current, before)) return false;
    // Repairs may consolidate or retarget existing forms, never add new targets
    // or accidentally duplicate one while leaving another unchecked.
    const remaining = current.flatMap(ruleTargets);
    const proposed = next.flatMap(ruleTargets);
    for (const target of proposed) {
      const index = remaining.findIndex(t => sameTarget(t, target));
      if (index < 0) return false;
      remaining.splice(index, 1);
    }
    // Only exact duplicate targets can disappear in a merge.
    if (remaining.some(t => !proposed.some(other => sameTarget(t, other)))) return false;
    return writeMappings(profileId, history, next, action);
  });
}

export const isRepairVersion = (head: MappingVersion) => !head.archived && (head.action === 'repair' || head.action === 'merge');

export async function canUndoMappingRepair(profileId: string | null) {
  return isRepairVersion((await loadMappingHistory(profileId)).at(-1)!);
}

export function undoMappingRepair(profileId: string | null, expected?: MappingVersion) {
  return serializeMapping(mappingKey(profileId), async () => {
    const history = await loadMappingHistory(profileId);
    const head = history.at(-1)!;
    if (!isRepairVersion(head) || (expected && !sameVersion(head, expected))) return false;
    return writeMappings(profileId, history, history.at(-2)!.rules, 'undo', head.version);
  });
}

/** Indices refer to the full snapshot, including any identical local copies. */
export function batchMappings(
  profileId: string | null, snapshot: MatchingRule[], indices: number[], action: BatchAction,
): Promise<boolean> {
  const key = mappingKey(profileId);
  const selected = new Set(indices);
  return serializeMapping(key, async () => {
    if (!selected.size || selected.size !== indices.length ||
        indices.some(i => !Number.isInteger(i) || i < 0 || i >= snapshot.length) ||
        !['enable', 'disable', 'delete'].includes(action)) return false;

    const { rules, history } = await readState(profileId);
    if (!sameSnapshot(rules, snapshot)) return false;

    if (action === 'delete') {
      return writeMappings(profileId, history, rules.filter((_, i) => !selected.has(i)), action);
    } else {
      const enabled = action === 'enable';
      let changed = false;
      for (const i of selected) {
        if ((rules[i].enabled !== false) === enabled) continue;
        rules[i].enabled = enabled;
        changed = true;
      }
      if (changed) return writeMappings(profileId, history, rules, action);
    }
    return true;
  });
}

function keepTargets(rules: MatchingRule[], keep: (t: RuleTarget, rule: MatchingRule) => boolean) {
  return rules.flatMap(rule => {
    const targets = ruleTargets(rule).filter(target => keep(target, rule));
    return targets.length ? [withTargets(rule, targets)] : [];
  });
}

/** A preview correction or forget action touches only its matched variant. */
export function updateMappings(profileId: string | null, add: MatchingRule[], remove: MatchingRule[]) {
  const key = mappingKey(profileId);
  return serializeMapping(key, async () => {
    const { rules: prior, history } = await readState(profileId);
    const targets = add.flatMap(ruleTargets);
    const keep = keepTargets(prior, (target, rule) =>
      !remove.some(old => old.sourceId === rule.sourceId && old.enabled === rule.enabled &&
        old.scope === target.scope && sameTarget(old, target)) &&
      !targets.some(next => sameTarget(next, target)));
    const next = limitTargets([...keep, ...add]);
    await writeMappings(profileId, history, next, add.length ? 'remember' : 'forget');
  });
}

// A single form can restore many missing captions. Merge them in one write,
// retaining the latest scope and source even if the rule was just edited.
export function addMappingLabels(profileId: string | null, captions: (FieldTarget & { label: string })[]) {
  const key = mappingKey(profileId);
  return serializeMapping(key, async () => {
    const { rules, history } = await readState(profileId);
    let changed = false;
    for (const rule of rules.flatMap(ruleTargets)) {
      if (rule.label) continue;
      const caption = captions.find(target => sameTarget(rule, target));
      if (caption) {
        rule.label = caption.label;
        changed = true;
      }
    }
    if (changed) await writeMappings(profileId, history, rules, 'label');
  });
}

/** Do not overwrite a correction made while the dashboard editor was open. */
export function replaceMapping(profileId: string | null, previous: MatchingRule, next: MatchingRule | null, position?: number) {
  const key = mappingKey(profileId);
  return serializeMapping(key, async () => {
    const { rules, history } = await readState(profileId);
    // The dashboard can distinguish otherwise identical copies by their slot.
    const index = position ?? rules.findIndex(rule => sameRule(rule, previous));
    const current = rules[index];
    if (!current || !sameRule(current, previous) || (previous.label && previous.label !== current.label)) return false;
    if (next) {
      const rule = parseRule(next);
      if (!rule || !sameTarget(rule, previous)) return false;
      // The original form may have supplied a missing caption during editing.
      current.sourceId = rule.sourceId;
      if (rule.scope !== current.scope || (rule.alternates && rule.alternates.every(t => t.scope === rule.scope))) {
        for (const target of ruleTargets(current)) target.scope = rule.scope;
      }
    } else {
      rules.splice(index, 1);
    }
    await writeMappings(profileId, history, rules, next ? 'edit' : 'delete');
    return true;
  });
}

/** Unlike imported profiles, unassigned matches share an existing storage key. */
export function mergeUnassignedMappings(incoming: MatchingRule[], imported: MappingVersion[] = []) {
  const key = mappingKey(null);
  return serializeMapping(key, async () => {
    const { rules: local, history } = await readState(null);
    if (imported.length && !local.length && history.length === 1 && !marked(history[0])) {
      await chrome.storage.local.set(importedMappingWrites(null, incoming, imported));
      return;
    }
    // Independent timelines have no shared predecessor. Import marked rows as
    // snapshots before the local timeline, never as changes that can be undone.
    const saved = imported.filter(v => marked(v) && !history.some(old =>
      (sameVersion(old, v) || (old.archived && old.action === 'import' && old.time === v.time &&
        sameSnapshot(old.rules, v.rules))) && JSON.stringify(metadata(old)) === JSON.stringify(metadata(v))));
    const targets = local.flatMap(ruleTargets);
    const additions = targets.length < MAX_TARGETS
      ? keepTargets(incoming, rule => !targets.some(other => sameTarget(rule, other))) : [];
    const next = limitTargets([...additions, ...local]);
    if (additions.length) {
      const encoded = appendVersion(history, next, 'import');
      history.splice(0, history.length, ...decodeJournal(encoded, parseRule)!);
    }
    if (!saved.length && !additions.length) return;
    if (saved.length) {
      const offset = Math.max(0, saved.length - history[0].version);
      for (const row of history) {
        row.version += offset;
        if (row.targetVersion !== undefined) row.targetVersion += offset;
      }
      const snapshots = saved.map((v, version): MappingVersion => ({
        id: crypto.getRandomValues(new Uint32Array(4)).join('-'), version, action: 'import', time: v.time, archived: true, rules: v.rules, ...metadata(v),
      }));
      history.unshift(...snapshots);
    }
    await chrome.storage.local.set(importedMappingWrites(null, next, history));
  });
}

export function clearMappings(profileId: string) {
  const key = mappingKey(profileId);
  return serializeMapping(key, () => chrome.storage.local.remove([key, undoKey(key), historyKey(profileId)]));
}
