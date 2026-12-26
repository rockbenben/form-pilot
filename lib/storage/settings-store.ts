import { type Settings, DEFAULT_SETTINGS } from './types';
import { serializeKey } from './candidate-store';
import { asRecord, isRecord } from './coerce';

const SETTINGS_KEY = 'formpilot:settings';

/**
 * The domain whitelist FormPilot used to ship before the resume-field probe
 * replaced it. Kept only so the migration can tell a user's own additions from
 * our former defaults. Do not extend.
 */
const LEGACY_DEFAULT_DOMAINS = [
  'mokahr.com', 'moka.com', 'zhaopin.com', 'liepin.com', 'zhipin.com',
  'lagou.com', 'nowcoder.com',
  'myworkday.com', 'myworkdayjobs.com', 'greenhouse.io', 'lever.co',
  'icims.com', 'taleo.net', 'smartrecruiters.com',
  'hotjob.cn', 'beisen.com', 'feishu.cn',
] as const;

function normalizeSiteOverrides(raw: unknown): Record<string, 'always' | 'never'> {
  if (!isRecord(raw)) return {};
  const out: Record<string, 'always' | 'never'> = {};
  for (const [domain, val] of Object.entries(raw)) {
    if (val === 'always' || val === 'never') out[domain] = val;
  }
  return out;
}

export function normalizeSettings(raw: unknown): Settings {
  const rec = asRecord(raw);
  const pos = rec.toolbarPosition;
  const toolbarPosition =
    isRecord(pos) &&
    typeof pos.x === 'number' && Number.isFinite(pos.x) &&
    typeof pos.y === 'number' && Number.isFinite(pos.y)
      ? { x: pos.x, y: pos.y }
      : { ...DEFAULT_SETTINGS.toolbarPosition };

  return {
    toolbarPosition,
    skipSensitive: typeof rec.skipSensitive === 'boolean' ? rec.skipSensitive : DEFAULT_SETTINGS.skipSensitive,
    autoDraft: typeof rec.autoDraft === 'boolean' ? rec.autoDraft : DEFAULT_SETTINGS.autoDraft,
    triggerMode: rec.triggerMode === 'auto' || rec.triggerMode === 'manual'
      ? rec.triggerMode
      : DEFAULT_SETTINGS.triggerMode,
    siteOverrides: normalizeSiteOverrides(rec.siteOverrides),
  };
}

/**
 * Fold a legacy `allowedDomains` list into `siteOverrides`.
 *
 * Only domains the user added themselves survive — the entries we shipped as
 * defaults encoded a guess that the resume-field probe now makes better, so
 * they are discarded. Returns the migrated object, or null when there is
 * nothing to do.
 */
function migrateAllowedDomains(base: Record<string, unknown>): Record<string, unknown> | null {
  const legacy = base.allowedDomains;
  if (!Array.isArray(legacy)) return null;
  const shipped = new Set<string>(LEGACY_DEFAULT_DOMAINS.map((d) => d.toLowerCase()));
  const overrides = normalizeSiteOverrides(base.siteOverrides);
  for (const raw of legacy) {
    const d = String(raw).trim().replace(/^\.+/, '').toLowerCase();
    if (!d || shipped.has(d)) continue;
    // A deliberate override the user already set wins over the inferred one.
    if (d in overrides) continue;
    overrides[d] = 'always';
  }
  const { allowedDomains: _legacy, ...rest } = base;
  return { ...rest, siteOverrides: overrides };
}

/** Return stored settings, falling back to defaults for any missing fields. */
export async function getSettings(): Promise<Settings> {
  const localResult = await chrome.storage.local.get(SETTINGS_KEY);
  let base = asRecord(localResult[SETTINGS_KEY]);

  // Lazy migration. A failure here must never block startup — worst case the
  // user re-adds a site override by hand.
  try {
    const migrated = migrateAllowedDomains(base);
    if (migrated) {
      base = migrated;
      await chrome.storage.local.set({ [SETTINGS_KEY]: base });
    }
  } catch {
    /* ignore — treat as if there were no legacy field */
  }

  return normalizeSettings(base);
}

/** Shallow-merge a partial settings object and persist the result. */
export function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  return serializeKey(SETTINGS_KEY, async () => {
    const current = await getSettings();
    let merged: Record<string, unknown> = { ...current, ...patch };
    try {
      const migrated = migrateAllowedDomains(merged);
      if (migrated) merged = migrated;
    } catch { /* ignore */ }
    const updated = normalizeSettings(merged);
    await chrome.storage.local.set({ [SETTINGS_KEY]: updated });
    return updated;
  });
}

export function setSiteOverride(
  domain: string,
  value: 'always' | 'never' | null,
): Promise<Settings> {
  return serializeKey(SETTINGS_KEY, async () => {
    const current = await getSettings();
    const next = { ...current.siteOverrides };
    if (value === null) delete next[domain];
    else next[domain] = value;
    const updated: Settings = { ...current, siteOverrides: next };
    await chrome.storage.local.set({ [SETTINGS_KEY]: updated });
    return updated;
  });
}
