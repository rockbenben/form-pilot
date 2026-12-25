import { describe, it, expect, beforeEach } from 'vitest';
import { orchestrateFill } from '@/lib/engine/orchestrator';
import type { Resume } from '@/lib/storage/types';
import { createEmptyResume } from '@/lib/storage/types';
import { computeSignatureFor } from '@/lib/capture/signature';
import type { PageMemoryEntry } from '@/lib/capture/types';
import type { FormEntriesMap } from '@/lib/storage/candidate-store';

function buildForm(fields: { label: string; name: string; type?: string }[]): HTMLFormElement {
  const form = document.createElement('form');
  for (const f of fields) {
    const div = document.createElement('div');
    div.innerHTML = `<label for="${f.name}">${f.label}</label><input id="${f.name}" name="${f.name}" type="${f.type ?? 'text'}">`;
    form.appendChild(div);
  }
  document.body.appendChild(form);
  return form;
}

describe('orchestrateFill', () => {
  const now = Date.now();
  const resume: Resume = {
    ...createEmptyResume('test', 'test'),
    basic: {
      ...createEmptyResume('', '').basic,
      name: '张三',
      email: [{ id: 'e1', value: 'z@test.com', label: '', hitCount: 0, createdAt: now, updatedAt: now, lastUrl: '' }],
      emailPinnedId: null,
      phone: [{ id: 'p1', value: '13812345678', label: '', hitCount: 0, createdAt: now, updatedAt: now, lastUrl: '' }],
      phonePinnedId: null,
    },
  };

  beforeEach(() => { document.body.innerHTML = ''; });

  it('fills recognized fields from resume data', async () => {
    const form = buildForm([
      { label: '姓名', name: 'name' },
      { label: '邮箱', name: 'email' },
    ]);
    const result = await orchestrateFill(document, resume, null);
    expect(result.filled).toBe(2);
    expect((form.querySelector('#name') as HTMLInputElement).value).toBe('张三');
    expect((form.querySelector('#email') as HTMLInputElement).value).toBe('z@test.com');
  });

  it('marks unrecognized fields', async () => {
    buildForm([{ label: '你最大的缺点是什么', name: 'weakness' }]);
    const result = await orchestrateFill(document, resume, null);
    expect(result.unrecognized).toBe(1);
    expect(result.items[0].status).toBe('unrecognized');
  });

  // A recognized field the profile has no value for is the single most common
  // "why didn't it fill?" case. Reporting it as `unrecognized` made a blank
  // profile look identical to a broken matcher, so the two must stay distinct.
  it('marks a recognized field with no profile value as empty, not unrecognized', async () => {
    buildForm([{ label: '毕业院校', name: 'school' }]);
    const result = await orchestrateFill(document, resume, null);
    expect(result.items[0].status).toBe('empty');
    expect(result.items[0].resumePath).toBe('education.school');
    expect(result.empty).toBe(1);
    expect(result.unrecognized).toBe(0);
  });

  it('separates the two failure kinds on one page', async () => {
    buildForm([
      { label: '姓名', name: 'name' },              // filled from the profile
      { label: '毕业院校', name: 'school' },         // recognized, profile empty
      { label: '你最大的缺点是什么', name: 'weakness' }, // not a resume field
    ]);
    const result = await orchestrateFill(document, resume, null);
    expect(result.filled).toBe(1);
    expect(result.empty).toBe(1);
    expect(result.unrecognized).toBe(1);
  });

  // A value the widget refused (read-only box, month-only birthday in a
  // full-date input) is still one of our fields. Reporting it as unrecognized
  // told the user it was "not resume information" while the box sat blank.
  it('marks a recognized field the widget refused as uncertain, not unrecognized', async () => {
    buildForm([{ label: '姓名', name: 'name' }]);
    const name = document.querySelector('#name') as HTMLInputElement;
    name.readOnly = true;
    const result = await orchestrateFill(document, resume, null);
    expect(result.items[0].resumePath).toBe('basic.name');
    expect(result.items[0].status).toBe('uncertain');
    expect(result.uncertain).toBe(1);
    expect(result.unrecognized).toBe(0);
  });

  it('reports every count as zero-or-more so the toolbar denominator is well defined', async () => {
    buildForm([{ label: '姓名', name: 'name' }]);
    const result = await orchestrateFill(document, resume, null);
    // filled + uncertain + empty is what the toolbar divides by; it must never
    // include `unrecognized`, which counts inputs that were never ours.
    expect(result.filled + result.uncertain + result.empty).toBe(1);
  });
});

