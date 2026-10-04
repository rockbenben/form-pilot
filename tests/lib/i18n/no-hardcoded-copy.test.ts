import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * A complete dictionary does not mean a localized UI.
 *
 * `t()` returns the key itself when a translation is missing, so every
 * key-parity test in this suite can pass while a component ships
 * `title="Delete"` — a string that never touches the dictionaries and stays
 * English in all 18 languages. Nothing else in the suite can see that: there is
 * no missing key to detect, because no key is involved at all.
 *
 * That was a real defect twice over: `CandidateListField` hardcoded four
 * tooltips whose exact counterparts were already localized two files away, and
 * `ResultBubble` fell back to the bare string `'Unknown field'` as a JSX
 * *child*. The attribute scan cannot see the second shape, so the scan covers
 * the three ways a string reaches the screen:
 *   1. a text-bearing attribute written as a literal
 *   2. a literal child written between tags
 *   3. a literal in a display fallback — `{x || 'Text'}`, `{x ?? 'Text'}`,
 *      `{cond ? 'A' : 'B'}`, `{x ? 'A' : 'B'}` and `>{'Text'}`
 *
 * A parsed-JSX scan would be more precise, but the toolchain here (TypeScript
 * 7) exposes no JS compiler API, so these shapes are matched by line instead.
 */

const ROOTS = ['components', 'entrypoints'];

/** Attribute names whose value ends up on screen or in an accessible name. */
const TEXT_ATTR = /\b(title|aria-label|aria-description|placeholder|alt)\s*=\s*/g;

/** A string standing in for the value when nothing better is available. */
const FALLBACK_STRING = /(?:\|\||\?\?|&&)\s*'([^'\n]+)'|(?:\?|:)\s*'([^'\n]+)'(?=\s*[:;}\n)])/g;

/** `>{'Text'}` — a quoted string written as the whole child. */
const QUOTED_CHILD = />(?:\s*)\{'([^'\n]+)'\s*\}</g;

/**
 * Is a fallback string prose?
 *
 * The ternary branch also catches `{dir === 'rtl' ? 'rtl' : 'ltr'}` and every
 * CSS token inside a `style={{…}}` object — none of which is copy. Prose words
 * are spaced, so only multi-word strings (or CJK, which needs no spaces) count
 * at this tier. Single-word strings still get caught one tier up, where the
 * only way to write `title` or `placeholder` is a literal.
 */
