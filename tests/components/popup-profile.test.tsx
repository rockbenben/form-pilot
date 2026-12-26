import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Popup, { classifyTabUrl } from '@/entrypoints/popup/App';
import { makeT } from '@/lib/i18n';
import { createResume, deleteResume, KEY_ACTIVE_RESUME_ID, listResumes, setActiveResumeId, updateResume } from '@/lib/storage/resume-store';

const t = makeT('en');
let host: HTMLDivElement;
let root: Root;
let firstId: string;
let secondId: string;
let sendMessage: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  sendMessage = vi.fn().mockResolvedValue(null);
  Object.assign(chrome, { tabs: { query: vi.fn().mockResolvedValue([{ id: 1 }]), sendMessage } });
  await chrome.storage.local.set({ 'formpilot:locale': 'en' });
  firstId = (await createResume('First')).meta.id;
  secondId = (await createResume('Second')).meta.id;
  await updateResume(firstId, { basic: { name: 'First applicant' } });
  await updateResume(secondId, { basic: { name: 'Second applicant' } });
  await setActiveResumeId(firstId);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<Popup />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function button(label: string) {
  return [...host.querySelectorAll('button')].find((item) => item.textContent?.trim().startsWith(t(label)))!;
}

function selectProfile(id: string) {
  const selector = host.querySelector('select')!;
  selector.value = id;
  selector.dispatchEvent(new Event('change', { bubbles: true }));
}

it('lets the user switch back from an empty profile without leaving the popup', async () => {
  await act(async () => root.unmount());
  const empty = await createResume('New profile');
  root = createRoot(host);
  await act(async () => root.render(<Popup />));
  await act(async () => selectProfile(empty.meta.id));
  expect(button('popup.manualEntry')).toBeTruthy();
  expect(host.querySelector('select')?.value).toBe(empty.meta.id);
  await act(async () => selectProfile(firstId));
  expect(button('preview.quick')).toBeTruthy();
});

it('does not advertise the truncated probe count as the number of fields to fill', async () => {
  act(() => root.unmount());
  sendMessage.mockResolvedValueOnce({ ok: true, data: { fieldCount: 5 } });
  root = createRoot(host);
  await act(async () => root.render(<Popup />));
  expect(button('preview.quick')).toBeTruthy();
  expect(host.textContent).not.toContain(t('popup.fillCount', { n: 5 }));
});

it('keeps original field indices across review groups and closes only after locating a field', async () => {
  const close = vi.spyOn(window, 'close').mockImplementation(() => {});
  const attentionItems = [
    { index: 2, label: 'School', status: 'empty', resumePath: 'education.0.school', canLocate: true },
    { index: 9, label: 'City', status: 'uncertain', resumePath: 'basic.location', canLocate: true },
  ];
  sendMessage.mockResolvedValueOnce({
    ok: true, data: { filled: 8, uncertain: 1, empty: 1, unrecognized: 0, attentionItems },
  });
  await act(async () => button('preview.quick').click());
  expect(host.textContent).toContain(t('toolbar.uncertain'));
  expect(host.textContent).toContain(t('toolbar.empty'));
  expect(host.textContent!.indexOf('City')).toBeLessThan(host.textContent!.indexOf('School'));

  sendMessage.mockResolvedValueOnce({ ok: false });
  await act(async () => button('City').click());
  expect(sendMessage).toHaveBeenLastCalledWith(1, { type: 'LOCATE_FIELD', index: 9 });
  expect(close).not.toHaveBeenCalled();
  sendMessage.mockResolvedValueOnce({ ok: true });
  await act(async () => button('School').click());
  expect(sendMessage).toHaveBeenLastCalledWith(1, { type: 'LOCATE_FIELD', index: 2 });
  expect(close).toHaveBeenCalledOnce();
});

it('blocks profile-dependent actions until the selected profile has been persisted', async () => {
  const set = chrome.storage.local.set.bind(chrome.storage.local);
  let finishSwitch!: () => void;
  const switching = new Promise<void>((resolve) => { finishSwitch = resolve; });
  vi.spyOn(chrome.storage.local, 'set').mockImplementation(async (values) => {
    if ((values as Record<string, unknown>)[KEY_ACTIVE_RESUME_ID] === secondId) await switching;
    await set(values);
  });

  act(() => selectProfile(secondId));
  expect(host.querySelector('select')!.disabled).toBe(true);
  expect(button('preview.quick').disabled).toBe(true);
  expect(button('capsule.remember').disabled).toBe(true);

  await act(async () => finishSwitch());
  expect(host.querySelector('select')!.value).toBe(secondId);
  expect(button('preview.quick').disabled).toBe(false);

  sendMessage.mockResolvedValueOnce({ ok: true, msg: 'Remembered 2', canSyncProfile: true });
  await act(async () => button('capsule.remember').click());
  expect(sendMessage).toHaveBeenLastCalledWith(1, { type: 'TRIGGER_SAVE', save: 'smart' });

  sendMessage.mockResolvedValueOnce({ ok: true, msg: 'Synced' });
  await act(async () => button('capsule.syncProfile').click());
  expect(sendMessage).toHaveBeenLastCalledWith(1, {
    type: 'TRIGGER_SAVE', save: 'writeback', resumeId: secondId,
  });
});

