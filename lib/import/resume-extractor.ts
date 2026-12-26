import { type Resume, createEmptyResume } from '@/lib/storage/types';

const LANGUAGE_SKILLS = [
  'JavaScript', 'TypeScript', 'Python', 'Java', 'C++', 'C#', 'Go', 'Rust',
  'Ruby', 'Swift', 'Kotlin', 'PHP', 'HTML', 'CSS', 'SQL', 'R', 'Scala',
  'Perl', 'Bash', 'Shell', 'Dart', 'Lua', 'MATLAB',
];

const FRAMEWORK_SKILLS = [
  'React', 'Vue', 'Angular', 'Node.js', 'Express', 'Next.js', 'Nuxt',
  'Django', 'Flask', 'FastAPI', 'Spring', 'Spring Boot', 'Laravel',
  'Rails', 'Svelte', 'jQuery', 'Redux', 'GraphQL', 'NestJS', 'Koa',
  'Tailwind', 'Bootstrap', 'Material UI', 'Ant Design',
];

const TOOL_SKILLS = [
  'Git', 'Docker', 'Kubernetes', 'Jenkins', 'GitHub', 'GitLab', 'Nginx',
  'MySQL', 'PostgreSQL', 'MongoDB', 'Redis', 'Elasticsearch', 'Kafka',
  'AWS', 'GCP', 'Azure', 'Linux', 'Webpack', 'Vite', 'Figma', 'Jira',
  'Postman', 'VS Code', 'IntelliJ', 'Xcode', 'Android Studio',
];

const EDU_SECTION_RE = /^(教育经历|教育背景|学历信息|education)[:：]?$/i;
const SECTION_END_RE = /工作经历|实习经历|项目经历|技能|自我评价|个人信息|证书|work\s*experience|skills|projects/i;

const KNOWN_SCHOOLS_RE =
  /[一-龥]{2,12}?(?:大学|学院|职业技术学校|职业技术学院|高等专科学校|专科学校|中学|高中|附中|党校|研究生院)|[A-Z][A-Za-z.'-]*(?:\s+(?:of|and|the))?(?:\s+[A-Z][A-Za-z.'-]*)*\s+(?:University|College|Institute|Academy|School)|University\s+of\s+[A-Z][A-Za-z.'-]*(?:\s+[A-Z][A-Za-z.'-]*)*/;

const DEGREE_RE = /博士|硕士|本科|大专|学士|PhD|Master|Bachelor|Associate/i;

export interface ExtractedResume {
  basic: {
    name: string;
    summary: string;
    nationality: string;
    email: string;
    phone: string;
    gender: string;
    birthday: string;
    location: string;
    ethnicity: string;
    politicalStatus: string;
    workStartDate: string;
    currentSalary: string;
    jobStatus: string;
    wechat: string;
  };
  education: Array<{
    school: string;
    degree: string;
    major: string;
    gpa: string;
    startDate: string;
    endDate: string;
  }>;
  work: Array<{
    company: string;
    title: string;
    startDate: string;
    endDate: string;
    description: string;
  }>;
  projects: Array<{
    name: string;
    role: string;
    startDate: string;
    endDate: string;
    description: string;
  }>;
  jobPreference: {
    positions: string[];
    salaryRange: string;
    cities: string[];
  };
  skills: {
    languages: string[];
    tools: string[];
  };
}

