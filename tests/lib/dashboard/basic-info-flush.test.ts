import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import BasicInfoSection from '@/components/popup/sections/BasicInfo';
import { createResume, setActiveResumeId } from '@/lib/storage/resume-store';
import * as candidateStore from '@/lib/storage/candidate-store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function clickByText(container: HTMLElement, text: string, which = 0) {
  const btns = Array.from(container.querySelectorAll('button')).filter(
    (b) => b.textContent?.trim() === text,
  );
  const btn = btns[which];
  if (!btn) throw new Error(`button "${text}" [${which}] not found`);
  btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}

describe('BasicInfo — flush before candidate write (Bug 2 regression)', () => {
  beforeEach(async () => {
    await chrome.storage.local.clear();
  });

  it('awaits flushPendingSave before addProfileCandidate writes to storage', async () => {
    const resume = await createResume('R');
    await setActiveResumeId(resume.meta.id);

    const callLog: string[] = [];
    const origAdd = candidateStore.addProfileCandidate;
    const spy = vi.spyOn(candidateStore, 'addProfileCandidate').mockImplementation(async (...args) => {
      callLog.push('addProfileCandidate');
      return origAdd(...args);
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    let root: Root;

    const flushPendingSave = vi.fn(async (write: () => Promise<unknown>) => {
      callLog.push('flush');
      await write();
    });
    const refreshFromStorage = vi.fn(async () => {});
    const onChange = vi.fn();

    try {
      await act(async () => {
        root = createRoot(container);
        root.render(
          createElement(BasicInfoSection, {
            resumeId: resume.meta.id,
            data: resume.basic,
            onChange,
            flushPendingSave,
            refreshFromStorage,
          }),
        );
      });

      await act(async () => { clickByText(container, 'profile.candidate.add', 0); });
      const valueInput = container.querySelector<HTMLInputElement>(
        'input[placeholder="profile.candidate.valuePlaceholder.phone"]',
      );
      expect(valueInput).not.toBeNull();
      await act(async () => { setInputValue(valueInput!, '13800138000'); });
      await act(async () => { clickByText(container, 'profile.candidate.save', 0); });
      await act(async () => { await Promise.resolve(); });

      expect(flushPendingSave).toHaveBeenCalledTimes(1);
      expect(callLog.indexOf('flush')).toBeGreaterThanOrEqual(0);
      expect(callLog.indexOf('addProfileCandidate')).toBeGreaterThan(callLog.indexOf('flush'));
      expect(refreshFromStorage).toHaveBeenCalled();

      await act(async () => { root.unmount(); });
    } finally {
      spy.mockRestore();
      container.remove();
    }
  });

  it('does not throw on render when optional basic fields or socialLinks are undefined', async () => {
    const resume = await createResume('Partial');
    const partialBasic = {
      ...resume.basic,
      workStartDate: undefined,
      currentSalary: undefined,
      jobStatus: undefined,
      summary: undefined,
      socialLinks: undefined,
    } as unknown as typeof resume.basic;

    const container = document.createElement('div');
    document.body.appendChild(container);
    let root!: Root;
    try {
      await act(async () => {
        root = createRoot(container);
        root.render(
          createElement(BasicInfoSection, {
            resumeId: resume.meta.id,
            data: partialBasic,
            onChange: vi.fn(),
            flushPendingSave: vi.fn(async () => {}),
            refreshFromStorage: vi.fn(async () => {}),
          }),
        );
      });
      expect(container.querySelectorAll('input').length).toBeGreaterThan(0);
      await act(async () => { root.unmount(); });
    } finally {
      container.remove();
    }
  });
});