it('holds the profile selection during sync and fill, then clears the old fill result', async () => {
  let finishAction!: (result: unknown) => void;
  const waitForAction = () => new Promise((resolve) => { finishAction = resolve; });

  sendMessage.mockResolvedValueOnce({ ok: true, msg: 'Remembered 1', canSyncProfile: true });
  await act(async () => button('capsule.remember').click());

  sendMessage.mockImplementationOnce(waitForAction).mockImplementationOnce(waitForAction);

  const selector = host.querySelector('select')!;
  await act(async () => button('capsule.syncProfile').click());
  expect(sendMessage).toHaveBeenLastCalledWith(1, {
    type: 'TRIGGER_SAVE', save: 'writeback', resumeId: firstId,
  });
  expect(selector.disabled).toBe(true);
  expect(button('preview.quick').disabled).toBe(true);
  await act(async () => finishAction({ ok: true, msg: 'Saved' }));
  expect(selector.disabled).toBe(false);

  await act(async () => button('preview.quick').click());
  expect(selector.disabled).toBe(true);
  expect(button('capsule.remember').disabled).toBe(true);
  await act(async () => finishAction({ ok: true, data: { filled: 1, uncertain: 0, empty: 0, unrecognized: 0 } }));
  expect(host.textContent).toContain(t('capsule.filledCount', { n: 1 }));

  await act(async () => selectProfile(secondId));
  expect(host.textContent).not.toContain(t('capsule.filledCount', { n: 1 }));
});

it('waits for a saved profile before showing any setup actions', async () => {
  act(() => root.unmount());
  root = createRoot(host);
  act(() => root.render(<Popup />));
  expect(button('popup.manualEntry')).toBeUndefined();
  expect(button('popup.dropHint')).toBeUndefined();
  await act(async () => {});
  expect(button('preview.quick')).toBeTruthy();
});

