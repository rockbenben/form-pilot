// @vitest-environment-options {"url":"https://site.test/app?form=1#one"}
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { changePending, loadFillSession, loadFillSteps, registerFillSessions, saveFillSession } from '@/lib/storage/fill-session';

const key = 'formpilot:fillSession:4';
const initial = chrome;
let listener: (message: object, sender: chrome.runtime.MessageSender, respond: (value: unknown) => void) => unknown;
let remove: (id: number) => void;
const sender = { id: 'test', url: location.href, origin: location.origin, documentId: 'a', frameId: 0, tab: { id: 4 } };
function send(message: object, from = sender) {
  return new Promise(resolve => {
    if (!listener(message, from as chrome.runtime.MessageSender, resolve)) resolve(undefined);
  });
}

beforeEach(() => {
  Object.assign(globalThis, { chrome: {
    storage: {
      ...initial.storage,
      session: { ...initial.storage.session, remove: vi.fn(async (k: string) => initial.storage.session.set({ [k]: undefined })) },
    },
    tabs: { onRemoved: { addListener: (fn: typeof remove) => { remove = fn; } } },
    runtime: { id: 'test', onMessage: { addListener: (fn: typeof listener) => { listener = fn; } }, sendMessage: send },
  } });
  registerFillSessions();
});
afterEach(() => {
  Object.assign(globalThis, { chrome: initial });
  vi.restoreAllMocks();
});

it('isolates profile, tab, complete URL and frame and clears a single batch', async () => {
  const read = { type: 'FORMPILOT_FILL_SESSION', profileId: null, started: performance.timeOrigin, url: sender.url };
  await Promise.all([saveFillSession(null, ['one']), saveFillSession('p', ['two'])]);
  expect(await loadFillSession(null)).toEqual(['one']);
  expect(await send(read, { ...sender, tab: { id: 5 } })).toEqual([]);
  expect(await send(read, { ...sender, frameId: 3 })).toBeUndefined();
  expect(await send(read, { ...sender, id: 'other' })).toBeUndefined();
  expect(await send(read, { ...sender, url: 'https://other.test/' })).toBeUndefined();
  const url = location.href + 'suffix';
  expect(await send({ ...read, url }, { ...sender, url })).toEqual([]);
  await saveFillSession(null, []);
  expect(await loadFillSession(null)).toEqual([]);
  expect(await loadFillSession('p')).toEqual(['two']);
  expect(await chrome.storage.local.get(key)).toEqual({});
});

it('rejects writes from the old document after reload and removes state on tab close', async () => {
  await saveFillSession(null, ['old']);
  const next = { ...sender, documentId: 'b' };
  const read = { type: 'FORMPILOT_FILL_SESSION', profileId: null, started: performance.timeOrigin + 200, url: sender.url };
  expect(await send(read, next)).toEqual(['old']);
  await send({ ...read, rows: ['new'] }, next);
  await saveFillSession(null, ['late']);
  expect(await send(read, next)).toEqual(['new']);
  remove(4);
  expect(await send(read, next)).toEqual([]);
  expect(chrome.storage.session.remove).toHaveBeenCalledWith(key);
});

it('expires on access and drops obsolete oversized replacements', async () => {
  const time = vi.spyOn(Date, 'now').mockReturnValue(1000);
  await saveFillSession('p', ['saved']);
  time.mockReturnValue(1000 + 30 * 60_000);
  expect(await loadFillSession('p')).toEqual([]);
  expect((await chrome.storage.session.get(key))[key]).toMatchObject({ pages: [] });
  await saveFillSession('p', ['saved']);
  await saveFillSession('p', ['x'.repeat(270000)]);
  expect(await loadFillSession('p')).toEqual([]);
});

it('does not fall back to persistent storage on session failure', async () => {
  Object.assign(chrome.storage, { session: undefined });
  await saveFillSession(null, ['saved']);
  expect(await loadFillSession(null)).toEqual([]);
  expect(await chrome.storage.local.get(key)).toEqual({});
});

async function queuedSteps() {
  const time = Date.now();
  const fields = [{ key: 'city', label: 'City', missing: true, filled: false, failed: false, edited: false, invalid: false }];
  const first = { key: 'one', title: 'One', check: { time, fields } };
  const second = { ...first, key: 'two' };
  await saveFillSession('p', [], first);
  await saveFillSession('p', [], second);
  const summary = { key: 'three', title: 'Review' };
  const { flow } = await loadFillSteps('p', summary);
  const fix = { key: 'city', value: 'Paris', time, candidate: true, stamp: 's' };
  const change = { order: 1, key: 'city', fix };
  return { first: { ...first, flow }, summary: { ...summary, flow }, change };
}