describe('orchestrateFill with page memory', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  it('fills unrecognized fields from page memory as Phase 3', async () => {
    const resume: Resume = createEmptyResume('t', 't');
    document.body.innerHTML = `
      <label for="q">你最大的缺点</label>
      <input id="q" name="weakness" type="text">
    `;
    const q = document.getElementById('q')!;
    const entries: PageMemoryEntry[] = [
      { signature: computeSignatureFor(q), index: 0, kind: 'text', value: 'I overthink', updatedAt: 0 },
    ];
    const result = await orchestrateFill(document, resume, null, entries);
    expect((q as HTMLInputElement).value).toBe('I overthink');
    expect(result.items[0].source).toBe('memory');
    expect(result.items[0].status).toBe('filled');
    expect(result.items[0].confidence).toBe(1.0);
  });

  it('does not overwrite already-filled fields with memory', async () => {
    const resume: Resume = {
      ...createEmptyResume('t', 't'),
      basic: { ...createEmptyResume('', '').basic, name: '张三' },
    };
    document.body.innerHTML = `<label for="n">姓名</label><input id="n" name="name">`;
    const el = document.getElementById('n')!;
    const entries: PageMemoryEntry[] = [
      { signature: computeSignatureFor(el), index: 0, kind: 'text', value: '李四', updatedAt: 0 },
    ];
    const result = await orchestrateFill(document, resume, null, entries);
    expect((el as HTMLInputElement).value).toBe('张三');
    expect(result.items[0].source).toBe('heuristic');
  });

  it('does not overwrite draft-restored fields with memory (Phase 3 skip)', async () => {
    const resume: Resume = createEmptyResume('t', 't');
    document.body.innerHTML = `
      <label for="q">你最大的缺点</label>
      <input id="q" name="weakness" type="text" value="my draft answer">
    `;
    const q = document.getElementById('q') as HTMLInputElement;
    q.setAttribute('data-formpilot-restored', 'draft');
    const entries: PageMemoryEntry[] = [
      { signature: computeSignatureFor(q), index: 0, kind: 'text', value: 'memory answer', updatedAt: 0 },
    ];
    await orchestrateFill(document, resume, null, entries);
    expect(q.value).toBe('my draft answer');
  });

  it('fills unrecognized fields from Phase 4 form entries and emits formHits', async () => {
    const resume: Resume = createEmptyResume('t', 't');
    // Use a label that won't match heuristically so the field stays unrecognized
    document.body.innerHTML = `<label for="xyzabc">Random Field 12345</label><input id="xyzabc" name="xyzabc">`;
    const el = document.getElementById('xyzabc')!;
    const sig = computeSignatureFor(el);
    const entries: FormEntriesMap = {
      [sig]: {
        signature: sig,
        kind: 'text',
        label: 'Random Field 12345',
        pinnedId: null,
        candidates: [{
          id: 'c1',
          value: 'test@x.com',
          hitCount: 1,
          createdAt: 0,
          updatedAt: 0,
          lastUrl: '',
        }],
      },
    };
    const result = await orchestrateFill(document, resume, null, [], entries, {}, 'example.com');
    expect(result.filled).toBe(1);
    expect((el as HTMLInputElement).value).toBe('test@x.com');
    expect(result.formHits).toEqual([{ signature: sig, candidateId: 'c1' }]);
  });
});

describe('orchestrateFill with profile multi-candidate', () => {
  it('picks a phone candidate via domain pref and emits profileHits', async () => {
    document.body.innerHTML = `<label for="p">手机</label><input id="p" name="phone">`;
    const el = document.getElementById('p') as HTMLInputElement;

    const now = Date.now();
    const resume = createEmptyResume('r1', 'Test');
    resume.basic.phone = [
      { id: 'personal', value: '138xxxxxxxx', label: '个人', hitCount: 10, createdAt: now, updatedAt: now, lastUrl: '' },
      { id: 'work', value: '150xxxxxxxx', label: '工作', hitCount: 1, createdAt: now, updatedAt: now, lastUrl: '' },
    ];
    resume.basic.phonePinnedId = null;

    const profileDomainPrefs: Record<string, Record<string, string>> = {
      'basic.phone': { 'workday.com': 'work' },
    };

    const result = await orchestrateFill(
      document, resume, null, [], {}, {}, 'workday.com', profileDomainPrefs,
    );
    expect(el.value).toBe('150xxxxxxxx');
    expect(result.profileHits).toEqual([{ resumePath: 'basic.phone', candidateId: 'work' }]);
  });

  it('does NOT emit profileHits when fill fails (e.g. draft-gated field)', async () => {
    // A field flagged as draft-restored is skipped by the fill loop entirely.
    // Before the fix, onProfilePick fired during getValueFromResume regardless of
    // whether the fill executed — inflating hitCount for ghost fills.
    document.body.innerHTML = `<label for="p">手机</label><input id="p" name="phone" data-formpilot-restored="draft" value="draft val">`;

    const now = Date.now();
    const resume = createEmptyResume('r1', 'Test');
    resume.basic.phone = [
      { id: 'c1', value: '138xxxxxxxx', label: 'A', hitCount: 1, createdAt: now, updatedAt: now, lastUrl: '' },
      { id: 'c2', value: '150xxxxxxxx', label: 'B', hitCount: 1, createdAt: now, updatedAt: now, lastUrl: '' },
    ];
    resume.basic.phonePinnedId = null;

    const result = await orchestrateFill(document, resume, null, [], {}, {}, '', {});
    // The field was draft-gated — no fill, no hit.
    expect(result.profileHits).toBeUndefined();
  });
});

