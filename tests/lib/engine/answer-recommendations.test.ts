import { afterEach, expect, it } from 'vitest';
import { correctedPeers, recommendAnswers, recommendedField } from '@/lib/engine/answer-recommendations';
import { mapFields } from '@/lib/engine/field-mappings';
import { prepareFill } from '@/lib/engine/orchestrator';
import { createEmptyResume } from '@/lib/storage/types';
import type { FormEntry, FormEntriesMap } from '@/lib/storage/candidate-store';
import type { PageMemoryEntry } from '@/lib/capture/types';

const url = 'https://source.test/signup';
const saved = (signature: string, label: string, value: string, kind: FormEntry['kind'] = 'text'): FormEntry => ({
  signature, label, kind, pinnedId: null,
  candidates: [{ value, id: signature + '-1', lastUrl: url, hitCount: 1, updatedAt: 1, createdAt: 1 }],
});
const memory = (entry: FormEntry): PageMemoryEntry => ({
  signature: entry.signature, value: entry.candidates[0].value, index: 0, updatedAt: 1, kind: entry.kind,
});
afterEach(() => { document.body.innerHTML = ''; });

it('reproduces live field signatures and sorted peers using aliases and the exact saved page', async () => {
  const entries = {
    a: saved('a', '发票抬头', 'Studio'),
    b: saved('b', '邮政编码', '100001'),
    c: saved('c', '饮食要求', '素食', 'textarea'),
  };
  const memories = { [url]: Object.values(entries).map(memory) };
  document.body.innerHTML = '<input aria-label="invoice title"><input aria-label="邮编"><textarea aria-label="饮食偏好"></textarea>';
  const plan = await prepareFill(document, createEmptyResume('p', 'P'), null);
  const { targets } = mapFields(plan, [], [], location.origin, 'p');
  const rows = recommendAnswers(entries, [], memories);
  expect(rows).toHaveLength(3);
  rows.forEach((row, i) => {
    const target = targets.get(i)!;
    expect(row).toMatchObject({ recommended: target.field, peers: target.peers, uncertain: false });
    expect(row.options[0].field).toBe(row.recommended);
  });
  expect(rows[0].options.some(o => o.label === '饮食要求')).toBe(false);
  memories[url][1].value = 'changed';
  expect(recommendAnswers(entries, [], memories).every(r => !r.peers.length)).toBe(true);
  memories[url][1].value = '100001';
  entries.b.candidates[0].lastUrl = url + '/different';
  expect(recommendAnswers(entries, [], memories).every(r => !r.peers.length)).toBe(true);
});

it('keeps competing answers for review without guessing a value, site or weak label', () => {
  const a = saved('a', 'Email', 'first');
  a.candidates.push({ ...a.candidates[0], id: 'other', value: 'second', lastUrl: '(manual)' });
  const b = saved('b', '备注', 'Meeting');
  const c = saved('c', 'City', '1', 'select');
  c.candidates[0].displayValue = 'Paris';
  const rows = recommendAnswers({ a, b, c }, [], {});
  expect(rows[0].candidates).toEqual([
    { id: 'a-1', value: 'first', site: 'https://source.test' },
    { id: 'other', value: 'second', site: '' },
  ]);
  expect(rows[0].uncertain).toBe(true);
  expect(rows[1].uncertain).toBe(true);
  expect(rows[2].candidates[0].value).toBe('Paris');
  expect(rows.every(row => !row.peers.length)).toBe(true);
});

it('excludes unsafe controls and linked originals, but allows an orphaned manual answer', () => {
  const entries: FormEntriesMap = {
    a: saved('a', '税号', 'ACME'),
    b: saved('b', '验证码', '1234'),
    c: saved('c', 'Agree', 'true', 'checkbox'),
    d: saved('d', 'Email', '  '),
    'manual:other': saved('manual:other', '街道地址', 'Road'),
    'manual:linked:x': { ...saved('manual:linked:x', '税号', 'ACME'), linkedSignature: 'a' },
  };
  const rules = [{ sourceId: 'form.manual:linked:x', site: 'https://source.test', scope: 'similar' as const,
    field: recommendedField('税号', 'text'), peers: [], label: '税号' }];
  expect(recommendAnswers(entries, rules, {}).map(row => row.signature)).toEqual(['manual:other']);
  expect(recommendAnswers(entries, [], {}).map(row => row.signature)).toEqual(['a', 'manual:other']);
  expect(recommendedField('信用卡 card number', 'text')).toBe('');
  expect(recommendedField('example@domain.test', 'text')).toBe('');
});

it('propagates a corrected label only among confirmed siblings from the same saved page', () => {
  const entries = {
    a: saved('a', '座椅偏好', '靠窗'),
    b: saved('b', '姓名', '张三'),
    c: saved('c', '邮箱', 'a@example.test'),
  };
  const rows = recommendAnswers(entries, [], { [url]: Object.values(entries).map(memory) });
  const email = rows[2].options.find(option => option.label === 'Email')!;
  const links = rows.map(row => ({ signature: row.signature, site: row.candidates[0].site, field: row.recommended }));
  links[2].field = email.field;
  const contexts = correctedPeers(rows, links);
  expect(contexts.get('a')).toEqual([rows[1].recommended, email.field].sort());
  expect(contexts.get('c')).toEqual(rows[2].peers);
  expect(correctedPeers(rows, links.slice(0, 2)).get('a')).toEqual(rows[0].peers);
});
