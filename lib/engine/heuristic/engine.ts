import type { FieldMapping } from '@/lib/engine/adapters/types';
import { indexDocument, isCustomSelectSelection, OTHER_PERSON, type DocumentIndex } from '@/lib/engine/doc-index';
import { extractSignals, normaliseLabel, type ElementSignals } from './signals';
import { PATTERNS } from './patterns';

// ─── Compiled Pattern Engine ──────────────────────────────────────────────────

interface CompiledEntry {
  path: string;
  ci: RegExp | null;
  cs: RegExp | null;
}

const COMPILED_ENTRIES: CompiledEntry[] = Object.entries(PATTERNS).map(([path, regexes]) => {
  const ci = regexes.filter((r) => r.flags.includes('i')).map((r) => r.source);
  const cs = regexes.filter((r) => !r.flags.includes('i')).map((r) => r.source);
  return {
    path,
    ci: ci.length ? new RegExp(ci.join('|'), 'i') : null,
    cs: cs.length ? new RegExp(cs.join('|')) : null,
  };
});

const GATE_CI = new RegExp(COMPILED_ENTRIES.filter((e) => e.ci).map((e) => e.ci!.source).join('|'), 'i');
const GATE_CS = new RegExp(COMPILED_ENTRIES.filter((e) => e.cs).map((e) => e.cs!.source).join('|'));
const MATCH_CACHE = new Map<string, string | null>();
const MAX_CACHE_SIZE = 2000;

function matchSignalFirst(value: string): string | null {
  const cached = MATCH_CACHE.get(value);
  if (cached !== undefined) return cached;

  const hitCi = GATE_CI.test(value);
  const hitCs = GATE_CS.test(value);
  let matched: string | null = null;
  if (hitCi || hitCs) {
    for (let i = 0; i < COMPILED_ENTRIES.length; i++) {
      const e = COMPILED_ENTRIES[i];
      if ((hitCi && e.ci?.test(value)) || (hitCs && e.cs?.test(value))) {
        matched = e.path;
        break;
      }
    }
  }
  if (MATCH_CACHE.size >= MAX_CACHE_SIZE) MATCH_CACHE.clear();
  MATCH_CACHE.set(value, matched);
  return matched;
}

// ─── Guards & Date-Range Rules ────────────────────────────────────────────────

const CONTROL_WORDING_RE =
  /显示为|设为|是否|有无|保密|隐藏|屏蔽|不公开|仅对|公开范围|同意|已阅读|接收.*(通知|推送)|订阅|记住我|自动登录|^(本段|该段|此段|本条|该条|本经历|该经历)/;

const SEARCH_BOX_RE = /^\s*搜索[^、，,]*[、，,]/;
const AUX_SUBFIELD_RE = /月数|SalaryMonths|months?$/i;

const AUTOCOMPLETE = new Map([
  ['name', 'basic.name'], ['email', 'basic.email'], ['tel', 'basic.phone'],
  ['bday', 'basic.birthday'], ['sex', 'basic.gender'], ['address-level2', 'basic.location'],
  ['organization', 'work.company'], ['organization-title', 'work.title'],
]);

const INCOMPATIBLE = [
  OTHER_PERSON,
  /用户[名帳账]|登录名|昵称|曾用名|网名|拼音|^(?:姓|名)$|\b(?:user ?name|login|nickname|(?:first|last|given|family|middle) name)\b/i,
  /验证码|校验码|动态码|分机|区号|国家代码|邮编|邮政编码|座机|传真|\b(?:otp|pin|verification code|extension|area code|country code|fax|postal code|zip code)\b/i,
  /(?:公司|单位|企业|学校|开票|邮寄|收货|收件|送货|详细|街道|通讯|家庭|居住|联系)地址|(?:street|company|mailing|shipping|billing|home|school|office) address|address line/i,
  /(?:公司|单位|企业)(?:电话|手机|邮箱|税号|网址|网站)|(?:company|organization) (?:phone|email|website|number|id)\b/i,
  /(?:公司|企业|单位)(?:纳税|税务|编码|编号|代码)|\b(?:billing|invoice|receipt|event|order|message) (?:title|description|summary|name)\b/i,
  /^(?:salutation|称谓|尊称)$|(?:会议|活动|考试|出发|目的地|举办|出生)城市|(?:event|venue|birth|destination) (?:city|location)/i,
  /手机型号|手机品牌|邮箱后缀|邮件主题|邮箱类型|phone (?:model|brand|type)|email (?:subject|provider|type)/i,
];

