import { serializeKey } from './candidate-store';
import { isRecord } from './coerce';

export type FillMode = 'auto' | 'ask' | 'never';
export interface FillPolicy {
  site: string;
  /** Empty for the origin default. Otherwise a field signature from mapFields. */
  field: string;
  mode: FillMode;
  label?: string;
}

export const policyKey = (profileId: string | null) => 'formpilot:fillPolicy:' + (profileId ?? '');

export function fillMode(policies: readonly FillPolicy[], site: string, field = ''): FillMode {
  let fallback: FillMode = 'auto';
  for (const row of policies) {
    if (row.site !== site) continue;
    if (row.field === field) return row.mode;
    if (!row.field) fallback = row.mode;
  }
  return fallback;
}

function parse(raw: unknown): FillPolicy[] | null {
  if (!Array.isArray(raw)) return null;
  const rows: FillPolicy[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item)) return null;
    const { site, field, mode, label } = item;
    if (typeof site !== 'string' || typeof field !== 'string' ||
      (field && !/^(label|meta):[0-9a-f]{1,8}$/.test(field)) ||
      (mode !== 'auto' && mode !== 'ask' && mode !== 'never') ||
      (label !== undefined && (typeof label !== 'string' || label.length > 120 || /\p{Cc}/u.test(label)))) return null;
    try {
      const url = new URL(site);
      if (url.origin !== site || !['https:', 'http:'].includes(url.protocol)) return null;
    } catch { return null; }
    const key = site + '/' + field;
    if (seen.has(key)) return null;
    seen.add(key);
    rows.push({ site, field, mode, ...(label && { label }) });
  }
  return rows;
}

export async function loadPolicies(profileId: string | null): Promise<FillPolicy[]> {
  const key = policyKey(profileId);
  const raw = (await chrome.storage.local.get(key))[key];
  if (raw === undefined) return [];
  // Dropping a malformed restriction could silently turn a block into autofill.
  const policies = parse(raw);
  if (!policies) throw new Error('Invalid fill policies');
  return policies;
}

// When confirming a mix of corrections and clears, commit the answers and
// restrictions together under the same revision check as the settings page.
export async function savePolicies(profileId: string | null, expected: FillPolicy[], next: FillPolicy[],
  answerChanges?: () => Promise<Record<string, unknown>>): Promise<boolean> {
  const key = policyKey(profileId);
  const before = parse(expected);
  const after = parse(next);
  if (!before || !after || (answerChanges && !after.length)) return false;
  const write = async () => {
    const current = await loadPolicies(profileId);
    if (JSON.stringify(current) !== JSON.stringify(before)) return false;
    if (after.length) await chrome.storage.local.set({ ...await answerChanges?.(), [key]: after });
    else await chrome.storage.local.remove(key);
    return true;
  };
  if (globalThis.location?.protocol === 'chrome-extension:' && navigator.locks) {
    return navigator.locks.request(key, write);
  }
  return serializeKey(key, write);
}
