/**
 * Cross-site semantic value matching for enums, salary ranges, and year-month dates.
 *
 * Chinese job boards (BOSS直聘, 猎聘, 智联招聘, 前程无忧 51job) label the exact same
 * concepts with mutually disjoint wording — e.g. 「群众」 vs 「普通公民」,
 * 「离职-随时到岗」 vs 「离职，正在找工作」 vs 「离职-周内到岗」, and
 * 「45k-60k」 vs 「最低 4.5万 / 最高 6万」. Centralising equivalence here lets a
 * single FormPilot profile fill all four boards cleanly without site-specific hacks.
 */

const ENUM_GROUPS: Record<string, readonly (readonly string[])[]> = {
  'basic.jobStatus': [
    ['离职-随时到岗', '离职，正在找工作', '离职-周内到岗', '随时到岗', '积极找工作', '离职', '已离职', 'actively looking', 'immediately available'],
    ['在职-考虑机会', '在职，看看新机会', '在职-观望机会', '考虑机会', '看看新机会', '观望机会', 'open to offers'],
    ['在职-月内到岗', '在职，急寻新工作', '月内到岗', '在职-急寻'],
    ['在职-暂不考虑', '在职，暂无跳槽打算', '暂不考虑', '暂无跳槽打算', 'not looking'],
    ['应届生', '在校-暂不考虑', '在校-考虑机会', '在校学生', 'new graduate'],
  ],
  'basic.politicalStatus': [
    ['群众', '普通公民', '普通群众'],
    ['共青团员', '团员', '中国共产主义青年团团员'],
    ['中共党员', '党员', '中共党员（含预备党员）', '中国共产党党员'],
    ['中共预备党员', '预备党员', '中共党员（含预备党员）'],
    ['民主党派', '民主党派人士'],
    ['无党派人士', '无党派民主人士'],
  ],
  'education.degree': [
    ['博士', '博士研究生', '博士后', 'phd', 'ph.d', 'doctor', 'doctorate'],
    ['硕士', '硕士研究生', '研究生', 'mba', 'emba', 'master'],
    ['本科', '大学本科', '统招本科', '全日制本科', '学士', 'bachelor'],
    ['大专', '专科', '高职', '大学专科', 'associate'],
    ['中专/中技', '中技/中专', '中专', '中技', '中职'],
    ['高中', '普通高中', 'high school'],
    ['初中及以下', '初中'],
  ],
  'basic.gender': [
    ['男', '男性', '先生', 'male', 'man', 'm'],
    ['女', '女性', '女士', 'female', 'woman', 'f'],
  ],
  'jobPreference.jobType': [
    ['全职', 'full-time', 'full time', 'fulltime'],
    ['兼职', 'part-time', 'part time', 'parttime'],
    ['实习', 'internship', 'intern'],
  ],
};

function normEnum(s: string): string {
  return s.toLowerCase().replace(/[\s\-_，,、·/()（）]+/g, '');
}

/**
 * Expand a stored resume value into ordered match candidates for `<select>`,
 * custom dropdowns, and radio groups. Always returns the original value first.
 */
export function expandValueCandidates(value: string, resumePath?: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return [];
  const out: string[] = [trimmed];
  const seen = new Set<string>([trimmed.toLowerCase()]);

  const groups = resumePath ? ENUM_GROUPS[resumePath] : undefined;
  if (!groups) return out;

  const targetNorm = normEnum(trimmed);
  for (const group of groups) {
    const matched = group.some((alias) => {
      const a = normEnum(alias);
      return a === targetNorm || (resumePath !== 'basic.gender' && a.length >= 2 && (targetNorm.includes(a) || a.includes(targetNorm)));
    });
    if (!matched) continue;
    for (const alias of group) {
      const low = alias.toLowerCase();
      if (!seen.has(low)) {
        seen.add(low);
        out.push(alias);
      }
    }
  }
  return out;
}

export interface ParsedSalaryRange {
  low: number;   // monthly CNY
  high: number;  // monthly CNY
  months?: number;
}

