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

it('opens the JSON backup file picker before the active profile has loaded', async () => {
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
    expect(input.accept).toBe('.json');
    await act(async () => release());
    expect(input.accept).toBe('.json');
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

it('opens a legacy stored profile missing newer schema fields without crashing the section', async () => {
  // Real pre-1.3 stored resume: created before workStartDate/currentSalary/jobStatus/summary
  // were added, with legacy string phone/email, legacy skills.frameworks, and a partial
  // education entry like writeback produces.
  const legacyId = 'legacy-profile-1';
  const now = Date.now();
  await chrome.storage.local.set({
    'formpilot:resumes': [{
      meta: { id: legacyId, name: '旧版资料', createdAt: now, updatedAt: now },
      basic: {
        name: '张伟',
        nameEn: '',
        phone: '13800138000',
        email: 'wei@example.com',
        gender: '男',
        birthday: '1995-08',
        age: 0,
        nationality: '中国',
        ethnicity: '',
        politicalStatus: '',
        location: '上海',
        willingLocations: ['上海'],
        avatar: '',
        socialLinks: { github: 'https://github.com/wei' },
      },
      education: [{ school: '复旦大学' }],
      work: [{ company: '示例科技' }],
      projects: [{ name: 'FormPilot' }],
      skills: { languages: ['TypeScript'], frameworks: ['React'], tools: [], certificates: [] },
      jobPreference: { positions: ['前端'], industries: [] },
      custom: [{ key: '到岗时间' }],
    }],
    'formpilot:activeResumeId': legacyId,
  });

  await act(async () => root.render(<Dashboard />));

  expect(host.textContent).not.toContain(t('section.error.title'));
  expect(nameField().value).toBe('张伟');
});

it('renders a v1.2 profile missing workStartDate/currentSalary and persists edits cleanly', async () => {
  vi.useFakeTimers();
  const legacyId = 'v12-profile';
  const now = Date.now();
  await chrome.storage.local.set({
    'formpilot:resumes': [{
      meta: { id: legacyId, name: 'v1.2', createdAt: now, updatedAt: now },
      basic: {
        name: '王芳',
        nameEn: '',
        phone: [{ id: 'p1', value: '13800001111', label: '', hitCount: 1, createdAt: now, updatedAt: now, lastUrl: '' }],
        phonePinnedId: null,
        email: [],
        emailPinnedId: null,
        gender: '',
        birthday: '',
        age: 0,
        nationality: '',
        ethnicity: '',
        politicalStatus: '',
        location: '',
        willingLocations: [],
        avatar: '',
        socialLinks: {},
      },
      education: [],
      work: [],
      projects: [],
      skills: { languages: [], frameworks: [], tools: [], certificates: [] },
      jobPreference: { positions: [], industries: [], salaryRange: '', jobType: '', availableDate: '' },
      custom: [],
    }],
    'formpilot:activeResumeId': legacyId,
  });

  await act(async () => root.render(<Dashboard />));

  expect(host.textContent).not.toContain(t('section.error.title'));
  expect(nameField().value).toBe('王芳');
  act(() => editName('王芳芳'));
  await act(async () => vi.advanceTimersByTimeAsync(500));
  const saved = await getResume(legacyId);
  expect(saved?.basic.name).toBe('王芳芳');
  expect(saved?.basic.phone[0].value).toBe('13800001111');
  expect(saved?.basic.workStartDate).toBe('');
});