function words(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
}

function incompatible(value: string): boolean {
  const text = words(value);
  return INCOMPATIBLE.some((rule) => rule.test(text));
}

const DATE_GROUP: Array<[RegExp, string]> = [
  [/在职时间|任职时间|任职期间|工作起止/, 'work'],
  [/项目时间|项目起止|项目开始时间/, 'projects'],
  [/在校时间|就读时间|教育时间|学习时间|时间段/, 'education'],
];

const RANGE_START = /入职时间|入学时间|开始时间|起始时间|开始日期|起始日期|选择开始|from/i;
const RANGE_END = /离职时间|毕业时间|结束时间|终止时间|结束日期|选择结束|至今|to$/i;

function resolveDateRange(signals: ElementSignals): string | null {
  const groupText =
    (signals.labelText && DATE_GROUP.some(([re]) => re.test(signals.labelText!)) ? signals.labelText : null)
    ?? (signals.ariaLabel && DATE_GROUP.some(([re]) => re.test(signals.ariaLabel!)) ? signals.ariaLabel : null)
    ?? (signals.title && DATE_GROUP.some(([re]) => re.test(signals.title!)) ? signals.title : null);
  if (!groupText) return null;

  const entity = DATE_GROUP.find(([re]) => re.test(groupText))![1];
  if (signals.inputType === 'checkbox' || signals.inputType === 'radio') return null;

  const endText =
    (signals.placeholder && (RANGE_END.test(signals.placeholder) || RANGE_START.test(signals.placeholder)) ? signals.placeholder : null)
    ?? (signals.title && (RANGE_END.test(signals.title) || RANGE_START.test(signals.title)) ? signals.title : null)
    ?? (signals.ariaLabel && (RANGE_END.test(signals.ariaLabel) || RANGE_START.test(signals.ariaLabel)) ? signals.ariaLabel : null);

  if (!endText) return `${entity}.${signals.afterRangeSep ? 'endDate' : 'startDate'}`;
  return `${entity}.${RANGE_END.test(endText) ? 'endDate' : 'startDate'}`;
}