function toMonthlyCny(num: number, unit: string): number {
  const u = unit.toLowerCase();
  if (u === 'k' || u === '千') return Math.round(num * 1000);
  if (u === 'w' || u === '万') return Math.round(num * 10000);
  // Bare small numbers like "20-30" in Chinese job contexts mean thousands (k)
  return num > 0 && num < 500 ? Math.round(num * 1000) : Math.round(num);
}

/**
 * Parse common salary range formats into monthly CNY bounds:
 *   "45k-60k", "4.5万-6万", "20-30K", "15000-25000", "45k-60k*16", "4.5万-6万 × 16薪", "25k"
 */
export function parseSalaryRange(raw: string): ParsedSalaryRange | null {
  const s = raw.trim();
  if (!s) return null;

  let months: number | undefined;
  const monthsMatch = s.match(/(?:[*×xX·\s]|^)([12]\d)\s*(?:薪|个月|月)/);
  if (monthsMatch) {
    const m = parseInt(monthsMatch[1], 10);
    if (m >= 12 && m <= 24) months = m;
  }

  const body = monthsMatch ? s.slice(0, monthsMatch.index).trim() : s;
  const rangeRe = /(\d+(?:\.\d+)?)\s*([kKwW千万]?)\s*[-~～至到—–]\s*(\d+(?:\.\d+)?)\s*([kKwW千万]?)/;
  const rm = body.match(rangeRe);
  if (rm) {
    const n1 = parseFloat(rm[1]);
    const n2 = parseFloat(rm[3]);
    const u2 = rm[4] || rm[2];
    const u1 = rm[2] || u2;
    const low = toMonthlyCny(n1, u1);
    const high = toMonthlyCny(n2, u2);
    if (low > 0 && high >= low) return { low, high, months };
  }

  const singleRe = /(\d+(?:\.\d+)?)\s*([kKwW千万]?)/;
  const sm = body.match(singleRe);
  if (sm) {
    const val = toMonthlyCny(parseFloat(sm[1]), sm[2]);
    if (val > 0) return { low: val, high: val, months };
  }
  return null;
}

function fmtTrim(n: number): string {
  return Number.isInteger(n) ? String(n) : String(+n.toFixed(1));
}

/** Generate cross-site option label candidates for one monthly CNY salary bound. */
export function salaryBoundCandidates(amountCny: number, bound: 'low' | 'high'): string[] {
  if (!Number.isFinite(amountCny) || amountCny <= 0) return [];
  const k = fmtTrim(amountCny / 1000);
  const wan = fmtTrim(amountCny / 10000);
  const prefix = bound === 'low' ? '最低 ' : '最高 ';
  const list: string[] = [];
  if (amountCny >= 10000) {
    list.push(`${k}k`, `${wan}万`, `${prefix}${wan}万`, `${wan}w`, String(amountCny));
  } else {
    list.push(`${k}k`, `${k}千`, `${prefix}${k}千`, `${wan}万`, String(amountCny));
  }
  return Array.from(new Set(list));
}

export interface ParsedYearMonth {
  year: number;
  month: number; // 1-12
  isPresent?: boolean;
}

export function parseYearMonth(raw: string): ParsedYearMonth | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^(至今|present|now|current)$/i.test(s)) {
    return { year: 0, month: 0, isPresent: true };
  }
  const ym = s.match(/^(\d{4})[-./年](\d{1,2})(?:[-./日]\d{1,2})?/);
  if (ym) {
    const year = parseInt(ym[1], 10);
    const month = parseInt(ym[2], 10);
    if (year >= 1940 && year <= 2099 && month >= 1 && month <= 12) {
      return { year, month };
    }
  }
  const yOnly = s.match(/^(\d{4})年?$/);
  if (yOnly) {
    const year = parseInt(yOnly[1], 10);
    if (year >= 1940 && year <= 2099) return { year, month: 1 };
  }
  return null;
}
