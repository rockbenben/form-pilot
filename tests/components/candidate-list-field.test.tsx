import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import CandidateListField from '@/components/popup/CandidateListField';
import { I18nContext } from '@/lib/i18n';
import type { FieldCandidate } from '@/lib/capture/candidate';

let host: HTMLDivElement;
let root: Root;

const t = (key: string, vars?: Record<string, string | number>) => {
  const table: Record<string, string> = {
    'profile.candidate.add': '新增',
    'profile.candidate.default': '默认',
    'profile.candidate.noCandidates': '未填写',
    'candidate.picker.delete': '删除候选',
    'resume.delete.confirm': '确定删除？',
    'resume.delete.confirmBtn': '删除',
    'dialog.cancel': '取消',
    'array.delete': '删除',
    'profile.candidate.labelPlaceholder': '标签',
    'profile.candidate.valuePlaceholder.phone': '手机号',
    'profile.candidate.save': '保存',
  };
  return table[key] ?? key;
};

const candidate = (id: string, value: string): FieldCandidate => ({
  id, value, label: '', hitCount: 0, createdAt: 0, updatedAt: 0, lastUrl: '',
});

function render(onDelete: (id: string) => void) {
  act(() => {
    root.render(
      React.createElement(
        I18nContext.Provider,
        { value: { locale: 'zh_CN', setLocale: () => {}, t } },
        React.createElement(CandidateListField, {
          label: '手机号',
          inputId: 'phone',
          inputMode: 'tel',
          candidates: [candidate('a', '13800000001'), candidate('b', '13800000002')],
          pinnedId: null,
          domainPrefs: {},
          valueInputPlaceholder: '手机号',
          onAdd: () => {},
          onUpdate: () => {},
          onDelete,
          onSetPin: () => {},
          onClearDomainPref: () => {},
        }),
      ),
    );
  });
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

describe('CandidateListField advanced entry', () => {
  it('moves the label and focus target from the add button to the new value', () => {
    render(() => {});
    const label = host.querySelector('label')!;
    const add = host.querySelector<HTMLButtonElement>('button#phone')!;
    expect(label.control).toBe(add);
    act(() => add.click());
    const [value, note] = host.querySelectorAll('input');
    expect(label.control).toBe(value);
    expect(value.inputMode).toBe('tel');
    expect(document.activeElement).toBe(value);
    expect(note.getAttribute('aria-label')).toBe('标签');
  });
});

describe('CandidateListField delete confirmation', () => {
  it('asks before deleting and keeps the candidate on cancel', () => {
    const deleted: string[] = [];
    render((id) => deleted.push(id));

    const trash = [...host.querySelectorAll<HTMLButtonElement>('button')]
      .filter((b) => b.title === '删除候选');
    expect(trash).toHaveLength(2);
    act(() => trash[0].click());

    expect(deleted).toEqual([]);
    expect(host.textContent).toContain('确定删除？');

    const cancel = [...host.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent.trim() === '取消');
    expect(cancel).toBeTruthy();
    act(() => cancel!.click());
    expect(deleted).toEqual([]);
    expect(host.textContent).not.toContain('确定删除？');
  });

  it('only deletes after the explicit confirm', () => {
    const deleted: string[] = [];
    render((id) => deleted.push(id));

    const trash = [...host.querySelectorAll<HTMLButtonElement>('button')]
      .filter((b) => b.title === '删除候选');
    act(() => trash[1].click());
    const confirm = [...host.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent.trim() === '删除');
    expect(confirm).toBeTruthy();
    act(() => confirm!.click());
    expect(deleted).toEqual(['b']);
  });
});

describe('CandidateListField empty-state quick input', () => {
  it('allows typing and saving directly when no candidates exist yet', () => {
    const added: Array<{ value: string; label: string }> = [];
    act(() => {
      root.render(
        React.createElement(
          I18nContext.Provider,
          { value: { locale: 'zh_CN', setLocale: () => {}, t } },
          React.createElement(CandidateListField, {
            label: '手机号',
            candidates: [],
            pinnedId: null,
            domainPrefs: {},
            valueInputPlaceholder: '手机号',
            onAdd: (value, label) => added.push({ value, label }),
            onUpdate: () => {},
            onDelete: () => {},
            onSetPin: () => {},
            onClearDomainPref: () => {},
          }),
        ),
      );
    });

    const input = host.querySelector<HTMLInputElement>('input[placeholder="手机号"]');
    expect(input).toBeTruthy();
    expect(host.querySelector('label')!.control).toBe(input);

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, '13912345678');
      input!.dispatchEvent(new Event('input', { bubbles: true }));
    });

    act(() => {
      input!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', isComposing: true }));
    });
    expect(added).toEqual([]);
    const saveBtn = [...host.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.trim() === '保存');
    expect(saveBtn).toBeTruthy();
    const mousedown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    act(() => {
      saveBtn!.dispatchEvent(mousedown);
      saveBtn!.click();
    });

    expect(mousedown.defaultPrevented).toBe(true);
    expect(added).toEqual([{ value: '13912345678', label: '' }]);
  });

  it('auto-saves typed value on blur when no candidates exist yet', () => {
    const added: Array<{ value: string; label: string }> = [];
    act(() => {
      root.render(
        React.createElement(
          I18nContext.Provider,
          { value: { locale: 'zh_CN', setLocale: () => {}, t } },
          React.createElement(CandidateListField, {
            label: '手机号',
            candidates: [],
            pinnedId: null,
            domainPrefs: {},
            valueInputPlaceholder: '手机号',
            onAdd: (value, label) => added.push({ value, label }),
            onUpdate: () => {},
            onDelete: () => {},
            onSetPin: () => {},
            onClearDomainPref: () => {},
          }),
        ),
      );
    });

    const input = host.querySelector<HTMLInputElement>('input[placeholder="手机号"]')!;
    act(() => {
      input.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, '13800138000');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      input.blur();
    });

    expect(added).toEqual([{ value: '13800138000', label: '' }]);
  });
});