function isProse(value: string): boolean {
  const v = value.trim();
  if (!v) return false;
  // CSS/technical tokens: a single lowercase word, a length, a colour, a
  // function call, a class list, a file extension, an enum-ish id.
  if (/^[a-z][a-z0-9-]*$/.test(v)) return false;
  if (/[()#;{}]|px|deg|var\(|rgba?\(|\.[a-z0-9]{2,4}$/.test(v)) return false;
  if (/^[\s\w./:@-]+$/.test(v) && !/\s/.test(v)) return false;
  // Class lists — every word is lowercase and hyphenated, none is a sentence.
  if (v.split(/\s+/).every((w) => /^[a-z][a-z0-9:_/.-]*$/.test(w))) return false;
  return /[A-Za-z]{2}|[一-鿿぀-ヿ가-힯]/.test(v);
}

/**
 * Deliberate literals — everything here is a *format example* or a brand name,
 * never prose. Keep this list short and justified; adding to it is the signal
 * that a string should have been a key.
 */
const ALLOWED = new Set([
  // Brand — must not be translated in any language.
  'FormPilot',
  // Example placeholders. Values the user types, not interface copy: a Chinese
  // name for the 姓名 field, an internationally readable school/company/role.
  '张三',
  'San Zhang',
  'Peking University',
  'Computer Science',
  'Alibaba',
  'Software Engineer',
  // A picker row's marker for "not tied to a domain".
  '(manual)',
]);

/**
 * Copy-like = two consecutive letters, or any CJK.
 *
 * This deliberately lets through the families of literal that are *not* prose
 * and must not be translated:
 *   - format examples with no words in them: `2015-03`, `3.8`, `4.0`, `30-40K`
 *   - i18n keys, which are identifier-shaped: `toolbar.close`
 *   - URLs: `https://github.com/username` is the same in every language
 */
function looksLikeCopy(s: string): boolean {
  const v = s.trim();
  if (!v) return false;
  if (/^https?:\/\//i.test(v) || v.includes('://')) return false;
  if (/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/.test(v)) return false;
  return /[A-Za-z]{2}/.test(v) || /[一-鿿぀-ヿ가-힯]/.test(v);
}

function tsxFiles(): string[] {
  const out: string[] = [];
  for (const root of ROOTS) {
    if (!fs.existsSync(root)) continue;
    for (const rel of fs.readdirSync(root, { recursive: true }) as string[]) {
      if (rel.endsWith('.tsx')) out.push(path.join(root, rel));
    }
  }
  return out;
}

type Hit = { file: string; line: number; attr: string; value: string };

/** Everything one source file contributes to the verdict. */
type Found = { violations: Hit[]; attrCount: number; localizedCount: number; childCount: number };

/**
 * The scan itself, over one file's text.
 *
 * Kept a pure function so the fixture below can point it at source it *knows*
 * contains hardcoded copy. Without that, a broken child tier shows up as a
 * green run: production code is clean today, so `childCount === 0` would be
 * indistinguishable from "the scanner stopped looking".
 */
function scanSource(text: string, file: string): Found {
  const found: Found = { violations: [], attrCount: 0, localizedCount: 0, childCount: 0 };
  const lines = text.split('\n');
  lines.forEach((line, idx) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // comments

    // 1. Text-bearing attributes.
    for (const m of line.matchAll(TEXT_ATTR)) {
      found.attrCount += 1;
      const rest = line.slice(m.index + m[0].length);
      if (/\bt\(/.test(rest)) {
        found.localizedCount += 1;
        continue;
      }
      for (const lit of rest.matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)) {
        const value = (lit[1] ?? lit[2] ?? '').trim();
        if (!looksLikeCopy(value) || ALLOWED.has(value)) continue;
        found.violations.push({ file, line: idx + 1, attr: m[1], value });
      }
    }

    // 2. A literal child on its own line, between a `>` and a `</`.
    const bare = line.trim();
    if (bare && !/[<>{}`=();&|]/.test(bare) && isProse(bare)) {
      const prev = lines[idx - 1]?.trimEnd() ?? '';
      const next = lines[idx + 1]?.trim() ?? '';
      if (prev.endsWith('>') && next.startsWith('</')) {
        found.childCount += 1;
        if (looksLikeCopy(bare) && !ALLOWED.has(bare)) {
          found.violations.push({ file, line: idx + 1, attr: 'children', value: bare });
        }
      }
    }

    // 3. Strings in display fallbacks and quoted children.
    for (const group of [FALLBACK_STRING, QUOTED_CHILD]) {
      for (const m of line.matchAll(group)) {
        const value = (m[1] ?? m[2] ?? '').trim();
        if (!isProse(value)) continue;
        found.childCount += 1;
        if (!looksLikeCopy(value) || ALLOWED.has(value)) continue;
        found.violations.push({ file, line: idx + 1, attr: 'children', value });
      }
    }
  });
  return found;
}

const violations: Hit[] = [];
let attrCount = 0;
let localizedCount = 0;
let childCount = 0;

for (const file of tsxFiles()) {
  const found = scanSource(fs.readFileSync(file, 'utf8'), file);
  violations.push(...found.violations);
  attrCount += found.attrCount;
  localizedCount += found.localizedCount;
  childCount += found.childCount;
}

/** Source that is deliberately wrong: every tier must catch its own shape. */
const FIXTURE = `
function Bad({ t, label }: Props) {
  return (
    <div>
      <button title="Delete item">x</button>
      <span aria-label={t('ok.one')}>
        Plain words in the markup
      </span>
      <p>{label || 'Unknown field'}</p>
      <p>{'Two whole sentences.'}</p>
    </div>
  );
}
`;

describe('no hardcoded interface copy', () => {
  it('catches every shape it claims to catch', () => {
    const found = scanSource(FIXTURE, 'fixture.tsx');
    const hits = found.violations.map((v) => `${v.attr}="${v.value}"`).sort();
    expect(found.attrCount).toBeGreaterThanOrEqual(2);
    expect(found.localizedCount, 'a t() attribute must count as localized').toBe(1);
    expect(hits).toEqual([
      'children="Plain words in the markup"',
      'children="Two whole sentences."',
      'children="Unknown field"',
      'title="Delete item"',
    ].sort());
  });

  it('scanned the JSX it claims to scan', () => {
    // Guards against a vacuous pass: if the file walk breaks, `violations`
    // would be empty for the wrong reason.
    expect(tsxFiles().length, 'no .tsx files found').toBeGreaterThan(20);
    expect(attrCount, 'no text-bearing attributes found').toBeGreaterThan(80);
    expect(localizedCount, 'nothing was localized — scan looks broken').toBeGreaterThan(50);
  });

  it('localizes every on-screen string, or lists it as deliberate', () => {
    const report = violations
      .map((v) => `${v.file}:${v.line} ${v.attr}="${v.value}"`)
      .join('\n');
    expect(violations, `hardcoded copy found:\n${report}`).toEqual([]);
  });
});
