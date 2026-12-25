import type { PlatformAdapter, FieldMapping, InputType } from './types';
import { fillElement } from '@/lib/engine/heuristic/fillers';
import { detectInputType } from '@/lib/engine/heuristic/signals';
import { textWithoutControls } from '@/lib/engine/doc-index';

const MOKA_FIELD_MAP: Record<string, string> = {
  name: 'basic.name', 姓名: 'basic.name',
  mobile: 'basic.phone', 手机: 'basic.phone', phone: 'basic.phone',
  email: 'basic.email', 邮箱: 'basic.email',
  gender: 'basic.gender', 性别: 'basic.gender',
  birth: 'basic.birthday', 出生日期: 'basic.birthday',
  nation: 'basic.ethnicity', 民族: 'basic.ethnicity',
  political: 'basic.politicalStatus', 政治面貌: 'basic.politicalStatus',
  school_name: 'education.school', 学校: 'education.school',
  education: 'education.degree', 学历: 'education.degree',
  major: 'education.major', 专业: 'education.major',
  gpa: 'education.gpa', 绩点: 'education.gpa',
  company: 'work.company', 公司: 'work.company',
  job_title: 'work.title', 职位: 'work.title',
};

function mokaInputType(el: Element): InputType {
  const base = detectInputType(el);
  if (base !== 'text') return base;
  const cls = typeof el.className === 'string' ? el.className : '';
  return /custom[\s_-]?select|moka[\s_-]?select/i.test(cls) ? 'custom-select' : 'text';
}

function matchLabel(label: string): string | null {
  const lower = label.toLowerCase().trim();
  if (MOKA_FIELD_MAP[lower]) return MOKA_FIELD_MAP[lower];
  for (const [keyword, path] of Object.entries(MOKA_FIELD_MAP)) {
    if (lower.includes(keyword)) return path;
  }
  return null;
}

export const mokaAdapter: PlatformAdapter = {
  id: 'moka',
  version: '1.0.0',
  matchUrl: [/app\.mokahr\.com/i, /\.moka\.com/i],

  scan(doc: Document): FieldMapping[] {
    const containers = doc.querySelectorAll('[class*="form-item"], [class*="field-item"], .form-group');
    const mappings: FieldMapping[] = [];

    for (const container of containers) {
      const labelEl = container.querySelector('label');
      const label = (labelEl ? textWithoutControls(labelEl) : '')
        || container.querySelector('[class*="label"]')?.textContent?.trim()
        || '';
      if (!label) continue;

      const resumePath = matchLabel(label);
      if (!resumePath) continue;

      const input =
        container.querySelector('input, select, textarea')
        ?? container.querySelector('[class*="custom-select"], [class*="selector"]');
      if (!input) continue;

      mappings.push({
        element: input,
        resumePath,
        label,
        inputType: mokaInputType(input),
        confidence: 1.0,
        source: 'adapter',
      });
    }
    return mappings;
  },

  fill(element: Element, value: string, fieldType: InputType): Promise<boolean> {
    return fillElement(element, value, fieldType);
  },
};
