import { isRecord } from './coerce';
import type { MatchingRule } from './mapping-store';

const actions = [
  'initial', 'remember', 'forget', 'label', 'edit', 'enable', 'disable',
  'delete', 'merge', 'repair', 'import', 'undo', 'restore', 'partial',
] as const;
export type MappingAction = typeof actions[number];

export interface VersionMeta {
  note?: string;
  tags?: string[];
  favorite?: boolean;
  pinned?: boolean;
}

export function metadata(row: VersionMeta): VersionMeta | null {
  const { note = '', tags = [], favorite = false, pinned = false } = row;
  if (typeof note !== 'string' || note.length > 1000 || typeof favorite !== 'boolean' ||
      typeof pinned !== 'boolean' || !Array.isArray(tags) || tags.length > 10) return null;
  const clean: string[] = [];
  const seen = new Set<string>();
  for (const value of tags) {
    if (typeof value !== 'string') return null;
    const tag = value.trim();
    if (!tag || tag.length > 24 || /\p{Cc}/u.test(tag)) return null;
    if (!seen.has(tag.toLowerCase())) clean.push(tag);
    seen.add(tag.toLowerCase());
  }
  return {
    ...(note.trim() && { note: note.trim() }), ...(clean.length && { tags: clean }),
    ...(favorite && { favorite }), ...(pinned && { pinned }),
  };
}

export const marked = (row: VersionMeta) => !!(row.note || row.tags?.length || row.favorite || row.pinned);

export interface MappingVersion extends VersionMeta {
  archived?: boolean;
  id: string;
  version: number;
  time: number;
  action: MappingAction;
  targetVersion?: number;
  rules: MatchingRule[];
}

const MAX_CHANGES = 50;
const HISTORY_BYTES = 512 * 1024;
export const MAX_TARGETS = 250;

export function baseline(rules: MatchingRule[]): MappingVersion {
  return { id: 'initial', version: 0, time: 0, action: 'initial', rules };
}

// Store each distinct rule once. Ordered references preserve identical copies,
// merged targets and changes in priority without writing 51 full rule sets.
export function appendVersion(
  history: MappingVersion[], rules: MatchingRule[], action: Exclude<MappingAction, 'initial'>, targetVersion?: number,
) {
  const next: MappingVersion = {
    // Content scripts on HTTP pages do not have crypto.randomUUID().
    id: crypto.getRandomValues(new Uint32Array(4)).join('-'),
    version: history.at(-1)!.version + 1, time: Date.now(), action, rules,
    ...(targetVersion !== undefined && { targetVersion }),
  };
  // Drop cleared standalone snapshots, but never lose the predecessor of
  // a live change. Imported notes and favorites age out under normal limits.
  const retained = history.filter((v, i) => {
    const following = history[i + 1];
    // A missing predecessor also creates an archive inside the recent
    // timeline. Clearing other versions must not retire that snapshot.
    return !v.archived || marked(v) || next.version - v.version <= MAX_CHANGES ||
      !(following?.archived || following?.action === 'initial');
  });
  return encodeJournal([...retained, next], true);
}

type Journal = { pool: MatchingRule[]; versions: (Omit<MappingVersion, 'rules'> & { refs: number[] })[] };

export function encodeJournal(history: MappingVersion[], prune = false): Journal {
  const pool: MatchingRule[] = [];
  const indexes = new Map<string, number>();
  // Decoded snapshots share objects. Avoid stringifying the same rule up to
  // 50 times per write while still merging freshly parsed, equal copies.
  const seen = new Map<MatchingRule, number>();
  const versions: Journal['versions'] = [];
  const encoder = new TextEncoder();
  let bytes = JSON.stringify({ pool: [], versions: [] }).length;
  // Keep at least the last operation and its preimage even for very large forms.
  for (let i = history.length - 1; i >= 0; i--) {
    const { rules, ...info } = history[i];
    const refs = rules.map(rule => {
      const cached = seen.get(rule);
      if (cached !== undefined) return cached;
      const key = JSON.stringify(rule);
      const existing = indexes.get(key);
      const index = existing ?? pool.length;
      seen.set(rule, index);
      if (existing === undefined) {
        indexes.set(key, index);
        bytes += encoder.encode(key).length + 1;
        pool.push(rule);
      }
      return index;
    });
    const row = { ...info, refs };
    bytes += encoder.encode(JSON.stringify(row)).length + 1;
    if (prune && versions.length >= 2 && (bytes > HISTORY_BYTES || versions.length > MAX_CHANGES)) {
      // Exempt pinned snapshots from both budgets. Repack only retained rows
      // so a discarded rule can never leak into a backup via the shared pool.
      const retained = history.slice(i + 1);
      const first = retained[0];
      retained[0] = first.archived || first.pinned
        ? { ...first, archived: true }
        : { ...baseline(first.rules), id: first.id, version: first.version, ...metadata(first) };
      const pins = history.slice(0, i + 1).filter(v => v.pinned).map(v => ({ ...v, archived: true }));
      return encodeJournal([...pins, ...retained]);
    }
    versions.push(row);
  }
  versions.reverse();
  return { pool, versions };
}

export function decodeJournal(value: unknown, parseRule: (raw: unknown) => MatchingRule | null): MappingVersion[] | null {
  if (!isRecord(value) || !Array.isArray(value.versions) || !Array.isArray(value.pool) ||
      !value.versions.length ||
      value.pool.length > MAX_TARGETS * value.versions.length) return null;
  const pool = value.pool.map(parseRule);
  if (pool.some(rule => !rule)) return null;
  const versions: MappingVersion[] = [];
  let active = 0;
  const ids = new Set<string>();
  for (const row of value.versions) {
    if (!isRecord(row)) return null;
    const { id, version, time, action, refs, targetVersion } = row;
    const previous = versions.at(-1);
    const meta = metadata(row);
    if (!meta || (row.archived !== undefined && row.archived !== true)) return null;
    if (typeof id !== 'string' || !id || id.length > 512 || ids.has(id) ||
        typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER ||
        typeof time !== 'number' || !Number.isSafeInteger(time) || time < 0 || time > 8.64e15 ||
        !actions.includes(action as MappingAction) || !Array.isArray(refs) || refs.length > MAX_TARGETS) return null;
    if (previous && version <= previous.version) return null;
    if (action === 'initial' && time !== 0) return null;
    // Cleanup can leave isolated snapshots anywhere in the journal.
    // Only a row with a contiguous predecessor may represent an edit.
    if (!row.archived) {
      if (action === 'initial' ? active > 0 : !previous || version !== previous.version + 1) return null;
      if (++active > MAX_CHANGES + 1) return null;
    }
    if (action === 'undo' || action === 'restore' || action === 'partial') {
      if (typeof targetVersion !== 'number' || !Number.isSafeInteger(targetVersion) ||
          targetVersion < 0 || targetVersion >= version) return null;
    } else if (targetVersion !== undefined) return null;
    const rules: MatchingRule[] = [];
    let count = 0;
    for (const ref of refs) {
      if (!Number.isInteger(ref)) return null;
      const rule = pool[ref];
      if (!rule) return null;
      count += 1 + (rule.alternates?.length ?? 0);
      if (count > MAX_TARGETS) return null;
      rules.push(rule);
    }
    if (!row.archived && action !== 'initial' && previous?.rules.length === rules.length && rules.every((rule, i) => rule === previous.rules[i])) return null;
    ids.add(id);
    versions.push({
      id, version, time, action: action as MappingAction, rules, ...meta,
      ...(row.archived && { archived: true }),
      ...(typeof targetVersion === 'number' && { targetVersion }),
    });
  }
  return versions;
}