export function extractResumeFields(text: string): ExtractedResume {
  const lines = text.split(/\r\n?|\n/).map((line) => {
    const cells = line.split('\t').map((cell) => cell.trim());
    if (cells.length > 1 && LABEL_MAP.some(([pattern]) => pattern.test(cells[0]))) {
      for (let i = 0; i + 1 < cells.length; i += 2) {
        if (LABEL_MAP.some(([pattern]) => pattern.test(cells[i]))) cells[i] += ':';
      }
    }
    return cells.join(' ').replace(/\s+/g, ' ').trim();
  }).filter(Boolean);
  const labelled = extractLabelledFields(lines);
  const email = extractEmail(labelled.email) || extractEmail(text);
  const phone = extractPhone(labelled.phone, true) || extractPhone(text);
  const name = labelled.name || extractName(lines, email, phone);
  const education = extractEducation(lines);
  const { work, projects } = extractExperience(lines);
  const skills = extractSkills(text);

  return {
    basic: {
      name,
      nationality: labelled.nationality,
      summary: labelled.summary || sliceSections(lines, SUMMARY_SECTION_RE)[0]?.join('\n').slice(0, 2000) || '',
      email,
      phone,
      gender: labelled.gender || extractGenderFromHeader(lines),
      birthday: labelled.birthday ? extractBirthday(['出生 ' + labelled.birthday]) || labelled.birthday : extractBirthday(lines),
      location: labelled.location,
      ethnicity: labelled.ethnicity,
      politicalStatus: labelled.politicalStatus,
      workStartDate: labelled.workStartDate,
      currentSalary: labelled.currentSalary,
      jobStatus: labelled.jobStatus,
      wechat: labelled.wechat,
    },
    education,
    work,
    projects,
    jobPreference: {
      positions: splitMultiValue(labelled.positions),
      salaryRange: labelled.salaryRange,
      cities: splitMultiValue(labelled.cities),
    },
    skills,
  };
}

function extractEmail(text: string): string {
  return text.match(/[\w.+-]{1,64}@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? '';
}

function extractPhone(text: string, labelled = false): string {
  const international = text.match(/(?<!\d)\+\d(?:[ ().-]{0,3}\d){7,14}(?!\d)/);
  if (international) return international[0];
  const mobile = text.match(/(?<!\d)1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)/);
  if (mobile) return mobile[0];
  if (labelled && /^[\d() .-]+$/.test(text) && /^\d{7,15}$/.test(text.replace(/\D/g, ''))) return text;
  return text.match(/(?<!\d)\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?!\d)/)?.[0] ?? '';
}

const HEADER_KEYWORDS_RE = /简历|resume|cv|联系|教育|工作|技能|项目|自我|基本信息|个人|profile|education|experience|skills|projects|summary/i;

const CJK_NAME_HEAD = /^([一-龥]{2,4})(?=[\s|｜·・,，、/]|$)/;

const CJK_SECTION_HEADING =
  /^(优势亮点|个人优势|个人简介|个人信息|基本信息|自我评价|自我介绍|求职意向|求职期望|工作经历|工作经验|教育经历|教育背景|项目经历|项目经验|专业技能|技能证书|技能特长|联系方式|证书奖项|荣誉奖项|所获奖项|获奖情况|培训经历|语言能力|兴趣爱好|实习经历|校园经历)$/;

const NAME_SEARCH_LINES = 15;

function extractName(lines: string[], email: string, phone: string): string {
  if (!email && !phone && !lines.some((l) => HEADER_KEYWORDS_RE.test(l) || COMPANY_SUFFIX_RE.test(l))) return '';
  for (const line of lines.slice(0, NAME_SEARCH_LINES)) {
    if (WORK_SECTION_RE.test(line) || PROJECT_SECTION_RE.test(line) || EDU_SECTION_RE.test(line)) break;
    const token = line.match(CJK_NAME_HEAD)?.[1] ?? line.split(/[|｜·]/)[0].trim();
    if (HEADER_KEYWORDS_RE.test(token) || CJK_SECTION_HEADING.test(token) || namesAnOrganisation(token)) continue;
    if (/^[一-龥]{2,4}$/.test(token) || /^[A-Z][a-zA-Z'-]+(?: [A-Z][a-zA-Z'-]+){1,3}$/.test(token)) return token;
  }
  return '';
}

const SUMMARY_SECTION_RE = /^(个人简介|自我评价|自我介绍|个人优势|优势亮点|(?:professional )?summary|profile)[:：]?$/i;