it.each([
  { fieldCount: 5, filledCount: 0 },
  { fieldCount: 0, filledCount: 3 },
  { fieldCount: 0, filledCount: 0 },
])('opens basic details before backup import when there is nothing to sync ($fieldCount fields, $filledCount values)', async (data) => {
  act(() => root.unmount());
  await deleteResume(firstId);
  await deleteResume(secondId);
  const create = vi.fn();
  Object.assign(chrome.tabs, { create });
  sendMessage.mockResolvedValueOnce({ ok: true, data });
  root = createRoot(host);
  await act(async () => root.render(<Popup />));

  expect(host.querySelector('h1')?.textContent).toBe(t('dashboard.onboarding.title'));
  expect(host.textContent).toContain(t('popup.hint.firstTime'));
  expect(button('popup.syncFromPage')).toBeUndefined();
  const manual = button('popup.manualEntry');
  expect(manual.compareDocumentPosition(button('popup.dropHint'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(host.textContent).toContain(t('popup.localOnly'));
  Object.assign(chrome.runtime, { getURL: (path: string) => `chrome-extension://test${path}` });
  try {
    manual.click();
  } finally {
    Reflect.deleteProperty(chrome.runtime, 'getURL');
  }
  expect(create).toHaveBeenCalledWith({ url: 'chrome-extension://test/dashboard.html#basic' });
});

it('syncs from the current page in empty state and transitions out of empty state on success', async () => {
  await deleteResume(firstId);
  await deleteResume(secondId);
  act(() => root.unmount());

  sendMessage.mockImplementation(async (_tabId: number, msg: Record<string, unknown>) => {
    if (msg.type === 'GET_VISIBILITY') {
      return { ok: true, data: { fieldCount: 5, filledCount: 5, hasDraft: false } };
    }
    if (msg.type === 'TRIGGER_SAVE' && msg.save === 'writeback') {
      await updateResume(String(msg.resumeId), { basic: { name: 'Captured User' } });
      return { ok: true, msg: 'Saved 5 fields to "Profile"' };
    }
    return null;
  });

  root = createRoot(host);
  await act(async () => root.render(<Popup />));

  const syncBtn = button('popup.syncFromPage');
  expect(syncBtn.compareDocumentPosition(button('popup.manualEntry'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

  await act(async () => syncBtn.click());

  const all = await listResumes();
  expect(all).toHaveLength(1);
  expect(all[0].basic.name).toBe('Captured User');
  expect(sendMessage).toHaveBeenCalledWith(1, {
    type: 'TRIGGER_SAVE',
    save: 'writeback',
    resumeId: all[0].meta.id,
  });
  expect(host.textContent).not.toContain(t('popup.syncFromPage'));
  expect(host.textContent).toContain('Saved 5 fields');
});

it('cleans up the temporary profile if empty-state sync from page fails', async () => {
  await deleteResume(firstId);
  await deleteResume(secondId);
  act(() => root.unmount());

  sendMessage.mockImplementation(async (_tabId: number, msg: Record<string, unknown>) => {
    if (msg.type === 'GET_VISIBILITY') {
      return { ok: true, data: { fieldCount: 3, filledCount: 1, hasDraft: false } };
    }
    if (msg.type === 'TRIGGER_SAVE' && msg.save === 'writeback') {
      return { ok: false, msg: 'No fields to save on this page' };
    }
    return null;
  });

  root = createRoot(host);
  await act(async () => root.render(<Popup />));

  const syncBtn = button('popup.syncFromPage');
  expect(syncBtn).toBeTruthy();

  await act(async () => syncBtn.click());

  expect(await listResumes()).toHaveLength(0);
  expect(host.textContent).toContain('No fields to save on this page');
  expect(button('popup.syncFromPage')).toBeTruthy();
});

it('shows unsupported state without Remember button on restricted browser or store pages', async () => {
  act(() => root.unmount());
  Object.assign(chrome, {
    tabs: {
      query: vi.fn().mockResolvedValue([{ id: 2, url: 'chrome://extensions/' }]),
      sendMessage,
      create: vi.fn(),
    },
  });
  root = createRoot(host);
  await act(async () => root.render(<Popup />));

  expect(host.textContent).toContain(t('popup.page.unsupported.title'));
  expect(button('capsule.remember')).toBeUndefined();
  expect(button('preview.quick')).toBeUndefined();
  expect(classifyTabUrl('https://chromewebstore.google.com/detail/abc')).toBe('unsupported');
  expect(classifyTabUrl('https://app.mokahr.com/apply')).toBe('http');
});

it('shows one-click refresh prompt instead of broken error on an unconnected http tab', async () => {
  act(() => root.unmount());
  const reload = vi.fn().mockResolvedValue(undefined);
  Object.assign(chrome, {
    tabs: {
      query: vi.fn().mockResolvedValue([{ id: 3, url: 'https://jobs.example.com/apply' }]),
      sendMessage: vi.fn().mockRejectedValue(new Error('Receiving end does not exist')),
      reload,
    },
  });
  vi.spyOn(window, 'close').mockImplementation(() => {});

  root = createRoot(host);
  await act(async () => root.render(<Popup />));

  expect(host.textContent).toContain(t('popup.page.needsRefresh.title'));
  expect(button('capsule.remember')).toBeUndefined();
  const refreshBtn = button('popup.page.refresh');
  expect(refreshBtn).toBeTruthy();
  await act(async () => refreshBtn.click());
  expect(reload).toHaveBeenCalledWith(3);
});

it('shows calm info message when clicking Remember on a connected page with nothing filled', async () => {
  act(() => root.unmount());
  sendMessage.mockImplementation(async (_tabId: number, msg: Record<string, unknown>) => {
    if (msg.type === 'GET_VISIBILITY') {
      return { ok: true, data: { fieldCount: 0, filledCount: 0, hasDraft: false, isDirty: false } };
    }
    if (msg.type === 'TRIGGER_SAVE' && msg.save === 'smart') {
      return { ok: false, empty: true, msg: 'Nothing filled on this page yet' };
    }
    return null;
  });
  Object.assign(chrome, {
    tabs: {
      query: vi.fn().mockResolvedValue([{ id: 4, url: 'https://example.com/page' }]),
      sendMessage,
    },
  });

  root = createRoot(host);
  await act(async () => root.render(<Popup />));

  expect(host.textContent).toContain(t('popup.state.noFields'));
  await act(async () => button('capsule.remember').click());
  expect(host.textContent).toContain('Nothing filled on this page yet');
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Nothing filled on this page yet');
});

it('remembers a generic form and offers to fill without creating a profile', async () => {
  act(() => root.unmount());
  await deleteResume(firstId);
  await deleteResume(secondId);
  sendMessage.mockResolvedValueOnce({ ok: true, data: { fieldCount: 0, filledCount: 2, hasInputs: true } });
  root = createRoot(host);
  await act(async () => root.render(<Popup />));
  expect(button('popup.syncFromPage')).toBeUndefined();
  sendMessage.mockResolvedValueOnce({ ok: true, msg: 'Remembered 2' });
  await act(async () => button('popup.save.memory').click());
  expect(sendMessage).toHaveBeenCalledWith(1, { type: 'TRIGGER_SAVE', save: 'smart' });
  expect(await listResumes()).toEqual([]);
  expect(button('preview.quick')).toBeTruthy();
});
