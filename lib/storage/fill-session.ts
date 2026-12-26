import type { CheckSnapshot } from '@/lib/engine/flow-check';

const CHANNEL = 'FORMPILOT_FILL_SESSION';
const TTL = 30 * 60_000;
const MAX_BYTES = 256 * 1024;

export interface Step {
  check?: CheckSnapshot;
  locate?: { order: number; key: string };
  key: string;
  title: string;
  flow?: string;
  advance?: boolean;
  skipped?: string[];
}

export interface PendingFix {
  label?: string;
  key: string;
  value: string;
  stamp: string;
  time: number;
  candidate: boolean;
}

export interface PendingChange {
  order: number;
  key: string;
  fix: PendingFix | null;
  expected?: number;
}

export interface SavedStep<T> {
  pending?: PendingFix[];
  check?: CheckSnapshot;
  url?: string;
  focus?: string;
  title: string;
  order: number;
  rows: T[];
  current: boolean;
  skipped?: string[];
}

let activation: number | undefined;
export function resumeDocument() {
  activation = Date.now();
}

interface SessionRequest {
  changes?: PendingChange[];
  step?: Step;
  type: typeof CHANNEL;
  url: string;
  profileId: string | null;
  started: number;
  rows?: unknown[];
}

interface PageRecord {
  pending?: PendingFix[];
  focus?: { key: string; until: number };
  step?: Step;
  order?: number;
  advancingUntil?: number;
  url: string;
  profileId: string | null;
  expires: number;
  rows: unknown[];
}

interface TabSession {
  summary?: { url: string; profileId: string | null; key: string; flow: string };
  started: number;
  documentId?: string;
  pages: PageRecord[];
}

async function request(profileId: string | null, rows?: unknown[], step?: Step, changes?: PendingChange[]) {
  const message: SessionRequest = { type: CHANNEL, profileId, url: location.href, started: activation ?? performance.timeOrigin, step };
  if (rows) message.rows = rows;
  if (changes) message.changes = changes;
  try {
    return await chrome.runtime.sendMessage(message);
  } catch {
    // Session recovery is optional when the extension reloads or storage is unavailable.
    return undefined;
  }
}

export async function changePending(profileId: string | null, step: Step, changes: PendingChange[]): Promise<boolean> {
  return (await request(profileId, undefined, step, changes)) === true;
}

export async function loadFillSession<T>(profileId: string | null): Promise<T[]> {
  const rows = await request(profileId);
  return Array.isArray(rows) ? rows : [];
}

export async function loadFillSteps<T>(profileId: string | null, step: Step): Promise<{ flow?: string; steps: SavedStep<T>[] }> {
  const result = await request(profileId, undefined, step);
  return Array.isArray(result?.steps) ? result : { steps: [] };
}

export async function saveFillSession<T>(profileId: string | null, rows: T[], step?: Step): Promise<void> {
  await request(profileId, rows, step);
}

// Only the service worker accesses storage.session. Do not grant content
// scripts storage access or put field values in page-owned sessionStorage.
const tabKey = (id: number) => 'formpilot:fillSession:' + id;
const queues = new Map<number, Promise<void>>();

function serialize<T>(id: number, work: () => Promise<T>) {
  const result = (queues.get(id) ?? Promise.resolve()).then(work);
  const tail = result.then(() => {}, () => {});
  queues.set(id, tail);
  void tail.then(() => { if (queues.get(id) === tail) queues.delete(id); });
  return result;
}