const LABEL_MAP: Array<[RegExp, keyof LabelledFields]> = [
  [/^(姓名|名字|(?:full )?name)$/i, 'name'],
  [/^(电话|手机号码?|手机|联系电话|联系方式|phone|mobile|tel|cell)( number)?$/i, 'phone'],
  [/^(邮箱|电子邮箱|电子邮件|e-?mail)$/i, 'email'],
  [/^(国籍|nationality)$/i, 'nationality'],
  [SUMMARY_SECTION_RE, 'summary'],
  [/^(现居住地|现居地|现居|所在城市|所在地|居住地|居住城市|工作城市|城市|city|location)$/i, 'location'],
  [/^(性别|gender|sex)$/i, 'gender'],
  [/^(出生日期|出生年月|出生|生日|birthday|date of birth|dob)$/i, 'birthday'],
  [/^(民族)$/, 'ethnicity'],
  [/^(政治面貌)$/, 'politicalStatus'],
  [/^(求职意向|求职意向岗位|期望职位|期望岗位|意向岗位|意向职位|目标职位|应聘职位|期望从事职业)$/, 'positions'],
  [/^(期望薪资|期望月薪|期望年薪|薪资要求|目标薪资|薪资期望)$/, 'salaryRange'],
  [/^(期望城市|期望工作地区|期望工作城市|期望地区|意向城市|期望地点)$/, 'cities'],
  [/^(参加工作时间|参加工作年月|首次工作时间|开始工作时间)$/, 'workStartDate'],
  [/^(当前薪资|目前薪资|现薪资|当前月薪|目前月薪|税前月薪|目前年薪|当前年薪)$/, 'currentSalary'],
  [/^(目前状态|求职状态|工作状态|在职状态|求职情况)$/, 'jobStatus'],
  [/^(微信|微信号|weixin|wechat)$/i, 'wechat'],
];

interface LabelledFields {
  name: string;
  nationality: string;
  summary: string;
  phone: string;
  email: string;
  location: string;
  gender: string;
  birthday: string;
  ethnicity: string;
  politicalStatus: string;
  positions: string;
  salaryRange: string;
  cities: string;
  workStartDate: string;
  currentSalary: string;
  jobStatus: string;
  wechat: string;
}

function extractLabelledFields(lines: string[]): LabelledFields {
  const out: LabelledFields = {
    name: '', nationality: '', summary: '', phone: '', email: '',
    location: '', gender: '', birthday: '', ethnicity: '',
    politicalStatus: '', positions: '', salaryRange: '', cities: '',
    workStartDate: '', currentSalary: '', jobStatus: '', wechat: '',
  };

  for (let i = 0; i < lines.length; i++) {
    const segments = lines[i].split(/[|｜·・]| (?=(?:date of birth|mobile number|phone number|[^：:\s]{1,15}) ?[：:])/iu);
    for (const segment of segments) {
      const m = segment.match(/^\s*([^：:]{1,20})\s*[：:]\s*(.*)$/);
      if (!m) continue;
      const [, rawLabel, rawValue] = m;
      const label = rawLabel.trim();
      const entry = LABEL_MAP.find(([re]) => re.test(label));
      if (!entry) continue;
      const key = entry[1];
      if (out[key]) continue;

      let value = rawValue.trim();
      if (!value && key !== 'summary' && segments.length === 1 && i + 1 < lines.length) {
        const next = lines[i + 1].trim();
        if (next && !/[：:]/.test(next) && next.length <= 40) value = next;
      }
      if (value && (key === 'summary' || value.length <= 120)) out[key] = value.slice(0, 2000);
    }
  }

  return out;
}

function splitMultiValue(raw: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[、,，;；/\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);
}

function extractGenderFromHeader(lines: string[]): string {
  for (const line of lines.slice(0, NAME_SEARCH_LINES)) {
    const m = line.match(/(?:^|[\s|｜·・,，(（])([男女])(?=[\s|｜·・,，)）]|$)/);
    if (m) return m[1];
  }
  return '';
}

