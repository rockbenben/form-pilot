import type { Locale } from '@/lib/i18n';

/**
 * Suggested values for the fields that application sites render as a fixed
 * option list (性别/民族/政治面貌/求职状态/工作类型).
 *
 * These are *data* values, not interface text: a form on a Chinese site expects
 * 「群众」 whatever the UI language is set to, so the lists are keyed off the
 * locale's writing system rather than routed through the i18n dictionaries.
 * Nothing here constrains what can be stored — a `<datalist>` hints, it does
 * not restrict, and self-filled values are the point on forms we have never
 * seen. The matcher keys on the field's label, so the value never has to be one
 * of these for a fill to work.
 */
const ZH = {
  'basic.gender': ['男', '女'],
  'basic.ethnicity': ['汉族', '蒙古族', '回族', '藏族', '维吾尔族', '苗族', '壮族', '满族', '其他'],
  'basic.politicalStatus': ['群众', '共青团员', '中共党员', '民主党派', '无党派人士'],
  'basic.jobStatus': ['在职-考虑机会', '在职-暂不考虑', '离职-随时到岗', '应届生', '实习生'],
  'jobPref.jobType': ['全职', '兼职', '实习', '劳务派遣', '外包', '合同制'],
};

const EN = {
  'basic.gender': ['Male', 'Female', 'Prefer not to say'],
  'basic.ethnicity': ['Asian', 'Black', 'Hispanic or Latino', 'White', 'Two or more races'],
  'basic.politicalStatus': [],
  'basic.jobStatus': ['Actively looking', 'Not looking', 'Open to offers', 'New graduate'],
  'jobPref.jobType': ['Full-time', 'Part-time', 'Contract', 'Internship', 'Temporary', 'Freelance'],
};

const ZH_CODES = new Set<string>(['zh_CN', 'zh_TW']);

/** The suggestion list for one resume path in this locale, empty if none fits. */
export function enumSuggestions(path: keyof typeof ZH, locale: Locale): string[] {
  const table = ZH_CODES.has(locale) ? ZH : EN;
  return table[path];
}