it('queues an entire review from an empty summary and consumes a correction exactly once', async () => {
  const { first, summary, change } = await queuedSteps();
  const other = { ...change, order: 2 };
  expect(await changePending('p', summary, [change, other])).toBe(true);
  await saveFillSession('p', ['updated'], { ...first, check: undefined });
  const read = await loadFillSteps('p', first);
  expect(read.steps.map(s => s.pending)).toEqual([[change.fix], [change.fix]]);
  expect(read.steps[0].rows).toEqual(['updated']);
  const consume = { ...change, fix: null, expected: change.fix.time };
  expect(await changePending('p', first, [{ ...consume, expected: 0 }])).toBe(false);
  const results = await Promise.all([changePending('p', first, [consume]), changePending('p', first, [consume])]);
  expect(results).toEqual([true, false]);
  expect((await loadFillSteps('p', first)).steps.map(s => s.pending)).toEqual([undefined, [change.fix]]);
  expect(await chrome.storage.local.get(key)).toEqual({});
});

it('rejects a stale or oversized batch atomically and keeps pending data isolated', async () => {
  const { first, summary, change } = await queuedSteps();
  expect(await changePending('p', { ...summary, flow: 'other' }, [change])).toBe(false);
  expect(await changePending('other', summary, [change])).toBe(false);
  expect(await changePending('p', summary, [change, { ...change, order: 2, key: 'unknown' }])).toBe(false);
  expect(await changePending('p', summary, [{ ...change, fix: { ...change.fix, value: 'x'.repeat(270000) } }])).toBe(false);
  expect((await loadFillSteps('p', first)).steps.every(s => !s.pending)).toBe(true);
  expect(await changePending('p', first, [change])).toBe(true);
  expect(await changePending('p', first, [{ ...change, fix: null }, { ...change, order: 5 }])).toBe(false);
  expect((await loadFillSteps('p', first)).steps[0].pending).toEqual([change.fix]);
  Object.assign(chrome.storage, { session: undefined });
  expect(await changePending('p', first, [{ ...change, fix: null }])).toBe(false);
});

it('expires confirmed answers independently of later progress saves', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
  const { first, summary, change } = await queuedSteps();
  expect(await changePending('p', summary, [change])).toBe(true);
  clock.mockReturnValue(2000);
  await saveFillSession('p', ['latest'], first);
  clock.mockReturnValue(1000 + 30 * 60_000);
  const { steps } = await loadFillSteps('p', first);
  expect(steps[0].pending).toBeUndefined();
  expect(steps[0].rows).toEqual(['latest']);
  expect(JSON.stringify(await chrome.storage.session.get(key))).not.toContain('Paris');
});

it('links steps by route and tab without merging other applications or origins', async () => {
  const read = { type: 'FORMPILOT_FILL_SESSION', profileId: 'p', started: performance.timeOrigin };
  const visit = (path: string, key: string, rows?: string[], advance = false) => {
    const url = new URL(path, location.href);
    return send({ ...read, url: url.href, rows, step: { key, title: key, advance } },
      { ...sender, url: url.href, origin: url.origin });
  };
  await visit('/app/step-1?id=7', 'one', ['name']);
  await visit('/app/step-2?id=7', 'two', ['phone']);
  expect(await visit('/app/step-1?id=7', 'one')).toMatchObject({ steps: [
    { current: true, order: 1, rows: ['name'] }, { current: false, order: 2, rows: ['phone'] },
  ] });
  expect(await visit('/app/step-1?id=8', 'one')).toMatchObject({ steps: [{ current: true, rows: [] }] });
  await visit('/app/step-2?id=7', 'two', ['phone'], true);
  expect(await visit('https://else.test/app/step-3?id=7', 'three')).toMatchObject({ steps: [{ rows: [] }] });
  await visit('/confirm', 'three', ['city']);
  await visit('/confirm', 'four', ['date']);
  await visit('/confirm', 'three', []);
  expect(await visit('/confirm', 'four')).toMatchObject({ steps: [
    { order: 1, rows: ['name'] }, { order: 2, rows: ['phone'] },
    { order: 3, rows: [] }, { current: true, order: 4, rows: ['date'] },
  ] });
});

it('keeps progress without successful writes and passes a one-time location only to its original step', async () => {
  const read = { type: 'FORMPILOT_FILL_SESSION', profileId: 'p', started: performance.timeOrigin, url: sender.url };
  const message = (key: string) => ({ ...read, step: { key, title: key } });
  const check = { time: Date.now(), fields: [{ key: 'field', label: 'City', filled: false, missing: true }] };
  await send({ ...read, step: { ...message('one').step, check }, rows: [] });
  const two = message('two');
  expect(await send(two)).toMatchObject({ steps: [
    { current: false, order: 1, rows: [], check },
    { current: true, order: 2, rows: [] },
  ] });
  await send({ ...read, step: { ...two.step, check, locate: { order: 1, key: 'field' } }, rows: [] });
  expect(await send({ ...message('one'), profileId: 'other' })).toMatchObject({ steps: [{ current: true, rows: [] }] });
  expect(await send(two)).toMatchObject({ steps: [{ current: false, focus: undefined }, { current: true }] });
  const one = message('one');
  expect(await send(one)).toMatchObject({ steps: [{ current: true, focus: 'field' }, { current: false }] });
  expect(await send(one)).toMatchObject({ steps: [{ current: true, focus: undefined }, { current: false }] });
});
