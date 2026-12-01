import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Dashboard from '@/entrypoints/dashboard/App';
import { makeT } from '@/lib/i18n';
import {
  createResume,
  deleteResume,
  getResume,
  KEY_ACTIVE_RESUME_ID,
  listResumes,
  setActiveResumeId,
} from '@/lib/storage/resume-store';

type StorageListener = Parameters<typeof chrome.storage.onChanged.addListener>[0];

const t = makeT('en');
let host: HTMLDivElement;
let root: Root;
let listeners: Set<StorageListener>;

beforeEach(async () => {
  listeners = new Set();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(chrome.runtime, { sendMessage: vi.fn().mockResolvedValue(null) });
  Object.assign(chrome.storage, {
    onChanged: {
      addListener: (listener: StorageListener) => listeners.add(listener),
      removeListener: (listener: StorageListener) => listeners.delete(listener),
    },
  });
  await chrome.storage.local.set({ 'formpilot:locale': 'en' });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function nameField() {
  const label = [...host.querySelectorAll('label')].find((item) => item.textContent === t('basic.name'));
  return host.querySelector<HTMLInputElement>(`[id="${label?.htmlFor}"]`)!;
}

function editName(value: string) {
  const input = nameField();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function switchFromAnotherView(id: string) {
  await setActiveResumeId(id);
  for (const listener of listeners) {
    listener({ [KEY_ACTIVE_RESUME_ID]: { newValue: id } }, 'local');
  }
}

it('opens the PDF/Word file picker before the active profile has loaded', async () => {
  const profile = await createResume('Empty');
  await setActiveResumeId(profile.meta.id);
  const local = chrome.storage.local;
  const get = local.get.bind(local) as (keys: string | string[]) => Promise<Record<string, unknown>>;
  let release!: () => void;
  const loading = new Promise<void>((resolve) => { release = resolve; });
  vi.spyOn(local, 'get').mockImplementation(async (keys) => {
    if (keys === 'formpilot:resumes') await loading;
    return get(keys as string | string[]);
  });
  window.history.replaceState(null, '', '#import');

  try {
    await act(async () => root.render(<Dashboard />));
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.accept).toBe('.pdf,.doc,.docx');
    await act(async () => release());
    expect(input.accept).toBe('.pdf,.doc,.docx');
  } finally {
    vi.restoreAllMocks();
  }
});

it('saves edits to the old profile before following the latest external switch', async () => {
  vi.useFakeTimers();
  const first = await createResume('First');
  const second = await createResume('Second');
  const third = await createResume('Third');
  await setActiveResumeId(first.meta.id);
  await act(async () => root.render(<Dashboard />));
  act(() => editName('First applicant'));

  await act(async () => {
    await switchFromAnotherView(second.meta.id);
    await switchFromAnotherView(third.meta.id);
  });

  expect(nameField().value).toBe('');
  expect((await getResume(first.meta.id))?.basic.name).toBe('First applicant');
  act(() => editName('Third applicant'));
  await act(async () => vi.advanceTimersByTimeAsync(500));
  expect((await getResume(first.meta.id))?.basic.name).toBe('First applicant');
  expect((await getResume(second.meta.id))?.basic.name).toBe('');
  expect((await getResume(third.meta.id))?.basic.name).toBe('Third applicant');
});

it('restores focus when the profile panel closes or the delete dialog is cancelled', async () => {
  const first = await createResume('First');
  await createResume('Second');
  await setActiveResumeId(first.meta.id);
  await act(async () => root.render(<Dashboard />));
  const trigger = host.querySelector<HTMLButtonElement>(`[aria-label="${t('popup.switchProfile')}"]`)!;
  const panel = document.getElementById(trigger.getAttribute('aria-controls')!)!;

  act(() => trigger.click());
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  expect(panel.querySelector('[aria-current="true"]')?.textContent).toContain('First');
  const secondButton = [...panel.querySelectorAll('button')]
    .find((button) => button.textContent?.startsWith('Second'))!;
  secondButton.focus();
  await act(async () => secondButton.click());
  expect(panel.hidden).toBe(true);
  expect(document.activeElement).toBe(trigger);

  act(() => trigger.click());
  const currentButton = panel.querySelector<HTMLButtonElement>('[aria-current="true"]')!;
  currentButton.focus();
  act(() => currentButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(panel.hidden).toBe(true);
  expect(document.activeElement).toBe(trigger);

  act(() => trigger.click());
  const deleteButton = panel.querySelector<HTMLButtonElement>(`[title="${t('resume.delete')}"]`)!;
  act(() => deleteButton.click());
  const dialog = host.querySelector('[role="dialog"]')!;
  const cancel = [...dialog.querySelectorAll('button')].find((button) => button.textContent === t('resume.delete.cancel'))!;
  expect(document.activeElement).toBe(cancel);
  act(() => cancel.click());
  expect(document.activeElement).toBe(trigger);
});

it('follows the replacement profile when another view deletes the profile with a pending edit', async () => {
  vi.useFakeTimers();
  const first = await createResume('First');
  const second = await createResume('Second');
  await setActiveResumeId(first.meta.id);
  await act(async () => root.render(<Dashboard />));
  act(() => editName('Pending edit for deleted profile'));

  await act(async () => {
    await deleteResume(first.meta.id);
    for (const listener of listeners) {
      listener({ [KEY_ACTIVE_RESUME_ID]: { oldValue: first.meta.id, newValue: second.meta.id } }, 'local');
    }
  });

  expect(nameField().value).toBe('');
  expect(await getResume(first.meta.id)).toBeNull();
  act(() => editName('Replacement profile edit'));
  await act(async () => vi.advanceTimersByTimeAsync(500));
  expect((await getResume(second.meta.id))?.basic.name).toBe('Replacement profile edit');

  const trigger = host.querySelector<HTMLButtonElement>(`[aria-label="${t('popup.switchProfile')}"]`)!;
  act(() => trigger.click());
  const create = [...host.querySelectorAll('button')].find((item) => item.textContent === t('resume.new'))!;
  await act(async () => create.click());
  expect((await listResumes()).map((resume) => resume.meta.id)).toContain(second.meta.id);
  expect(await listResumes()).toHaveLength(2);
});

it('retains the pending edit when the profile still exists and storage rejects the write', async () => {
  vi.useFakeTimers();
  const first = await createResume('First');
  const second = await createResume('Second');
  await setActiveResumeId(first.meta.id);
  await act(async () => root.render(<Dashboard />));
  act(() => editName('Retried edit'));
  const storage = vi.spyOn(chrome.storage.local, 'set');
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

  try {
    await act(async () => {
      await setActiveResumeId(second.meta.id);
      storage.mockRejectedValueOnce(new Error('Temporary storage failure'));
      for (const listener of listeners) listener({ [KEY_ACTIVE_RESUME_ID]: { newValue: second.meta.id } }, 'local');
    });
    expect(consoleError).toHaveBeenCalledWith('Profile sync failed:', expect.any(Error));
    expect(nameField().value).toBe('Retried edit');
    expect((await getResume(first.meta.id))?.basic.name).toBe('');

    await act(async () => switchFromAnotherView(second.meta.id));
    expect((await getResume(first.meta.id))?.basic.name).toBe('Retried edit');
    expect(nameField().value).toBe('');
  } finally {
    storage.mockRestore();
    consoleError.mockRestore();
  }
});