function size(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

// The service worker serializes a whole tab. Stage each edit on the local copy
// and write once so a stale field cannot leave half a batch confirmed.
function editPending(group: PageRecord[], changes: PendingChange[], now: number) {
  if (!Array.isArray(changes) || !changes.length || changes.length > 500) return false;
  const seen = new Set<string>();
  for (const { order, key, fix, expected } of changes) {
    const page = group.find(item => item.order === order);
    const id = order + ':' + key;
    if (!page || typeof key !== 'string' || !key || seen.has(id)) return false;
    seen.add(id);
    const prior = page.pending?.find(item => item.key === key);
    if (expected !== undefined && prior?.time !== expected) return false;
    const next = page.pending?.filter(item => item.key !== key) ?? [];
    if (fix === null) {
      if (!prior) return false;
    } else {
      if (fix.key !== key || typeof fix.value !== 'string' || !fix.value.trim() ||
          typeof fix.stamp !== 'string' || !fix.stamp || typeof fix.candidate !== 'boolean' ||
          !Number.isFinite(fix.time) || fix.time > now || fix.time <= now - TTL ||
          (prior && fix.time <= prior.time) ||
          page.step?.check?.fields.filter(field => field.key === key).length !== 1) return false;
      next.push(fix);
      page.expires = Math.max(page.expires, fix.time + TTL);
    }
    if (next.length) page.pending = next;
    else delete page.pending;
  }
  return true;
}

// Keep application IDs and unrelated query parameters in the grouping key.
function route(url: string) {
  const page = new URL(url);
  for (const name of ['step', 'stage', 'wizardStep']) page.searchParams.delete(name);
  page.pathname = page.pathname.replace(/\/(?:step|stage)[-_/]?\d+\/?$/i, '/');
  if (/^#\/?(?:step|stage)[-_/]?\d+$/i.test(page.hash)) page.hash = '';
  return page.href;
}

async function access(id: number, documentId: string | undefined, message: SessionRequest) {
  const area = chrome.storage.session;
  if (!area) return [];
  const key = tabKey(id);
  const previous = (await area.get(key))[key] as TabSession | undefined;
  const { started, profileId, url, rows, step } = message;
  // A delayed write from the previous page must not replace a reload's batch.
  // Keep the document watermark even after a clear, across worker restarts.
  if (previous && (previous.started > started || (previous.started === started &&
      previous.documentId && previous.documentId !== documentId))) return [];
  const now = Date.now();
  let expired = false;
  const pages: PageRecord[] = (previous?.pages ?? []).filter(page => page.expires > now).map(page => {
    const pending = page.pending?.filter(item => item.time > now - TTL);
    if (pending?.length !== page.pending?.length) expired = true;
    return { ...page, pending: pending?.length ? pending : undefined };
  });
  const index = pages.findIndex(page => page.url === url && page.profileId === profileId &&
    (page.step?.key ?? '') === (step?.key ?? ''));
  const current = pages[index];
  const related = pages.filter(page => page.profileId === profileId && new URL(page.url).origin === new URL(url).origin);
  const previousStep = related.find(page => page.step?.flow && (route(page.url) === route(url) ||
    (page.advancingUntil ?? 0) > now));
  const flow = step && (current?.step?.flow ?? step.flow ?? previousStep?.step?.flow ?? crypto.randomUUID());
  const group = related.filter(page => flow && page.step?.flow === flow);
  const order = current?.order ?? Math.max(0, ...group.map(page => page.order ?? 0)) + 1;
  const session: TabSession = { started, documentId, pages };
  if (message.changes !== undefined) {
    const summary = previous?.summary;
    if (!step || !flow || rows || previous?.started !== started || previous?.documentId !== documentId ||
        (step.flow !== undefined && step.flow !== flow) ||
        (!current && (!summary || summary.flow !== flow || summary.url !== url ||
          summary.profileId !== profileId || summary.key !== step.key)) ||
        !editPending(group, message.changes, now) || size(pages) > MAX_BYTES) return false;
    if (!current) session.summary = summary;
    await area.set({ [key]: session });
    return true;
  }
  if (!rows) {
    if (step && flow && group.length && !current) session.summary = { url, profileId, key: step.key, flow };
    if (expired || previous?.summary || session.summary || !previous || previous.started !== started || previous.pages.length !== pages.length) {
      await area.set({ [key]: session });
    }
    if (!step) return current?.rows ?? [];
    const steps: SavedStep<unknown>[] = group.map(page => ({ current: page === current, rows: page.rows,
      url: page.url, check: page.step?.check, pending: page.pending,
      focus: page === current && page.focus && page.focus.until > now ? page.focus.key : undefined,
      title: page.step!.title, order: page.order!, skipped: page === current ? page.step?.skipped : undefined }));
    if (!group.includes(current)) steps.push({ current: true, rows: current?.rows ?? [], title: step.title, order, url });
    if (current?.focus) {
      delete current.focus;
      await area.set({ [key]: session });
    }
    return { flow, steps: steps.sort((a, b) => a.order - b.order) };
  }
  if (step?.locate) {
    const { order, key } = step.locate;
    const target = group.find(page => page.order === order);
    if (target?.step?.check?.fields.some(field => field.key === key)) {
      for (const page of group) delete page.focus;
      target.focus = { key, until: now + 60_000 };
    }
  }
  if (index !== -1) pages.splice(index, 1);
  // Drop stale data on an oversize replacement rather than silently showing it again.
  const pending = current?.pending;
  const keepPage = pending || rows.length || step?.check?.fields.length || step?.skipped?.length ||
    (step && group.some(page => page !== current));
  if (keepPage && rows.length <= 500 && size(rows) <= MAX_BYTES) {
    pages.unshift({ profileId, url, rows, expires: now + TTL, order, pending,
      step: step ? { key: step.key, title: step.title, flow, check: step.check, skipped: step.skipped?.slice(-500) }
        : pending ? current.step : undefined,
      advancingUntil: step?.advance ? now + 15_000 : undefined });
    for (const page of group) delete page.advancingUntil;
  } else if (pending) {
    pages.unshift({ ...current, rows: [] });
  }
  while (pages.length > 20 || size(pages) > MAX_BYTES) {
    let discard = pages.length - 1;
    while (discard >= 0 && pages[discard].pending) discard--;
    if (discard < 0) {
      // A progress update cannot evict a user-confirmed correction.
      if (!pending) return [];
      pages[0] = { ...current, rows: [] };
      break;
    }
    pages.splice(discard, 1);
  }
  await area.set({ [key]: session });
  return [];
}

export function registerFillSessions() {
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== CHANNEL) return;
    const id = sender.tab?.id;
    if (sender.id !== chrome.runtime.id || id == null || id < 0 || sender.frameId !== 0 ||
        (sender.documentLifecycle && sender.documentLifecycle !== 'active') ||
        typeof sender.url !== 'string' || sender.url !== message.url || !/^https?:\/\//.test(sender.url) ||
        (sender.origin && sender.origin !== new URL(sender.url).origin) ||
        !Number.isFinite(message.started) || message.started <= 0 ||
        (message.profileId !== null && typeof message.profileId !== 'string') ||
        (message.step && (typeof message.step.key !== 'string' || typeof message.step.title !== 'string')) ||
        (message.rows !== undefined && !Array.isArray(message.rows))) return;
    void serialize(id, () => access(id, sender.documentId, message)).then(respond, () => respond([]));
    return true;
  });
  chrome.tabs.onRemoved.addListener(id => {
    void serialize(id, async () => { await chrome.storage.session?.remove(tabKey(id)); }).catch(() => {});
  });
}