describe('orchestrateFill with user-defined custom fields', () => {
  beforeEach(() => { document.body.innerHTML = ''; });

  const customResume = (key: string, value: string): Resume => ({
    ...createEmptyResume('custom', 'custom'),
    basic: { ...createEmptyResume('', '').basic, name: '张三' },
    custom: [{ key, value }],
  });

  it('fills an unrecognized field whose label matches a custom key', async () => {
    buildForm([{ label: '是否有亲属在本公司任职', name: 'relative' }]);
    const el = document.querySelector('#relative') as HTMLInputElement;
    const result = await orchestrateFill(
      document, customResume('是否有亲属在本公司任职', '否'), null,
    );
    expect(el.value).toBe('否');
    expect(result.items[0].status).toBe('filled');
    expect(result.items[0].source).toBe('custom');
    expect(result.items[0].resumePath).toBe('custom.是否有亲属在本公司任职');
    expect(result.filled).toBe(1);
    expect(result.unrecognized).toBe(0);
  });

  it('does not let a custom key override a standard heuristic match', async () => {
    buildForm([{ label: '姓名', name: 'name' }]);
    const el = document.querySelector('#name') as HTMLInputElement;
    const result = await orchestrateFill(
      document, customResume('姓名', '自定义值'), null,
    );
    expect(el.value).toBe('张三');
    expect(result.items[0].source).toBe('heuristic');
  });

  it('checks a checkbox matched by a custom key', async () => {
    document.body.innerHTML = `
      <label for="travel">是否接受出差</label>
      <input id="travel" type="checkbox" value="on">
    `;
    const el = document.querySelector('#travel') as HTMLInputElement;
    const result = await orchestrateFill(
      document, customResume('是否接受出差', '是'), null,
    );
    expect(el.checked).toBe(true);
    expect(result.items[0].status).toBe('filled');
  });

  it('checks the right radio when a custom key matches the group heading', async () => {
    document.body.innerHTML = `
      <div>
        <span>是否接受出差</span>
        <label><input type="radio" name="travel" value="yes"> 是</label>
        <label><input type="radio" name="travel" value="no"> 否</label>
      </div>
    `;
    const yes = document.querySelector('input[value="yes"]') as HTMLInputElement;
    await orchestrateFill(document, customResume('是否接受出差', '是'), null);
    expect(yes.checked).toBe(true);
  });

  it('selects a custom option by text when the option value differs', async () => {
    document.body.innerHTML = `
      <label for="mode">到岗方式</label>
      <select id="mode">
        <option value="">请选择</option>
        <option value="onsite">现场</option>
        <option value="remote">远程</option>
      </select>
    `;
    const el = document.querySelector('#mode') as HTMLSelectElement;
    await orchestrateFill(document, customResume('到岗方式', '远程'), null);
    expect(el.value).toBe('remote');
  });

  it('fills a contenteditable custom answer', async () => {
    document.body.innerHTML = `
      <label for="note">特殊说明</label>
      <div id="note" contenteditable="true"></div>
    `;
    const el = document.querySelector('#note') as HTMLElement;
    await orchestrateFill(document, customResume('特殊说明', '可以出差'), null);
    expect(el.textContent).toBe('可以出差');
  });

  it('matches a label with a trailing question mark', async () => {
    document.body.innerHTML = `
      <label for="relative">是否有亲属在本公司任职？</label>
      <input id="relative" type="text">
    `;
    const el = document.querySelector('#relative') as HTMLInputElement;
    await orchestrateFill(document, customResume('是否有亲属在本公司任职', '否'), null);
    expect(el.value).toBe('否');
  });

  it('does not let page memory overwrite a successful custom fill', async () => {
    document.body.innerHTML = `<label for="q">是否有亲属在本公司任职？</label><input id="q" type="text">`;
    const el = document.querySelector('#q') as HTMLInputElement;
    const entries: PageMemoryEntry[] = [
      { signature: computeSignatureFor(el), index: 0, kind: 'text', value: '记忆值', updatedAt: 0 },
    ];
    await orchestrateFill(
      document, customResume('是否有亲属在本公司任职', '否'), null, entries,
    );
    expect(el.value).toBe('否');
  });

  it('skips a sensitive custom key by default and fills it when skip is off', async () => {
    buildForm([{ label: '身份证号', name: 'id' }]);
    const el = document.querySelector('#id') as HTMLInputElement;
    const resume = customResume('身份证号', '110101199001011234');

    const skipped = await orchestrateFill(document, resume, null);
    expect(el.value).toBe('');
    expect(skipped.unrecognized).toBe(1);

    const filled = await orchestrateFill(
      document, resume, null, [], {}, {}, '', {}, false,
    );
    expect(el.value).toBe('110101199001011234');
    expect(filled.filled).toBe(1);
  });
});
