import React, { act } from 'react';
import { strToU8, zipSync } from 'fflate';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Dashboard from '@/entrypoints/dashboard/App';
import { loadMappingHistory, loadMappings, replaceMapping, updateMappings, type MatchingRule } from '@/lib/storage/mapping-store';
import { makeT } from '@/lib/i18n';
import {
  createResume,
  deleteResume,
  getResume,
  KEY_ACTIVE_RESUME_ID,
  listResumes,
  setActiveResumeId,
  updateResume,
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
  editInput(nameField(), value);
}

function editInput(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function switchFromAnotherView(id: string) {
  await setActiveResumeId(id);
  for (const listener of listeners) {
    listener({ [KEY_ACTIVE_RESUME_ID]: { newValue: id } }, 'local');
  }
}

it('names the first profile in the saved language on startup', async () => {
  await chrome.storage.local.set({ 'formpilot:locale': 'zh_CN' });
  await act(async () => root.render(<Dashboard />));

  expect((await listResumes()).map((resume) => resume.meta.name)).toEqual(['资料']);
});

it('uses the newly selected language for later profiles without renaming the first', async () => {
  window.history.replaceState(null, '', '#settings');
  await act(async () => root.render(<Dashboard />));
  const language = host.querySelector<HTMLSelectElement>('#fp-lang-select')!;
  await act(async () => {
    language.value = 'zh_CN';
    language.dispatchEvent(new Event('change', { bubbles: true }));
  });

  const zh = makeT('zh_CN');
  act(() => host.querySelector<HTMLButtonElement>(`[aria-label="${zh('popup.switchProfile')}"]`)!.click());
  const create = [...host.querySelectorAll('button')].find((item) => item.textContent === zh('resume.new'))!;
  await act(async () => create.click());
  expect((await listResumes()).map((resume) => resume.meta.name)).toEqual(['Profile', '资料 2']);
});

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
    expect(input.accept.split(',')).toEqual(expect.arrayContaining(['.pdf', '.docx', '.doc', '.json']));
    await act(async () => release());
    expect(input.accept.split(',')).toEqual(expect.arrayContaining(['.pdf', '.docx', '.doc', '.json']));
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

it('auto-closes ImportDialog on valid JSON import and keeps it open with an error on invalid file', async () => {
  const existing = await createResume('Initial');
  await setActiveResumeId(existing.meta.id);
  await act(async () => root.render(<Dashboard />));

  const openImportBtn = [...host.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === t('dashboard.import'),
  )!;
  act(() => openImportBtn.click());
  expect(host.querySelector('[role="dialog"]')).toBeTruthy();

  const fileInput = () =>
    host.querySelector<HTMLInputElement>('[role="dialog"] input[type="file"]')!;

  // Invalid file keeps dialog open and displays error alert
  const badFile = new File(['{invalid json'], 'broken.json', { type: 'application/json' });
  await act(async () => {
    Object.defineProperty(fileInput(), 'files', { value: [badFile], configurable: true });
    fileInput().dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(host.querySelector('[role="dialog"]')).toBeTruthy();
  expect(host.querySelector('[role="dialog"] [role="alert"]')?.textContent).toContain(
    t('import.error.json'),
  );

  // Valid JSON file closes dialog automatically and shows imported profile
  const validPayload = JSON.stringify({
    meta: { name: 'Imported Profile' },
    basic: { name: 'Imported Alice' },
  });
  const goodFile = new File([validPayload], 'profile.json', { type: 'application/json' });
  await act(async () => {
    Object.defineProperty(fileInput(), 'files', { value: [goodFile], configurable: true });
    fileInput().dispatchEvent(new Event('change', { bubbles: true }));
  });

  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(nameField().value).toBe('Imported Alice');
});

it('keeps setup in place through contact edits and saves the three fields to the same profile', async () => {
  vi.useFakeTimers();
  await act(async () => root.render(<Dashboard />));
  const guide = host.querySelector('h1');
  expect(guide?.textContent).toBe(t('dashboard.onboarding.title'));

  for (const [id, value] of [['name', 'Ana'], ['phone', '13800138000'], ['email', 'ana@example.com']]) {
    const step = host.querySelector<HTMLButtonElement>(`[aria-controls="basic-${id}"]`)!;
    act(() => step.click());
    const field = document.activeElement as HTMLInputElement;
    expect(field.id).toBe(`basic-${id}`);
    act(() => editInput(field, value));
    await act(async () => field.blur());
    expect(host.querySelector('h1')).toBe(guide);
  }

  expect(host.textContent).toContain(t('dashboard.moreFields.summary', { filled: 3, total: 3 }));
  const [saved] = await listResumes();
  expect(saved.basic.name).toBe('Ana');
  expect(saved.basic.phone[0].value).toBe('13800138000');
  expect(saved.basic.email[0].value).toBe('ana@example.com');
  await act(async () => root.render(<Dashboard key="reopen" />));
  expect(host.textContent).not.toContain(t('dashboard.onboarding.title'));
  expect(nameField().value).toBe('Ana');
});

it('reveals deep links after initial loading and keeps an empty project open for undo', async () => {
  window.history.replaceState(null, '', '#skills');
  await act(async () => root.render(<Dashboard />));
  expect(document.activeElement?.id).toBe('section-skills');
  const projects = [...host.querySelectorAll('aside nav button')].find((b) => b.textContent === t('projects.title'))!;
  act(() => (projects as HTMLButtonElement).click());
  expect(document.activeElement?.id).toBe('section-projects');
  const section = host.querySelector('#section-projects')!;
  act(() => section.querySelector('button')!.click());
  expect(document.activeElement).toBe(section.querySelector('input'));
  act(() => section.querySelector<HTMLButtonElement>(`[title="${t('array.delete')}"]`)!.click());
  expect(section.isConnected).toBe(true);
  expect(section.textContent).toContain(t('dialog.undo'));

  const select = host.querySelector<HTMLSelectElement>(`select[aria-label="${t('dashboard.sections')}"]`)!;
  act(() => {
    select.value = 'jobPreference';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(document.activeElement?.id).toBe('section-jobPreference');
});

it('shows a retry action and recovers a failed contact write without losing a pending scalar edit', async () => {
  vi.useFakeTimers();
  await act(async () => root.render(<Dashboard />));
  const storage = vi.spyOn(chrome.storage.local, 'set');
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    act(() => editName('Ana'));
    const phone = host.querySelector<HTMLInputElement>('#basic-phone')!;
    act(() => {
      phone.focus();
      editInput(phone, '13800138000');
    });
    storage.mockRejectedValueOnce(new Error('Temporary failure'));
    await act(async () => phone.blur());
    expect(nameField().value).toBe('Ana');
    expect(host.textContent).toContain(t('status.saveFailed'));
    const retry = host.querySelector<HTMLElement>('[role="alert"]')!.closest('button')!;
    await act(async () => retry.click());
    const [saved] = await listResumes();
    expect(saved.basic.name).toBe('Ana');
    expect(saved.basic.phone.map((item) => item.value)).toEqual(['13800138000']);
    expect(host.querySelector<HTMLInputElement>('#basic-phone')?.value).toBe('13800138000');
    expect(host.textContent).not.toContain(t('status.saveFailed'));
  } finally {
    storage.mockRestore();
    error.mockRestore();
  }
});

it('flushes edits on the save shortcut and when leaving before the debounce fires', async () => {
  vi.useFakeTimers();
  await act(async () => root.render(<Dashboard />));
  act(() => editName('Shortcut'));
  const shortcut = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true });
  await act(async () => { window.dispatchEvent(shortcut); });
  expect(shortcut.defaultPrevented).toBe(true);
  expect((await listResumes())[0].basic.name).toBe('Shortcut');
  act(() => editName('Leaving'));
  await act(async () => { window.dispatchEvent(new Event('pagehide')); });
  expect((await listResumes())[0].basic.name).toBe('Leaving');
});

it('edits a DOCX in memory, discards on cancel and saves only the confirmed profile', async () => {
  const first = await createResume('Original');
  await setActiveResumeId(first.meta.id);
  await act(async () => root.render(<Dashboard />));
  const docx = new File([new Uint8Array(zipSync({
    'word/document.xml': strToU8('<w:document xmlns:w="urn:word"><w:body>' +
      '<w:p><w:r><w:t>Name: Alex Chen</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Email: alex@example.org</w:t></w:r></w:p></w:body></w:document>'),
  }))], 'profile.docx');

  async function preview() {
    const input = host.querySelector<HTMLInputElement>('aside input[type="file"]')!;
    await act(async () => {
      Object.defineProperty(input, 'files', { value: [docx], configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => vi.dynamicImportSettled());
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const name = dialog.querySelector<HTMLInputElement>('fieldset .fp-card input')!;
    expect(name.value).toBe('Alex Chen');
    act(() => editInput(name, 'Taylor Chen'));
    expect(name.value).toBe('Taylor Chen');
    expect(nameField().value).toBe('');
    expect(await listResumes()).toEqual([first]);
    return dialog;
  }

  const cancelled = await preview();
  act(() => cancelled.querySelector<HTMLButtonElement>(`[aria-label="${t('import.close')}"]`)!.click());
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(await listResumes()).toEqual([first]);

  const accepted = await preview();
  const confirm = [...accepted.querySelectorAll('button')].find((button) => button.textContent === t('import.confirm'))!;
  await act(async () => confirm.click());
  const all = await listResumes();
  expect(all).toHaveLength(2);
  expect(all[0]).toEqual(first);
  expect(all[1].basic.name).toBe('Taylor Chen');
  expect(all[1].basic.email[0].value).toBe('alex@example.org');
  expect(nameField().value).toBe('Taylor Chen');
});

it('supports a custom answer as the first edit with no work or education required', async () => {
  window.history.replaceState(null, '', '#custom');
  await act(async () => root.render(<Dashboard />));
  const [key, answer] = host.querySelectorAll<HTMLInputElement>('#section-custom input');
  expect(document.activeElement).toBe(key);
  act(() => editInput(key, 'Seat preference'));
  act(() => editInput(answer, 'Window'));
  await act(async () => { window.dispatchEvent(new Event('pagehide')); });
  expect((await listResumes())[0].custom).toEqual([{ key: 'Seat preference', value: 'Window' }]);
});

const match: MatchingRule = {
  site: 'https://tickets.test', label: 'Billing contact', field: 'label:ff01',
  peers: ['label:12'], scope: 'site', sourceId: 'custom.missing',
};

function selectOption(select: HTMLSelectElement, value: string) {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

it('searches and repairs a missing source, updates its scope and confirms deletion', async () => {
  const { meta } = await createResume('Main');
  await updateResume(meta.id, { basic: { name: 'Lin' } });
  await setActiveResumeId(meta.id);
  await updateMappings(meta.id, [match], []);
  window.history.replaceState(null, '', '#rules');
  await act(async () => root.render(<Dashboard />));
  expect(host.querySelector('[role=tab][aria-selected=true]')?.textContent).toBe(t('rules.tab'));
  const search = host.querySelector<HTMLInputElement>('input[type=search]')!;
  act(() => editInput(search, 'nothing'));
  expect(host.textContent).toContain(t('savedPages.search.empty'));
  act(() => editInput(search, 'Tickets BILLING'));
  expect(host.querySelector('tbody')?.textContent).toContain(t('mapping.missing'));
  const dialog = () => host.querySelector<HTMLElement>('[role=dialog]')!;
  const open = (action: 'first' | 'last') =>
    act(() => { host.querySelector<HTMLButtonElement>('tbody td:last-child button:' + action + '-of-type')!.click(); });
  const confirm = async () => {
    await act(async () => [...dialog().querySelectorAll('button')].at(-1)!.click());
  };
  open('first');
  const selects = dialog().querySelectorAll('select');
  act(() => selectOption(selects[0], 'basic.name'));
  act(() => selectOption(selects[1], 'similar'));
  await confirm();
  expect(await loadMappings(meta.id)).toEqual([{ ...match, sourceId: 'basic.name', scope: 'similar' }]);
  act(() => editInput(search, t('basic.name')));
  expect(host.querySelector('tbody')?.textContent).toContain(t('rules.similar'));
  open('last');
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(dialog()).toBeNull();
  expect(await loadMappings(meta.id)).toHaveLength(1);
  open('last');
  await confirm();
  expect(host.textContent).toContain(t('rules.empty'));
  expect(await loadMappings(meta.id)).toHaveLength(0);
  expect((await getResume(meta.id))?.basic.name).toBe('Lin');
});

it('manages legacy matches without creating a profile and isolates them after a profile switch', async () => {
  await updateMappings(null, [{ ...match, label: undefined, sourceId: 'form.12' }], []);
  window.history.replaceState(null, '', '#rules');
  await act(async () => root.render(<Dashboard />));
  expect(await listResumes()).toEqual([]);
  expect(host.textContent).toContain(t('rules.legacy'));
  const { meta } = await createResume('New');
  await act(async () => switchFromAnotherView(meta.id));
  expect(host.textContent).toContain(t('rules.empty'));
  const unassigned = [...host.querySelectorAll('button')].find(b => b.textContent?.includes(t('rules.unassigned')))!;
  act(() => unassigned.click());
  expect(host.textContent).toContain('tickets.test');
  expect(await loadMappings(meta.id)).toEqual([]);
});

it('links related matches across search results, resets selection and batches only displayed rows', async () => {
  const { meta } = await createResume('Events');
  await updateResume(meta.id, { basic: { name: 'Lin', location: 'York' } });
  await setActiveResumeId(meta.id);
  const shared: MatchingRule = { ...match, scope: 'similar', sourceId: 'basic.name' };
  const local: MatchingRule = { ...match, field: 'label:f', sourceId: 'basic.name' };
  await updateMappings(meta.id, [
    shared, { ...shared, site: 'https://shop.test' },
    { ...shared, site: 'https://other.test', sourceId: 'basic.location' }, local,
  ], []);
  window.history.replaceState(null, '', '#rules');
  await act(async () => root.render(<Dashboard />));
  const search = host.querySelector<HTMLInputElement>('input[type=search]')!;
  const checkbox = () => host.querySelector<HTMLInputElement>('main input[type=checkbox]')!;
  const count = () => host.querySelectorAll('tbody tr').length;
  const click = async (selector: string, key: string) => {
    const el = [...host.querySelectorAll<HTMLButtonElement>(selector)].find(b =>
      b.textContent === t(key) || (selector !== 'main button' && b.textContent?.startsWith(t(key))))!;
    await act(async () => el.click());
  };
  act(() => editInput(search, 'shop.test'));
  expect(count()).toBe(1);
  await click('tbody button', 'rules.duplicate');
  expect(count()).toBe(2);
  expect(host.textContent).toContain(t('rules.duplicateHint'));
  act(() => checkbox().click());
  expect(host.querySelectorAll('tbody input:checked')).toHaveLength(2);
  await click('button[aria-pressed]', 'rules.conflict');
  expect(count()).toBe(3);
  expect(host.textContent).toContain(t('rules.conflictHint'));
  expect(checkbox().checked).toBe(false);
  act(() => editInput(search, 'other.test'));
  act(() => checkbox().click());
  await click('main button', 'rules.disable');
  expect((await loadMappings(meta.id)).map(r => r.enabled !== false)).toEqual([true, true, false, true]);
  act(() => editInput(search, ''));
  expect(count()).toBe(0);
  await click('button[aria-pressed]', 'rules.disabled');
  act(() => checkbox().click());
  await click('main button', 'rules.enable');
  expect((await loadMappings(meta.id)).every(r => r.enabled !== false)).toBe(true);
  await click('button[aria-pressed]', 'rules.duplicate');
  act(() => checkbox().click());
  await click('main button', 'resume.delete');
  expect(host.querySelectorAll('[role=dialog] li')).toHaveLength(2);
  await click('[role=dialog] button', 'dialog.cancel');
  expect(await loadMappings(meta.id)).toHaveLength(4);
  await click('main button', 'resume.delete');
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>('[role=dialog] button')].at(-1)!.click());
  expect(await loadMappings(meta.id)).toEqual([
    expect.objectContaining({ site: 'https://other.test' }), local,
  ]);
});

it('offers a unique live source for a missing match and waits for explicit save', async () => {
  const { meta } = await createResume('Main');
  await updateResume(meta.id, { custom: [{ key: 'Billing contact', value: 'Sample' }] });
  await setActiveResumeId(meta.id);
  await updateMappings(meta.id, [match], []);
  window.history.replaceState(null, '', '#rules');
  await act(async () => root.render(<Dashboard />));
  act(() => host.querySelector<HTMLButtonElement>('tbody button[title="' + t('rules.invalidHint') + '"]')!.click());
  const suggestion = [...host.querySelectorAll<HTMLButtonElement>('[role=dialog] button')]
    .find(b => b.textContent?.includes(t('rules.suggestion')))!;
  act(() => suggestion.click());
  expect(host.querySelector<HTMLSelectElement>('[role=dialog] select')!.value).toBe('custom.billing contact');
  expect(await loadMappings(meta.id)).toEqual([match]);
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>('[role=dialog] button')].at(-1)!.click());
  expect(await loadMappings(meta.id)).toEqual([{ ...match, sourceId: 'custom.billing contact' }]);
  expect(host.querySelector('tbody')?.textContent).not.toContain(t('rules.invalid'));
});

it('previews proposed repairs without writing, applies checked changes and restores the last snapshot', async () => {
  const { meta } = await createResume('Main');
  await updateResume(meta.id, { basic: { name: 'Lin', location: 'York' } });
  await setActiveResumeId(meta.id);
  const initial: MatchingRule[] = [
    { ...match, sourceId: 'basic.name', scope: 'similar' },
    { ...match, sourceId: 'basic.location', scope: 'similar', site: 'https://two.test' },
    { ...match, field: 'label:f', label: t('basic.location') },
  ];
  await updateMappings(meta.id, initial, []);
  window.history.replaceState(null, '', '#rules');
  const mount = async () => act(async () => root.render(<Dashboard />));
  await mount();
  const press = async (key: string, n = 0) => {
    const el = [...host.querySelectorAll('button')].find(b => b.textContent === t(key, { n }))!;
    await act(async () => el.click());
  };
  await press('rules.repair');
  const dialog = () => host.querySelector<HTMLElement>('[role=dialog]')!;
  expect(dialog().querySelectorAll('li input:checked')).toHaveLength(2);
  act(() => dialog().querySelectorAll<HTMLInputElement>('li input')[1].click());
  expect(await loadMappings(meta.id)).toEqual(initial);
  await press('rules.apply', 1);
  expect(dialog()).toBeNull();
  expect(await loadMappings(meta.id)).toEqual([{ ...initial[0], scope: 'site' }, ...initial.slice(1)]);
  await act(async () => root.render(null));
  await mount();
  await press('rules.undo');
  expect(await loadMappings(meta.id)).toEqual(initial);
  await press('rules.repair');
  await updateResume(meta.id, { basic: { location: '' } });
  await press('rules.apply', 2);
  expect(dialog().querySelector('[role=alert]')?.textContent).toBe(t('rules.stale'));
  expect(await loadMappings(meta.id)).toEqual(initial);
});

it('requires confirmation for a merge and keeps the combined match searchable by either site', async () => {
  const { meta } = await createResume('Main');
  await setActiveResumeId(meta.id);
  const shared: MatchingRule = { ...match, scope: 'similar' };
  const rules = [shared, { ...shared, site: 'https://signup.test', label: 'Contact' }];
  await updateMappings(meta.id, rules, []);
  window.history.replaceState(null, '', '#rules');
  await act(async () => root.render(<Dashboard />));
  const press = async (key: string) => {
    const el = [...host.querySelectorAll('button')].find(b => b.textContent === t(key, { n: 1 }))!;
    await act(async () => el.click());
  };
  await press('rules.merge');
  await press('dialog.cancel');
  expect(await loadMappings(meta.id)).toEqual(rules);
  await press('rules.merge');
  await press('rules.apply');
  expect(await loadMappings(meta.id)).toHaveLength(1);
  const search = host.querySelector<HTMLInputElement>('input[type=search]')!;
  for (const term of ['tickets.test', 'signup.test', 'Billing']) {
    act(() => editInput(search, term));
    expect(host.querySelectorAll('tbody tr')).toHaveLength(1);
  }
  await press('rules.undo');
  expect(await loadMappings(meta.id)).toEqual(rules);
});

it('previews a version, reverses independent edits, and records both undo and restore', async () => {
  const { meta } = await createResume('Main');
  await updateResume(meta.id, { basic: { name: 'Private answer', location: 'Another answer' } });
  await setActiveResumeId(meta.id);
  const original = { ...match, sourceId: 'basic.name' };
  const changed = { ...original, sourceId: 'basic.location', scope: 'similar' as const };
  const other = { ...match, field: 'meta:13', label: 'Reference' };
  await updateMappings(meta.id, [original], []);
  await replaceMapping(meta.id, original, changed);
  await updateMappings(meta.id, [other], []);
  window.history.replaceState(null, '', '#rules');
  await act(async () => root.render(<Dashboard />));
  const press = async (key: string) => {
    const el = [...host.querySelectorAll('button')].find(b => b.textContent === t(key))!;
    await act(async () => el.click());
  };
  const dialog = () => host.querySelector<HTMLElement>('[role=dialog]')!;
  const select = (version: number) => act(() => {
    [...dialog().querySelectorAll<HTMLButtonElement>('aside button')].find(b => b.textContent?.startsWith('V' + version))!.click();
  });
  await press('history.title');
  select(2);
  const diff = dialog().querySelector('ol')!.textContent;
  for (const key of ['basic.name', 'basic.location', 'rules.site', 'rules.similar']) expect(diff).toContain(t(key));
  expect(diff).not.toContain('Private answer');
  await press('history.undoAction');
  expect(await loadMappings(meta.id)).toEqual([changed, other]);
  await press('history.back');
  await press('history.undoAction');
  await press('history.undoAction');
  expect(await loadMappings(meta.id)).toEqual([original, other]);
  select(2);
  expect(dialog().textContent).toContain(t('history.blocked'));
  await press('history.restoreAction');
  expect(dialog().textContent).toContain(t('history.removed'));
  expect(await loadMappings(meta.id)).toEqual([original, other]);
  await press('history.restoreAction');
  expect(await loadMappings(meta.id)).toEqual([changed]);
  expect((await loadMappingHistory(meta.id)).slice(-2)).toMatchObject([
    { action: 'undo', targetVersion: 2 }, { action: 'restore', targetVersion: 2 },
  ]);
  await press('history.undoAction');
  await updateMappings(meta.id, [other], []);
  await press('history.undoAction');
  expect(dialog().querySelector('[role=alert]')?.textContent).toBe(t('rules.stale'));
  expect(await loadMappings(meta.id)).toEqual([changed, other]);
});

it('keeps history accessible after the last unassigned rule was deleted', async () => {
  const { meta } = await createResume('Main');
  await setActiveResumeId(meta.id);
  await updateMappings(null, [match], []);
  await replaceMapping(null, match, null);
  window.history.replaceState(null, '', '#rules');
  await act(async () => root.render(<Dashboard />));
  const press = async (key: string) => {
    const el = [...host.querySelectorAll('button')].find(b => b.textContent?.startsWith(t(key)))!;
    await act(async () => el.click());
  };
  await press('rules.unassigned');
  await press('history.title');
  await press('history.undoAction');
  await press('history.undoAction');
  expect(await loadMappings(null)).toEqual([match]);
  expect(await loadMappings(meta.id)).toEqual([]);
});

it('filters history, compares two older snapshots and applies only a checked change against the latest', async () => {
  const { meta } = await createResume('Main');
  await setActiveResumeId(meta.id);
  const first = { ...match, sourceId: 'basic.name' };
  const other = { ...first, label: 'Reference', field: 'meta:12', peers: [] };
  const changed = { ...first, sourceId: 'basic.location' };
  const extra = { ...first, label: 'City', field: 'meta:33' };
  await updateMappings(meta.id, [first, other], []);
  await replaceMapping(meta.id, first, changed);
  await replaceMapping(meta.id, other, null);
  await updateMappings(meta.id, [extra], []);
  const versions = await loadMappingHistory(meta.id);
  window.history.replaceState(null, '', '#rules');
  await act(async () => root.render(<Dashboard />));
  const press = async (key: string) => {
    const button = [...host.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent) === t(key))!;
    await act(async () => button.click());
  };
  await press('history.title');
  const dialog = host.querySelector<HTMLElement>('[role=dialog]')!;
  const select = (key: string, value: string) => {
    const el = dialog.querySelector<HTMLSelectElement>('select[aria-label="' + t(key) + '"]')!;
    act(() => selectOption(el, value));
  };
  const input = dialog.querySelector<HTMLInputElement>('input[type=search]')!;
  act(() => editInput(input, 'Reference'));
  expect(dialog.querySelectorAll('aside button[aria-pressed]')).toHaveLength(2);
  select('history.action', 'edit');
  expect(dialog.textContent).toContain(t('history.noResults'));
  expect(dialog.querySelector('ol')).toBeNull();
  select('history.action', 'delete');
  expect(dialog.querySelectorAll('aside button[aria-pressed]')).toHaveLength(1);
  await press('history.compare');
  select('history.base', versions[1].id);
  expect(dialog.querySelector('ol')!.textContent).not.toContain('City');
  await press('history.swap');
  expect(dialog.querySelector('ol')!.textContent).toContain(t('history.added'));
  await press('history.pick');
  const choices = [...dialog.querySelectorAll('li')];
  expect(choices).toHaveLength(3);
  expect(dialog.querySelectorAll('input:checked')).toHaveLength(0);
  expect(choices.some(li => li.textContent?.includes('City'))).toBe(true);
  const checkbox = choices.find(li => li.textContent?.includes('Reference'))!.querySelector('input')!;
  act(() => checkbox.click());
  await press('history.preview');
  expect(dialog.querySelectorAll('li')).toHaveLength(1);
  expect(dialog.querySelector('li')!.textContent).toContain('Reference');
  expect(await loadMappingHistory(meta.id)).toEqual(versions);
  await press('history.pick');
  expect(dialog.querySelectorAll('li input:checked')).toHaveLength(1);
  await press('history.preview');
  await press('history.applySelected');
  expect(await loadMappings(meta.id)).toEqual([changed, other, extra]);
  expect((await loadMappingHistory(meta.id)).at(-1)).toMatchObject({ action: 'partial', targetVersion: 1 });
  expect(dialog.querySelector<HTMLInputElement>('input[type=search]')!.value).toBe('');
  await press('history.undoAction');
  await press('history.undoAction');
  expect(await loadMappings(meta.id)).toEqual([changed, extra]);
});

it('edits metadata without adding a rule version and finds it through favorite, tag and pin filters', async () => {
  const { meta } = await createResume('Main');
  await setActiveResumeId(meta.id);
  await updateMappings(meta.id, [match], []);
  window.history.replaceState(null, '', '#rules');
  await act(async () => root.render(<Dashboard />));
  const press = async (key: string) => {
    const button = [...host.querySelectorAll('button')].find(b => b.textContent === t(key))!;
    await act(async () => button.click());
  };
  const dialog = () => host.querySelector<HTMLElement>('[role=dialog]')!;
  const toggle = (key: string) => {
    const label = [...dialog().querySelectorAll('label')].find(l => l.textContent === t(key))!;
    act(() => label.querySelector('input')!.click());
  };
  await press('history.title');
  await press('history.annotate');
  const tags = dialog().querySelector<HTMLInputElement>('input[type=text]')!;
  act(() => editInput(tags, 'a'.repeat(25)));
  expect(dialog().textContent).toContain(t('history.tagError'));
  act(() => editInput(tags, 'Finance，Billing, billing'));
  toggle('history.favorite');
  toggle('history.pin');
  await press('history.save');
  const versions = await loadMappingHistory(meta.id);
  expect(versions).toHaveLength(2);
  expect(versions[1]).toMatchObject({ favorite: true, pinned: true, tags: ['Finance', 'Billing'], rules: [match] });
  toggle('history.favorites');
  toggle('history.pinned');
  expect(dialog().querySelectorAll('aside button[aria-pressed]')).toHaveLength(1);
  const tag = [...dialog().querySelectorAll('button')].find(b => b.textContent === '#Billing')!;
  act(() => tag.click());
  expect(tag.getAttribute('aria-pressed')).toBe('true');
  await press('history.annotate');
  toggle('history.pin');
  expect(dialog().textContent).toContain(t('history.unpinHint'));
  await press('dialog.cancel');
  expect(await loadMappingHistory(meta.id)).toEqual(versions);
});

it('manages multiple historical matches and keeps the cleanup preview stable when deselecting a row', async () => {
  const { meta } = await createResume('Main');
  await setActiveResumeId(meta.id);
  for (let i = 1; i <= 4; i++) {
    await updateMappings(meta.id, [{ ...match, field: 'label:' + i }], []);
  }
  const live = await loadMappings(meta.id);
  window.history.replaceState(null, '', '#rules');
  await act(async () => root.render(<Dashboard />));
  const press = async (key: string) => {
    const button = [...host.querySelectorAll('button')].find(b => b.textContent === t(key))!;
    await act(async () => button.click());
  };
  const dialog = () => host.querySelector<HTMLElement>('[role=dialog]')!;
  const boxes = () => [...dialog().querySelectorAll<HTMLInputElement>('li input')];
  await press('history.title');
  await press('history.batch');
  act(() => selectOption(dialog().querySelector('select')!, 'keep'));
  act(() => boxes()[1].click());
  act(() => boxes()[2].click());
  await press('history.apply');
  await press('history.cleanup');
  expect(boxes().map(box => box.disabled)).toEqual([true, true, true, false, false]);
  act(() => boxes()[3].click());
  act(() => boxes()[4].click());
  await press('history.cleanPreview');
  const keep = boxes()[1];
  act(() => keep.click());
  expect(boxes()[1]).toBe(keep);
  expect(keep.checked).toBe(false);
  expect(await loadMappingHistory(meta.id)).toHaveLength(5);
  await press('history.deleteSelected');
  expect((await loadMappingHistory(meta.id)).map(v => v.version)).toEqual([0, 2, 3, 4]);
  expect(await loadMappings(meta.id)).toEqual(live);
});