const DATE_YM_RE = /((?:19|20)\d{2})\s*[年./-]\s*(\d{1,2})(?:\s*[月./-]\s*(\d{1,2}))?/;

function extractBirthday(lines: string[]): string {
  for (const line of lines.slice(0, NAME_SEARCH_LINES)) {
    if (!/出生|生日|岁\s*[（(]/.test(line)) continue;
    const m = line.match(DATE_YM_RE);
    if (!m) continue;
    const [, y, mo, d] = m;
    const ym = `${y}-${mo.padStart(2, '0')}`;
    return d ? `${ym}-${d.padStart(2, '0')}` : ym;
  }
  return '';
}

const WORK_SECTION_RE = /^(工作经历|工作经验|职业经历|工作履历|实习经历|(?:work |professional )?experience|employment history)[:：]?$/i;
const PROJECT_SECTION_RE = /^(项目经历|项目经验|项目|projects?)[:：]?$/i;
const OTHER_SECTION_RE =
  /^(教育经历|教育背景|专业技能|技能证书|技能特长|自我评价|自我介绍|个人优势|优势亮点|求职意向|求职期望|荣誉奖项|证书奖项|获奖情况|培训经历|语言能力|兴趣爱好|个人信息|基本信息|联系方式|education|skills|技能|summary|profile|个人简介)(?:[:：].*)?$/i;

const DATE_RANGE_RE =
  /((?:19|20)\d{2}\s*[年./-]\s*\d{1,2})\s*(?:月)?\s*[-–—~至到]+\s*((?:19|20)\d{2}\s*[年./-]\s*\d{1,2}\s*月?|至今|now|present|current)/i;

const COMPANY_SUFFIX_RE =
  /(有限公司|股份有限公司|集团|公司|科技|传媒|网络|信息|软件|银行|证券|研究院|研究所|事务所|工作室|中心|学校|医院|大学|\b(?:Inc|Corp|LLC|Ltd|Corporation)\.?)/;

interface ParsedEntry {
  org: string;
  role: string;
  startDate: string;
  endDate: string;
  description: string;
}

function isAttrLine(line: string | undefined): boolean {
  if (!line) return false;
  const t = line.trim();
  if (t.length < 2 || t.length > 100) return false;
  if (/^[-–—•·*>]/.test(t)) return false;          // bullet
  if (/[。！？；.!?]$/.test(t)) return false;           // sentence
  if (/[:：]\s*$/.test(t)) return false;            // 「工作描述：」 / 「内容:」
  return true;
}

function isDateOnly(line: string | undefined): boolean {
  if (!line) return false;
  const m = line.match(DATE_RANGE_RE);
  if (!m) return false;
  return line.replace(m[0], '').replace(/[\s|｜·・,，-]/g, '').length <= 2;
}

const ORG_TAIL_RE = new RegExp(`(?:${COMPANY_SUFFIX_RE.source})$`);

function namesAnOrganisation(text: string): boolean {
  return text.split(/\s+/).some((tok) => ORG_TAIL_RE.test(tok));
}

function splitInlineHeader(line: string): { org: string; rest: string } {
  const cleaned = line
    .replace(DATE_RANGE_RE, ' ')
    .replace(/[|｜·・]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const columns = line.replace(DATE_RANGE_RE, '').split(/[|｜]/).map((s) => s.trim()).filter(Boolean);
  if (columns.length === 2) return { org: columns[0], rest: columns[1] };
  const parts = cleaned.split(' ').filter(Boolean);
  const i = parts.findIndex((p) => ORG_TAIL_RE.test(p));
  if (i >= 0) return { org: parts.slice(0, i + 1).join(' '), rest: parts.slice(i + 1).join(' ') };
  return { org: cleaned, rest: '' };
}

function parseEntries(lines: string[]): ParsedEntry[] {
  const attr = lines.map(isAttrLine);
  const whole = lines.map((l, i) => attr[i] && namesAnOrganisation(l) && DATE_RANGE_RE.test(l));

  const opens = lines.map(
    (l, i) => attr[i] && !isDateOnly(l) && !CJK_SECTION_HEADING.test(l.trim()),
  );

  const starts: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!opens[i]) continue;
    if (whole[i] || !opens[i - 1]) starts.push(i);
  }

  const spanStart = starts.map((start, k) => {
    const floor = k === 0 ? -1 : starts[k - 1];
    let from = start;
    while (from - 1 > floor && isDateOnly(lines[from - 1])) from--;
    return from;
  });

  return starts
    .map((start, k) => {
      const to = k + 1 < starts.length ? spanStart[k + 1] : lines.length;

      const named: string[] = [];
      let h = start;
      while (h < to && attr[h] && !isDateOnly(lines[h]) && (h === start || !whole[h])) {
        named.push(lines[h].trim());
        h++;
      }
      const body = lines.slice(h, to);

      const dated = lines.slice(spanStart[k], to).find((l) => DATE_RANGE_RE.test(l));
      const m = dated?.match(DATE_RANGE_RE);

      const head = splitInlineHeader(named[0] ?? '');
      const role = head.rest || named.slice(1).find((l) => !DATE_RANGE_RE.test(l) && !namesAnOrganisation(l)) || '';
      const description = [...named.slice(1).filter((line) => line !== role), ...body]
        .filter((line) => !isDateOnly(line));

      return {
        org: head.org.slice(0, 60),
        role: role.slice(0, 60),
        startDate: m ? normaliseDate(m[1]) : '',
        endDate: m ? normaliseDate(m[2]) : '',
        description: description.join('\n').trim().slice(0, 2000),
      };
    })
    .filter((e) => e.org.length >= 2)
    .filter((e) => e.description || e.startDate || namesAnOrganisation(e.org))
    .slice(0, 10);
}

