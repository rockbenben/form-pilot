import { expect, it } from 'vitest';
import { summarizeFill } from '@/lib/ui/fill-review';

it('returns all review fields with original indices and no form values or DOM references', () => {
  const element = document.createElement('input');
  element.value = 'Private response';
  const field = { element, label: 'Name', resumePath: 'basic.name', confidence: 1, source: 'heuristic' } as const;
  const summary = summarizeFill({
    filled: 1, unrecognized: 1, uncertain: 7, empty: 1,
    items: [
      { ...field, status: 'filled' },
      ...Array.from({ length: 7 }, () => ({ ...field, status: 'uncertain' as const })),
      { ...field, status: 'unrecognized' },
      { ...field, status: 'empty', resumePath: 'work.company', label: 'Company' },
    ],
  });
  expect(summary.attentionItems.map((item) => item.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 9]);
  expect(summary.attentionItems.at(-1)).toEqual({
    index: 9, status: 'empty', resumePath: 'work.company', label: 'Company', canLocate: true,
  });
});