export function matchFieldFromSignals(element: Element, signals: ElementSignals): FieldMapping | null {
  // Resume schema has no boolean fields; checkboxes on job boards are privacy/scope
  // toggles or per-tag chips (e.g. 至今 / 对该公司屏蔽 / 拥有技能: AIGC). Leave them
  // unrecognized so heuristic fill never toggles them while draft/memory still works.
  if (signals.inputType === 'checkbox' || element.matches('input[type="password"], input[type="search"]:not([role="combobox"])')) return null;
  const token = element.getAttribute('autocomplete')?.toLowerCase().trim().split(/\s+/).at(-1);
  if (token && /^(?:cc-.+|tel-.+|.*-password|one-time-code|username|nickname|given-name|family-name|additional-name|street-address|address-line\d|postal-code|bday-.+)$/.test(token)) return null;
  if ([signals.labelText, signals.ariaLabel, signals.placeholder, signals.nameAttr, signals.idAttr]
    .some((value) => value && incompatible(value))) return null;

  for (const v of [signals.idAttr, signals.nameAttr, signals.placeholder]) {
    if (v && AUX_SUBFIELD_RE.test(v)) return null;
  }

  for (const v of [signals.labelText, signals.ariaLabel, signals.title]) {
    if (v && (CONTROL_WORDING_RE.test(v) || SEARCH_BOX_RE.test(v))) return null;
  }

  if (signals.placeholder && SEARCH_BOX_RE.test(signals.placeholder)) return null;
  if (
    signals.placeholder
    && signals.inputType === 'radio'
    && CONTROL_WORDING_RE.test(signals.placeholder)
  ) return null;

  const hasGroupLabel =
    (signals.labelText && DATE_GROUP.some(([re]) => re.test(signals.labelText!)))
    || (signals.ariaLabel && DATE_GROUP.some(([re]) => re.test(signals.ariaLabel!)))
    || (signals.title && DATE_GROUP.some(([re]) => re.test(signals.title!)));

  if (hasGroupLabel) {
    const path = resolveDateRange(signals);
    if (!path) return null;
    return {
      element,
      resumePath: path,
      label: signals.labelText ?? signals.placeholder ?? path,
      inputType: signals.inputType,
      confidence: 0.9,
      source: 'heuristic',
    };
  }

  const hint = token ? AUTOCOMPLETE.get(token) : undefined;
  if (!hint && /^title$/i.test(signals.labelText || signals.ariaLabel || signals.nameAttr || '')) return null;
  const explicit = signals.labelText || signals.ariaLabel;
  const candidates: [string | null, number][] = [
    [signals.labelText, 0.95], [signals.ariaLabel, 0.9],
    [explicit ? null : signals.nameAttr, 0.95], [explicit ? null : signals.idAttr, 0.85],
    [signals.placeholder, 0.8], [signals.title, 0.7], [explicit ? null : signals.surroundingText, 0.6],
  ];
  let bestPath: string | null = hint || null;
  let bestConfidence = hint ? 0.98 : 0;
  for (const [value, confidence] of candidates) {
    if (!value) continue;
    const text = normaliseLabel(value);
    const path = /^name$/i.test(text) && (explicit === value || !signals.placeholder)
      ? 'basic.name'
      : matchSignalFirst(text) ?? matchSignalFirst(words(text));
    if (!path) continue;
    if (hint && hint !== path && (value === signals.labelText || value === signals.ariaLabel)) return null;
    if (!hint) {
      bestPath = path;
      bestConfidence = confidence;
    }
    break;
  }
  if (!bestPath) {
    const type = element.getAttribute('type')?.toLowerCase();
    if (type === 'email') bestPath = 'basic.email';
    else if (type === 'tel') bestPath = 'basic.phone';
    bestConfidence = 0.75;
  }
  if (!bestPath) return null;

  const label =
    signals.labelText ??
    signals.ariaLabel ??
    signals.placeholder ??
    signals.title ??
    signals.nameAttr ??
    signals.idAttr ??
    token ??
    element.getAttribute('type') ??
    bestPath;

  return {
    element,
    resumePath: bestPath,
    label,
    inputType: signals.inputType,
    confidence: bestConfidence,
    source: 'heuristic',
  };
}

export function matchField(element: Element, index?: DocumentIndex): FieldMapping | null {
  return matchFieldFromSignals(element, extractSignals(element, index));
}

const SKIPPED_INPUT_TYPES = new Set(['hidden', 'submit', 'reset', 'button', 'image', 'file', 'password']);

export function scanForm(root: Element | Document): FieldMapping[] {
  const index = indexDocument(root);
  const mappings: FieldMapping[] = [];
  const signalsByEl = new Map<Element, ElementSignals>();

  for (const el of index.controls) {
    if (el.tagName === 'INPUT') {
      const type = (el.getAttribute('type') ?? 'text').toLowerCase();
      if (SKIPPED_INPUT_TYPES.has(type)) continue;
    } else if (el.tagName !== 'SELECT' && el.tagName !== 'TEXTAREA' && !isCustomSelectSelection(el)) {
      continue;
    }
    const signals = extractSignals(el, index);
    const mapping = matchFieldFromSignals(el, signals);
    if (mapping) {
      signalsByEl.set(el, signals);
      mappings.push(mapping);
    }
  }

  return rehomeAmbiguousDates(mappings, signalsByEl);
}

