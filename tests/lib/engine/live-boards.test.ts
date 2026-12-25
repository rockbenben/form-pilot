import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { scanForm } from '@/lib/engine/heuristic/engine';

/**
 * Field signals captured from the live resume editors of 猎聘, 智联招聘 and
 * BOSS直聘 — every label, placeholder, aria-label, title, name and id that
 * FormPilot's own findLabelText resolved on each visible input, read out of the
 * real pages. No field values were captured; the two labels a board renders
 * from the user's own masked contact details are replaced with synthetic ones
 * of the same shape.
 *
 * These are a regression floor. The routings asserted below were each wrong at
 * some point and were found by running this capture, not by reading the markup.
 */
const rows = (row: string) => row.split('~');

function build(section: string[], name: string): HTMLElement {
  const form = document.createElement('form');
  section.forEach((row, i) => {
    const [label, ph, aria, title, nm, id, type] = rows(row);
    const wrap = document.createElement('div');
    const elId = id || `${name}-${i}`;
    const el = document.createElement(type === 'textarea' ? 'textarea' : 'input');
    el.setAttribute('id', elId);
    if (nm) el.setAttribute('name', nm);
    if (ph) el.setAttribute('placeholder', ph);
    if (aria) el.setAttribute('aria-label', aria);
    if (title) el.setAttribute('title', title);
    if (el.tagName === 'INPUT') el.setAttribute('type', type === 'search' ? 'text' : type);
    if (label) {
      const l = document.createElement('label');
      l.setAttribute('for', elId);
      l.textContent = label;
      wrap.appendChild(l);
    }
    wrap.appendChild(el);
    form.appendChild(wrap);
  });
  document.body.appendChild(form);
  return form;
}

/** resumePath for the nth input of a captured section, or undefined. */
function routes(file: string, section: string): Array<string | undefined> {
  const data = JSON.parse(readFileSync(`tests/fixtures/${file}`, 'utf8')) as Record<string, string[]>;
  const form = build(data[section], section);
  const got = new Map(scanForm(form).map((m) => [m.element, m.resumePath]));
  const out = [...form.querySelectorAll('input,textarea')].map((el) => got.get(el));
  form.remove();
  return out;
}

describe('live boards · 智联招聘', () => {
  // Both halves of the range carry the label 在职时间; only the placeholder says
  // which end. Weighting by signal TYPE made the label always win, so a job's
  // end date was filled with its start date.
  it('splits the shared 在职时间 range by placeholder', () => {
    const r = routes('board-zhaopin.json', '工作经验');
    expect(r[1]).toBe('work.startDate');
    expect(r[2]).toBe('work.endDate');
    expect(r[3]).toBeUndefined();          // the 至今 toggle
  });

  it('splits 在校时间 and 项目时间 the same way', () => {
    const edu = routes('board-zhaopin.json', '教育经历');
    expect([edu[2], edu[3]]).toEqual(['education.startDate', 'education.endDate']);
    const proj = routes('board-zhaopin.json', '项目经历');
    expect([proj[1], proj[2]]).toEqual(['projects.startDate', 'projects.endDate']);
    expect(proj[3]).toBeUndefined();       // the 至今 toggle
  });

  it('rejects the site search box and the 有无 yes/no', () => {
    expect(routes('board-zhaopin.json', '基本信息')[0]).toBeUndefined();
    expect(routes('board-zhaopin.json', '教育经历')[4]).toBeUndefined();
  });

  it('reads the opening pitch from its long placeholder', () => {
    expect(routes('board-zhaopin.json', '自我评价')[0]).toBe('basic.summary');
  });
});

