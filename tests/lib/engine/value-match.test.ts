import { describe, it, expect, beforeEach } from 'vitest';
import {
  expandValueCandidates,
  parseSalaryRange,
  salaryBoundCandidates,
  parseYearMonth,
} from '@/lib/engine/heuristic/value-match';
import { orchestrateFill } from '@/lib/engine/orchestrator';
import { createEmptyResume } from '@/lib/storage/types';

beforeEach(() => { document.body.innerHTML = ''; });

describe('value-match · cross-site enums, salaries, and dates', () => {
  it('maps FormPilot enum suggestions across BOSS / 猎聘 / 智联 / 51job wording', () => {
    expect(expandValueCandidates('群众', 'basic.politicalStatus')).toContain('普通公民');
    expect(expandValueCandidates('无党派人士', 'basic.politicalStatus')).toContain('无党派民主人士');
    expect(expandValueCandidates('共青团员', 'basic.politicalStatus')).toContain('团员');

    const status = expandValueCandidates('离职-随时到岗', 'basic.jobStatus');
    expect(status).toContain('离职，正在找工作');
    expect(status).toContain('离职-周内到岗');

    const open = expandValueCandidates('在职-考虑机会', 'basic.jobStatus');
    expect(open).toContain('在职，看看新机会');
    expect(open).toContain('在职-观望机会');

    expect(expandValueCandidates('中专/中技', 'education.degree')).toContain('中技/中专');
    expect(expandValueCandidates('本科', 'education.degree')).toContain('bachelor');
  });

  it('parses salary ranges in k, 万, 千, raw CNY, and optional months', () => {
    expect(parseSalaryRange('45k-60k')).toEqual({ low: 45000, high: 60000, months: undefined });
    expect(parseSalaryRange('4.5万-6万 × 16薪')).toEqual({ low: 45000, high: 60000, months: 16 });
    expect(parseSalaryRange('20-30K*15薪')).toEqual({ low: 20000, high: 30000, months: 15 });
    expect(parseSalaryRange('8千-12千')).toEqual({ low: 8000, high: 12000, months: undefined });
    expect(parseSalaryRange('15000-25000')).toEqual({ low: 15000, high: 25000, months: undefined });

    expect(salaryBoundCandidates(45000, 'low')).toEqual(expect.arrayContaining(['45k', '4.5万', '最低 4.5万']));
    expect(salaryBoundCandidates(60000, 'high')).toEqual(expect.arrayContaining(['60k', '6万', '最高 6万']));
    expect(salaryBoundCandidates(8000, 'low')).toEqual(expect.arrayContaining(['8k', '8千']));
  });

  it('parses year-month and present sentinel strings', () => {
    expect(parseYearMonth('2023-03')).toEqual({ year: 2023, month: 3 });
    expect(parseYearMonth('1987.09.15')).toEqual({ year: 1987, month: 9 });
    expect(parseYearMonth('2012')).toEqual({ year: 2012, month: 1 });
    expect(parseYearMonth('至今')).toEqual({ year: 0, month: 0, isPresent: true });
    expect(parseYearMonth('present')).toEqual({ year: 0, month: 0, isPresent: true });
  });

  it('orchestrateFill splits salaryRange across 51job 3-select (min, max, months) and fills cross-site enum synonyms', async () => {
    document.body.innerHTML = `
      <form class="el-form">
        <div class="el-form-item">
          <label class="el-form-item__label">政治面貌</label>
          <div class="el-select">
            <div class="el-input"><input id="pol" type="text" readonly class="el-input__inner" placeholder="请选择"></div>
          </div>
        </div>
        <div class="el-form-item">
          <label class="el-form-item__label">期望月薪</label>
          <div class="el-form-item__content">
            <div class="el-form-item"><div class="el-select"><div class="el-input"><input id="sal_low" type="text" readonly class="el-input__inner" placeholder="请选择"></div></div></div>
            <div class="el-form-item"><div class="el-select"><div class="el-input"><input id="sal_high" type="text" readonly class="el-input__inner" placeholder="请选择"></div></div></div>
            <div class="el-form-item"><div class="el-select"><div class="el-input"><input id="sal_m" type="text" readonly class="el-input__inner" placeholder="请选择"></div></div></div>
          </div>
        </div>
      </form>
    `;

    const picked: Record<string, string> = {};
    const wireSelect = (id: string, opts: string[]) => {
      const inp = document.getElementById(id)!;
      inp.addEventListener('click', () => {
        document.querySelectorAll('.el-select-dropdown').forEach((n) => n.remove());
        const dd = document.createElement('div');
        dd.className = 'el-select-dropdown';
        for (const o of opts) {
          const li = document.createElement('li');
          li.className = 'el-select-dropdown__item';
          li.textContent = o;
          li.addEventListener('click', () => {
            picked[id] = o;
            // A successful selection is reflected in the control, not only in the popup.
            (inp as HTMLInputElement).value = o;
            dd.remove();
          });
          dd.appendChild(li);
        }
        document.body.appendChild(dd);
      });
    };

    wireSelect('pol', ['中共党员', '共青团员', '普通公民']);
    wireSelect('sal_low', ['4万', '4.5万', '5万']);
    wireSelect('sal_high', ['5.5万', '6万', '7万']);
    wireSelect('sal_m', ['12月', '15月', '16月']);

    const resume = createEmptyResume('r1', 'test');
    resume.basic.politicalStatus = '群众';
    resume.jobPreference.salaryRange = '45k-60k × 16薪';

    const res = await orchestrateFill(document, resume, null);
    expect(res.filled).toBe(4);
    expect(picked).toEqual({
      pol: '普通公民',
      sal_low: '4.5万',
      sal_high: '6万',
      sal_m: '16月',
    });
  });
});
