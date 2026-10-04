import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

/**
 * Two fields hold a *sentence*, not a date.
 *
 * `jobPreference.availableDate` and `basic.workStartDate` are free text on the
 * boards that ask for them — 「一周内」, 「下月初」, 「2015年7月」. A native
 * `type="date"` / `type="month"` control cannot display such a value: it shows
 * an empty box, and the next edit to that entry writes the emptiness back over
 * the stored text. That was measured, not guessed — the fixture seed 「一周内」
 * came back as `shown: ""` from a `type="date"` box while its `value` attribute
 * still held the sentence.
 *
 * The other date fields (education / work / project start and end) genuinely
 * hold `YYYY-MM`, and `EndDateField` carries the `present` sentinel a bare month
 * input would drop, so they keep the calendar control.
 */

const FIELDS = [
  { file: 'components/popup/sections/JobPreference.tsx', field: 'availableDate' },
  { file: 'components/popup/sections/BasicInfo.tsx', field: 'workStartDate' },
];

/** The JSX block that binds one field: from its label to the control's `/>`. */
function blockFor(src: string, field: string): string {
  const at = src.indexOf(`{ ${field}: v }`);
  expect(at, `找不到 ${field} 的绑定处（写法改了？同步改这条测试）`).toBeGreaterThan(-1);
  const open = src.lastIndexOf('<FormField', at);
  const close = src.indexOf('/>', at);
  return src.slice(open, close);
}

describe('natural-language date fields stay text boxes', () => {
  for (const { file, field } of FIELDS) {
    it(`${file} → ${field} is not a calendar control`, () => {
      const block = blockFor(fs.readFileSync(file, 'utf8'), field);
      expect(block, `${field} 被绑到了 type="date|month"：存进去的话在屏上是空的`).not.toMatch(/type=["'](date|month)["']/);
    });
  }

  it('leaves the calendar control on the fields that really hold a year-month', () => {
    // The counterpart of the rule above: `EndDateField` is where 至今 lives, and
    // education / work rows are `YYYY-MM`. If those ever regress to a plain text
    // box, the sentinel and the picker both go quiet — so name them here.
    const edu = fs.readFileSync('components/popup/sections/Education.tsx', 'utf8');
    const work = fs.readFileSync('components/popup/sections/Work.tsx', 'utf8');
    for (const [name, src] of [['Education', edu], ['Work', work]] as const) {
      expect(src, `${name} 不再有 month/EndDateField：年月与「至今」的读数会退化成自由文本`).toMatch(/EndDateField|type="month"/);
    }
  });
});