function sliceSections(lines: string[], match: RegExp): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!match.test(lines[i])) continue;
    const body: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      if (SUMMARY_SECTION_RE.test(lines[j]) || OTHER_SECTION_RE.test(lines[j]) || WORK_SECTION_RE.test(lines[j]) || PROJECT_SECTION_RE.test(lines[j])) break;
      body.push(lines[j]);
    }
    if (body.length) out.push(body);
  }
  return out;
}

function extractExperience(lines: string[]): {
  work: ExtractedResume['work'];
  projects: ExtractedResume['projects'];
} {
  const fromWork = sliceSections(lines, WORK_SECTION_RE).flatMap(parseEntries);
  const fromProjects = sliceSections(lines, PROJECT_SECTION_RE).flatMap(parseEntries);

  const projectEntries = new Set(fromProjects);
  const pool = [...fromWork, ...fromProjects];
  if (!pool.length) pool.push(...parseEntries(lines).filter((e) => namesAnOrganisation(e.org)));

  const seen = new Set<string>();
  const work: ExtractedResume['work'] = [];
  const projects: ExtractedResume['projects'] = [];

  for (const e of pool) {
    if (!e.org) continue;
    const key = `${e.org}|${e.startDate}|${e.role}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (KNOWN_SCHOOLS_RE.test(e.org)) continue;

    if (namesAnOrganisation(e.org) || (!projectEntries.has(e) && /^[A-Z]/.test(e.org) && e.role)) {
      work.push({
        company: e.org, title: e.role,
        startDate: e.startDate, endDate: e.endDate, description: e.description,
      });
    } else if (projectEntries.has(e)) {
      projects.push({
        name: e.org, role: e.role,
        startDate: e.startDate, endDate: e.endDate, description: e.description,
      });
    }
  }

  return { work, projects };
}

function extractEducation(lines: string[]) {
  let eduStart = -1;
  let eduEnd = lines.length;

  for (let i = 0; i < lines.length; i++) {
    if (eduStart === -1 && EDU_SECTION_RE.test(lines[i])) {
      eduStart = i + 1;
    } else if (eduStart !== -1 && SECTION_END_RE.test(lines[i])) {
      eduEnd = i;
      break;
    }
  }

  const eduLines = eduStart === -1 ? lines : lines.slice(eduStart, eduEnd);
  return parseEducationLines(eduLines);
}

function parseEducationLines(lines: string[]) {
  const entries: ExtractedResume['education'] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const schoolMatch = line.slice(0, 300).match(KNOWN_SCHOOLS_RE);
    const hasDegree = DEGREE_RE.test(line);

    if (!schoolMatch && !hasDegree) continue;

    const school = schoolMatch ? schoolMatch[0] : '';

    const degreeMatch = line.match(DEGREE_RE);
    const degree = degreeMatch ? degreeMatch[0] : '';

    const major = school ? line.slice(line.indexOf(school) + school.length)
      .replace(DATE_RANGE_RE, '').replace(/\b(?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2}\b/, '')
      .replace(DEGREE_RE, '').replace(/GPA.*/i, '')
      .replace(/[|｜]/g, ' ').trim().replace(/^of |^in /i, '').slice(0, 100) : '';
    const dateMatch = line.match(DATE_RANGE_RE);
    const startDate = dateMatch ? normaliseDate(dateMatch[1]) : '';
    const endDate = dateMatch ? normaliseDate(dateMatch[2]) : '';
    let gpa = '';
    const gpaMatch = (line + (lines[i + 1] ?? '')).match(/GPA[\s:：]+(\d+\.?\d*\/\d+\.?\d*|\d+\.?\d*)/i);
    if (gpaMatch) gpa = gpaMatch[1];

    entries.push({ school, degree, major, gpa, startDate, endDate });
    if (entries.length >= 25) break;
  }

  return entries;
}

function normaliseDate(raw: string): string {
  if (/至今|now|present|current/i.test(raw)) return 'present';
  return raw.replace(/[\s月]/g, '').replace(/[./年]/g, '-').replace(/-(\d)$/, '-0$1');
}

function extractSkills(text: string) {
  const languages: string[] = [];
  const tools: string[] = [];

  for (const skill of LANGUAGE_SKILLS) {
    if (new RegExp(`\\b${escapeRegex(skill)}(?!\\w)`, 'i').test(text)) {
      languages.push(skill);
    }
  }
  for (const skill of [...FRAMEWORK_SKILLS, ...TOOL_SKILLS]) {
    if (new RegExp(`\\b${escapeRegex(skill)}(?!\\w)`, 'i').test(text)) {
      tools.push(skill);
    }
  }

  return { languages, tools };
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function toResume(extracted: ExtractedResume, id: string, resumeName: string): Resume {
  const base = createEmptyResume(id, resumeName);
  const { phone, email, wechat, ...basic } = extracted.basic;
  const candidate = (value: string) => value ? [{
    id: crypto.randomUUID(), value, label: '', hitCount: 0,
    createdAt: base.meta.createdAt, updatedAt: base.meta.updatedAt, lastUrl: '(imported)',
  }] : [];

  return {
    ...base,
    basic: {
      ...base.basic,
      ...basic,
      phone: candidate(phone),
      email: candidate(email),
      socialLinks: wechat ? { wechat } : {},
    },
    education: extracted.education.map((e) => ({
      ...e, schoolEn: '', majorEn: '', gpaScale: '', honors: [],
    })),
    work: extracted.work.map((w) => ({
      ...w, companyEn: '', titleEn: '', department: '', location: '',
    })),
    projects: extracted.projects.map((p) => ({ ...p, techStack: [], link: '' })),
    skills: { ...base.skills, ...extracted.skills },
    jobPreference: {
      ...base.jobPreference,
      positions: extracted.jobPreference.positions,
      salaryRange: extracted.jobPreference.salaryRange,
    },
  };
}