describe('live boards · 猎聘', () => {
  // 猎聘 labels none of its date inputs — work, project and education modals all
  // show a bare 「开始时间」. The entity comes from the other fields in the modal.
  it('re-homes its unlabelled dates to the section they sit in', () => {
    const work = routes('board-liepin.json', 'workExp');
    expect([work[2], work[3]]).toEqual(['work.startDate', 'work.endDate']);
    const proj = routes('board-liepin.json', 'projectExp');
    expect([proj[1], proj[2]]).toEqual(['projects.startDate', 'projects.endDate']);
    const edu = routes('board-liepin.json', 'eduExp');
    expect([edu[4], edu[5]]).toEqual(['education.startDate', 'education.endDate']);
  });

  it('rejects every privacy and scope control', () => {
    const basic = routes('board-liepin.json', 'basicInfo');
    expect(basic[1]).toBeUndefined();      // 显示先生/女士
    expect(basic[4]).toBeUndefined();      // 薪资显示为保密
    const work = routes('board-liepin.json', 'workExp');
    expect(work[7]).toBeUndefined();       // 本段经历是实习经历
    expect(work[8]).toBeUndefined();       // 对该公司屏蔽我的简历
    expect(routes('board-liepin.json', 'eduExp')[2]).toBeUndefined();  // 是否统招
  });

  it('finds the name and the pitch from signals other than a label', () => {
    expect(routes('board-liepin.json', 'basicInfo')[0]).toBe('basic.name');
    expect(routes('board-liepin.json', 'selfAssess')[0]).toBe('basic.summary');
  });
});