// ─── O(M) Ambiguous Date Re-homing ────────────────────────────────────────────

const BARE_RANGE_START = /^(开始|起始)(时间|日期)$|^选择开始时间$|^start[\s_-]?date$/i;
const BARE_RANGE_END = /^(结束|终止)(时间|日期)$|^选择结束时间$|^end[\s_-]?date$/i;
const ENTITY_DATE_RE = /入职|离职|到职|任职|入学|毕业|离校|在校|在职|项目(开始|结束|时间)|参加工作/;
const REHOME_ENTITIES = new Set(['work', 'projects', 'education']);

function bareDateEndFromSignals(s: ElementSignals): 'startDate' | 'endDate' | null {
  const texts = [s.labelText, s.placeholder, s.ariaLabel, s.title].filter((v): v is string => !!v);
  if (texts.some((t) => ENTITY_DATE_RE.test(t) || (DATE_GROUP.some(([re]) => re.test(t)) && !/^时间段$/.test(t)))) return null;
  if (texts.some((t) => /^时间段$/.test(t))) return s.afterRangeSep ? 'endDate' : 'startDate';
  for (const t of texts) {
    if (BARE_RANGE_END.test(t)) return 'endDate';
    if (BARE_RANGE_START.test(t)) return 'startDate';
  }
  return null;
}

function entryContainer(el: Element): Element {
  let p = el.parentElement;
  while (p) {
    const tag = p.tagName;
    if (
      tag === 'FORM'
      || tag === 'FIELDSET'
      || tag === 'SECTION'
      || p.getAttribute('role') === 'dialog'
      || p.classList?.contains('ant-modal')
    ) {
      return p;
    }
    p = p.parentElement;
  }
  return el.parentElement ?? el;
}

export function rehomeAmbiguousDates(
  mappings: FieldMapping[],
  signalsByEl?: Map<Element, ElementSignals>,
): FieldMapping[] {
  const bareEnds = new Array<'startDate' | 'endDate' | null>(mappings.length).fill(null);
  const ambiguousIdx: number[] = [];

  for (let i = 0; i < mappings.length; i++) {
    const s = signalsByEl?.get(mappings[i].element) ?? extractSignals(mappings[i].element);
    const end = bareDateEndFromSignals(s);
    if (end) {
      bareEnds[i] = end;
      ambiguousIdx.push(i);
    }
  }
  if (ambiguousIdx.length === 0) return mappings;

  // Single O(M) pass accumulating entity votes along ancestor chains
  const votesByContainer = new Map<Element, Map<string, number>>();
  for (let i = 0; i < mappings.length; i++) {
    if (bareEnds[i]) continue;
    const entity = mappings[i].resumePath.split('.')[0];
    if (!REHOME_ENTITIES.has(entity)) continue;
    let cur = mappings[i].element.parentElement;
    while (cur) {
      let bucket = votesByContainer.get(cur);
      if (!bucket) {
        bucket = new Map();
        votesByContainer.set(cur, bucket);
      }
      bucket.set(entity, (bucket.get(entity) ?? 0) + 1);
      cur = cur.parentElement;
    }
  }

  const out = [...mappings];
  for (const i of ambiguousIdx) {
    const present = votesByContainer.get(entryContainer(out[i].element));
    if (!present) continue;
    let best = '';
    let bestN = 0;
    let tied = false;
    for (const [entity, n] of present) {
      if (n > bestN) { best = entity; bestN = n; tied = false; }
      else if (n === bestN) tied = true;
    }
    if (best && !tied) out[i] = { ...out[i], resumePath: `${best}.${bareEnds[i]}` };
  }
  return out;
}