describe('live boards · BOSS直聘', () => {
  // Its editor resolves two labels to the user's own displayed contact details;
  // the placeholder is what identifies these fields.
  it('matches every field in the basic modal', () => {
    const r = routes('board-boss.json', '基本信息');
    expect(r).toEqual([
      'basic.name', 'basic.birthday', 'basic.phone',
      'basic.workStartDate', 'basic.socialLinks.wechat', 'basic.email',
    ]);
  });

  it('resolves work form-items past rich-text toolbars, range separators, and never maps 工作业绩 to education.gpa', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <form class="ui-form">
        <div class="form-item form-item-label">
          <div class="title">在职时间</div>
          <div class="item-content">
            <div class="datepicker-wrap"><div class="input-wrap"><input id="w_s" placeholder="选择在职时间"></div></div>
            <span class="sep">至</span>
            <div class="datepicker-wrap"><div class="input-wrap"><input id="w_e" placeholder="选择在职时间"></div></div>
          </div>
        </div>
        <div class="form-item form-item-full">
          <div class="title">工作内容</div>
          <div class="item-content">
            <div class="editor-toolbar"><button type="button">无序列表</button><button type="button">有序列表</button></div>
            <div class="ipt-wrap"><textarea id="w_desc" placeholder="1、主要负责新员工入职培训"></textarea></div>
          </div>
        </div>
        <div class="form-item form-item-label form-item-full">
          <div class="title">工作业绩（选填）</div>
          <div class="item-content">
            <div class="editor-toolbar"><button type="button">无序列表</button><button type="button">有序列表</button></div>
            <div class="ipt-wrap"><textarea id="w_perf" placeholder="填写完整、有吸引力的工作业绩，例如：1、取得的成绩..."></textarea></div>
          </div>
        </div>
        <div class="form-item form-item-label form-item-full">
          <div class="title">拥有技能（选填）</div>
          <div class="item-content">
            <div class="ui-select"><div><span>自定义</span><div class="inner"><input id="w_skills" placeholder="最多选择6个"></div></div></div>
          </div>
        </div>
        <div class="form-item">
          <div class="title">工作城市</div>
          <div class="item-content"><div><div><div><input id="jp_city" placeholder="请选择"></div></div></div></div>
        </div>
      </form>
    `;
    document.body.appendChild(host);
    try {
      const byId = new Map(scanForm(host).map((m) => [m.element.id, m.resumePath]));
      expect(byId.get('w_s')).toBe('work.startDate');
      expect(byId.get('w_e')).toBe('work.endDate');
      expect(byId.get('w_desc')).toBe('work.description');
      expect(byId.get('w_perf')).toBe('work.description');
      expect(byId.get('w_perf')).not.toBe('education.gpa');
      expect(byId.get('w_skills')).toBe('skills.tools');
      expect(byId.get('jp_city')).toBe('basic.location');
    } finally {
      host.remove();
    }
  });
});

describe('live boards · Ant Design deep form-item & combobox (猎聘)', () => {
  it('climbs deep .ant-c-form-item wrappers for phone, school, major, and read-only comboboxes while keeping privacy checkboxes vetoed', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <form>
        <div class="ant-c-form-item">
          <div class="ant-c-row ant-c-form-item-row">
            <div class="ant-c-col ant-c-form-item-label"><label>手机号码</label></div>
            <div class="ant-c-col ant-c-form-item-control">
              <div><div><div><input id="lp_phone" type="text" placeholder="请选择"></div></div></div>
            </div>
          </div>
        </div>
        <div class="ant-c-form-item">
          <div class="ant-c-row ant-c-form-item-row">
            <div class="ant-c-col ant-c-form-item-label"><label>目前状态</label></div>
            <div class="ant-c-col ant-c-form-item-control">
              <div class="ant-c-select"><div><div><div>
                <input id="workStatusCode" type="search" role="combobox" readonly>
              </div></div></div></div>
            </div>
          </div>
        </div>
        <div class="ant-c-form-item">
          <div class="ant-c-row ant-c-form-item-row">
            <div class="ant-c-col ant-c-form-item-label"><label>学校名称</label></div>
            <div class="ant-c-col ant-c-form-item-control">
              <div class="ant-c-select"><div><div><div>
                <input id="rc_select_16" type="search" role="combobox">
              </div></div></div></div>
            </div>
          </div>
        </div>
        <div class="ant-c-form-item">
          <div class="ant-c-row ant-c-form-item-row">
            <div class="ant-c-col ant-c-form-item-label"><label>专业名称</label></div>
            <div class="ant-c-col ant-c-form-item-control">
              <div class="ant-c-select"><div><div><div>
                <input id="rc_select_18" type="search" role="combobox">
              </div></div></div></div>
            </div>
          </div>
        </div>
        <div class="ant-c-form-item">
          <div class="ant-c-row ant-c-form-item-row">
            <div class="ant-c-col ant-c-form-item-label"><label>目前薪资</label></div>
            <div class="ant-c-col ant-c-form-item-control">
              <div class="keep-secret"><span>薪资显示为保密</span><div><input id="nowSalarySecret" type="checkbox"></div></div>
            </div>
          </div>
        </div>
      </form>
    `;
    document.body.appendChild(host);
    try {
      const byId = new Map(scanForm(host).map((m) => [m.element.id, m]));
      expect(byId.get('lp_phone')?.resumePath).toBe('basic.phone');
      expect(byId.get('workStatusCode')?.resumePath).toBe('basic.jobStatus');
      expect(byId.get('workStatusCode')?.inputType).toBe('custom-select');
      expect(byId.get('rc_select_16')?.resumePath).toBe('education.school');
      expect(byId.get('rc_select_16')?.inputType).toBe('text');
      expect(byId.get('rc_select_18')?.resumePath).toBe('education.major');
      expect(byId.get('nowSalarySecret')).toBeUndefined();
    } finally {
      host.remove();
    }
  });

  it('climbs depth-15 ant-c-form-item for 当前城市 and depth-13 for 公司行业, and maps 在校经历 to education.honors instead of education.major', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <form>
        <div class="ant-c-form-item">
          <div class="ant-c-row ant-c-form-item-row">
            <div class="ant-c-col ant-c-form-item-label"><label>当前城市</label></div>
            <div class="ant-c-col ant-c-form-item-control">
              <div class="ant-c-form-item-control-input"><div class="ant-c-form-item-control-input-content">
                <div><div><div><div><div><div class="ant-c-select"><div><div><div><div>
                  <input id="rc_select_31" type="search" role="combobox" readonly>
                </div></div></div></div></div></div></div></div></div></div>
              </div></div>
            </div>
          </div>
        </div>
        <div class="ant-c-form-item">
          <div class="ant-c-row ant-c-form-item-row">
            <div class="ant-c-col ant-c-form-item-label"><label>公司行业</label></div>
            <div class="ant-c-col ant-c-form-item-control">
              <div class="ant-c-form-item-control-input"><div class="ant-c-form-item-control-input-content">
                <div><div><div><div class="ant-c-select"><div><div><div><div>
                  <input id="rc_select_20" type="search" role="combobox" readonly>
                </div></div></div></div></div></div></div></div>
              </div></div>
            </div>
          </div>
        </div>
        <div class="ant-c-form-item">
          <div class="ant-c-row ant-c-form-item-row">
            <div class="ant-c-col ant-c-form-item-label"><label>在校经历</label></div>
            <div class="ant-c-col ant-c-form-item-control">
              <textarea id="experience" placeholder="1. 在校担任职务...\n2. 所获荣誉...\n3. 主修课程..."></textarea>
            </div>
          </div>
        </div>
      </form>
    `;
    document.body.appendChild(host);
    try {
      const byId = new Map(scanForm(host).map((m) => [m.element.id, m]));
      expect(byId.get('rc_select_31')?.resumePath).toBe('basic.location');
      expect(byId.get('rc_select_31')?.inputType).toBe('custom-select');
      expect(byId.get('rc_select_20')?.resumePath).toBe('jobPreference.industries');
      expect(byId.get('rc_select_20')?.inputType).toBe('custom-select');
      expect(byId.get('experience')?.resumePath).toBe('education.honors');
    } finally {
      host.remove();
    }
  });
});

describe('live boards · BOSS project/summary & 智联 iView select / skill checkbox', () => {
  it('routes BOSS project link & range dates to projects.* and single-field 编辑个人优势 to basic.summary', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <div class="item-form">
        <h3 class="title">编辑个人优势</h3>
        <form>
          <div class="form-item form-item-full">
            <div class="ipt-wrap">
              <div class="toolbar"><span>无序列表</span></div>
              <textarea id="boss_summary" placeholder="例如：两年UI设计经验"></textarea>
            </div>
          </div>
        </form>
      </div>
      <form class="ui-form">
        <div class="form-item">
          <div class="title">项目链接（选填）</div>
          <div class="item-content"><input id="boss_plink" placeholder="例如: github.com/erik"></div>
        </div>
        <div class="form-item">
          <div class="title">项目开始时间</div>
          <div class="item-content">
            <div class="dp"><input id="boss_pstart" placeholder="选择年月"></div>
            <span>至</span>
            <div class="dp"><input id="boss_pend" placeholder="选择年月"></div>
          </div>
        </div>
      </form>
    `;
    document.body.appendChild(host);
    try {
      const byId = new Map(scanForm(host).map((m) => [m.element.id, m.resumePath]));
      expect(byId.get('boss_summary')).toBe('basic.summary');
      expect(byId.get('boss_plink')).toBe('projects.link');
      expect(byId.get('boss_pstart')).toBe('projects.startDate');
      expect(byId.get('boss_pend')).toBe('projects.endDate');
    } finally {
      host.remove();
    }
  });

  it('recognizes 智联 iView .ivu-select-selection as custom-select and ignores skill tag checkboxes', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <form>
        <div class="form-item">
          <span class="label">最高学历：</span>
          <div class="zpfe-iview-select ivu-select ivu-select-single">
            <div class="ivu-select-selection" id="zp_degree">
              <input type="hidden" value="4">
              <span class="ivu-select-placeholder" style="display:none">请选择学历</span>
              <span class="ivu-select-selected-value">本科</span>
            </div>
            <div class="ivu-select-dropdown" style="display:none">
              <ul class="ivu-select-dropdown-list"><li class="ivu-select-item">本科</li></ul>
            </div>
          </div>
        </div>
        <div class="form-item">
          <div class="label">拥有技能:</div>
          <label><input id="zp_skill_cb" type="checkbox"> AIGC</label>
        </div>
      </form>
    `;
    document.body.appendChild(host);
    try {
      const byId = new Map(scanForm(host).map((m) => [m.element.id, m]));
      expect(byId.get('zp_degree')?.resumePath).toBe('education.degree');
      expect(byId.get('zp_degree')?.inputType).toBe('custom-select');
      expect(byId.get('zp_skill_cb')).toBeUndefined();
    } finally {
      host.remove();
    }
  });

  it('recognizes BOSS .ui-select-selection (jobStatus, salary, 时间段) while skipping disabled .ui-select-disabled', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <form id="boss-basic">
        <div class="form-item">
          <div class="item-label">性别</div>
          <div class="radio-group">
            <label class="radio radio-item"><span class="radio-inner" style="display:none"><input id="boss_male" type="radio" class="radio-input"></span>男</label>
            <label class="radio radio-item"><span class="radio-inner" style="display:none"><input id="boss_female" type="radio" class="radio-input"></span>女</label>
          </div>
        </div>
        <div class="form-item">
          <div class="item-label">当前求职状态</div>
          <div class="ui-select ui-select-single">
            <div class="ui-select-selection" id="boss_status"><input type="hidden"><span class="ui-select-selected-value">离职-随时到岗</span></div>
          </div>
        </div>
        <div class="form-item">
          <div class="item-label">我的牛人身份</div>
          <div class="ui-select ui-select-disabled ui-select-single">
            <div class="ui-select-selection" id="boss_disabled"><input type="hidden"><span class="ui-select-selected-value">职场人</span></div>
          </div>
        </div>
      </form>
      <form id="boss-edu">
        <div class="form-item">
          <div class="item-label">学校名称</div>
          <input id="boss_school" type="text">
        </div>
        <div class="form-item">
          <div class="item-label">时间段</div>
          <div class="scope-selecter">
            <div class="scope-select ui-select ui-select-single">
              <div class="ui-select-selection" id="boss_edu_s"><input type="hidden"><span class="ui-select-selected-value">2008</span></div>
            </div>
            <span>至</span>
            <div class="scope-select ui-select ui-select-single">
              <div class="ui-select-selection" id="boss_edu_e"><input type="hidden"><span class="ui-select-selected-value">2012</span></div>
            </div>
          </div>
        </div>
      </form>
    `;
    document.body.appendChild(host);
    try {
      const byId = new Map(scanForm(host).map((m) => [m.element.id, m]));
      expect(byId.get('boss_male')?.resumePath).toBe('basic.gender');
      expect(byId.get('boss_status')?.resumePath).toBe('basic.jobStatus');
      expect(byId.get('boss_status')?.inputType).toBe('custom-select');
      expect(byId.get('boss_disabled')).toBeUndefined();
      expect(byId.get('boss_edu_s')?.resumePath).toBe('education.startDate');
      expect(byId.get('boss_edu_s')?.inputType).toBe('custom-select');
      expect(byId.get('boss_edu_e')?.resumePath).toBe('education.endDate');
      expect(byId.get('boss_edu_e')?.inputType).toBe('custom-select');
    } finally {
      host.remove();
    }
  });

  it('recognizes Liepin deep gender radio & 求职期望 (期望地点, wantSalaryLow/High) and skips closed display:none dialogs', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <form>
        <div class="ant-c-form-item">
          <div class="ant-c-row ant-c-form-item-row">
            <div class="ant-c-col ant-c-form-item-label"><label>性别</label></div>
            <div class="ant-c-col ant-c-form-item-control">
              <div class="ant-c-form-item-control-input"><div class="ant-c-form-item-control-input-content">
                <div class="ant-c-radio-group">
                  <label class="ant-c-radio-button-wrapper"><span class="ant-c-radio-button"><input id="lp_male" type="radio" name="sex" value="1"></span><span>男</span></label>
                  <label class="ant-c-radio-button-wrapper"><span class="ant-c-radio-button"><input id="lp_female" type="radio" name="sex" value="2"></span><span>女</span></label>
                </div>
              </div></div>
            </div>
          </div>
        </div>
        <div class="ant-c-form-item">
          <div class="ant-c-row ant-c-form-item-row">
            <div class="ant-c-col ant-c-form-item-label"><label>期望地点</label></div>
            <div class="ant-c-col ant-c-form-item-control">
              <div class="ant-c-select"><input id="lp_want_city" type="search" role="combobox" readonly></div>
            </div>
          </div>
        </div>
        <div class="ant-c-form-item">
          <div class="ant-c-row ant-c-form-item-row">
            <div class="ant-c-col ant-c-form-item-label"><label>期望薪资</label></div>
            <div class="ant-c-col ant-c-form-item-control">
              <div class="ant-c-form-item"><input id="wantSalaryLow" type="search" role="combobox" readonly></div>
              <div class="ant-c-form-item"><input id="wantSalaryHigh" type="search" role="combobox" readonly></div>
              <div class="ant-c-form-item"><input id="wantSalaryMonths" type="search" role="combobox" readonly></div>
            </div>
          </div>
        </div>
        <div class="form-item">
          <span class="label">工作性质:</span>
          <label><input id="zp_jobtype" type="radio" name="jt" value="1">全职</label>
        </div>
        <div class="s-dialog__overlay" style="display:none">
          <label for="closed_search">请选择职位类别</label>
          <input id="closed_search" type="text" placeholder="搜索职位类别">
        </div>
      </form>
    `;
    document.body.appendChild(host);
    try {
      const byId = new Map(scanForm(host).map((m) => [m.element.id, m]));
      expect(byId.get('lp_male')?.resumePath).toBe('basic.gender');
      expect(byId.get('lp_want_city')?.resumePath).toBe('basic.location');
      expect(byId.get('wantSalaryLow')?.resumePath).toBe('jobPreference.salaryRange');
      expect(byId.get('wantSalaryHigh')?.resumePath).toBe('jobPreference.salaryRange');
      expect(byId.get('wantSalaryMonths')).toBeUndefined();
      expect(byId.get('zp_jobtype')?.resumePath).toBe('jobPreference.jobType');
      expect(byId.get('closed_search')).toBeUndefined();
    } finally {
      host.remove();
    }
  });
});

describe('live boards · 前程无忧 51job (Element UI)', () => {
  it('maps 个人优势 placeholder to basic.summary (never work.company), classifies .el-select readonly inputs as custom-select, splits nested 在校时间 range, and maps 作品链接', () => {
    const host = document.createElement('div');
    host.innerHTML = `
      <form class="el-form">
        <div class="el-form-item">
          <div class="el-form-item__content">
            <textarea id="j51_summary" class="el-textarea__inner" placeholder="介绍自己，说明自己的最大优势，让企业看到你的闪光点"></textarea>
          </div>
        </div>
        <div class="el-form-item">
          <label class="el-form-item__label">当前求职状态</label>
          <div class="el-form-item__content">
            <div class="el-select">
              <div class="el-input"><input id="j51_status" type="text" readonly class="el-input__inner" placeholder="请选择"></div>
            </div>
          </div>
        </div>
        <div class="el-form-item is-required">
          <label class="el-form-item__label">在校时间</label>
          <div class="el-form-item__content">
            <div class="el-col el-col-10">
              <div class="el-form-item"><div class="el-form-item__content"><div class="el-date-editor">
                <input id="j51_edu_s" type="text" readonly placeholder="请选择" class="el-input__inner">
              </div></div></div>
            </div>
            <div class="lineCenter el-col el-col-4">至</div>
            <div class="el-col el-col-10">
              <div class="el-form-item"><div class="el-form-item__content"><div class="el-date-editor">
                <input id="j51_edu_e" type="text" readonly placeholder="请选择" class="el-input__inner">
              </div></div></div>
            </div>
          </div>
        </div>
        <div class="el-form-item m-flex salary-item">
          <label class="el-form-item__label">期望月薪</label>
          <div class="el-form-item__content">
            <div class="el-form-item m-flex-item"><div class="el-form-item__content"><div class="el-select"><div class="el-input">
              <input id="j51_sal_min" type="text" readonly placeholder="请选择" class="el-input__inner">
            </div></div></div></div>
            <div class="el-form-item m-flex-item"><div class="el-form-item__content"><div class="el-select"><div class="el-input">
              <input id="j51_sal_max" type="text" readonly placeholder="请选择" class="el-input__inner">
            </div></div></div></div>
          </div>
        </div>
        <div class="el-form-item">
          <label class="el-form-item__label">作品链接</label>
          <div class="el-form-item__content">
            <input id="j51_portfolio" type="text" placeholder="http://" class="el-input__inner">
          </div>
        </div>
      </form>
    `;
    document.body.appendChild(host);
    try {
      const byId = new Map(scanForm(host).map((m) => [m.element.id, m]));
      expect(byId.get('j51_summary')?.resumePath).toBe('basic.summary');
      expect(byId.get('j51_status')?.resumePath).toBe('basic.jobStatus');
      expect(byId.get('j51_status')?.inputType).toBe('custom-select');
      expect(byId.get('j51_edu_s')?.resumePath).toBe('education.startDate');
      expect(byId.get('j51_edu_e')?.resumePath).toBe('education.endDate');
      expect(byId.get('j51_sal_min')?.resumePath).toBe('jobPreference.salaryRange');
      expect(byId.get('j51_sal_min')?.inputType).toBe('custom-select');
      expect(byId.get('j51_sal_max')?.resumePath).toBe('jobPreference.salaryRange');
      expect(byId.get('j51_portfolio')?.resumePath).toBe('basic.socialLinks.portfolio');
    } finally {
      host.remove();
    }
  });
});
