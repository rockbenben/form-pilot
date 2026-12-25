import { describe, it, expect, beforeEach } from 'vitest';
import { fillElement } from '@/lib/engine/heuristic/fillers';

/**
 * fillCustomSelect drives JS dropdown widgets: click the trigger, then click a
 * matching option out of whatever overlay appeared. It had no tests at all.
 */
beforeEach(() => { document.body.innerHTML = ''; });

const trigger = () => {
  const t = document.createElement('div');
  t.className = 'ant-select-selector';
  document.body.appendChild(t);
  return t;
};

function overlay(opts: string[], { hidden = false } = {}): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'ant-select-dropdown';
  if (hidden) wrap.style.display = 'none';
  for (const text of opts) {
    const o = document.createElement('div');
    o.className = 'ant-select-item-option';
    o.textContent = text;
    o.addEventListener('click', () => { wrap.setAttribute('data-picked', text); });
    wrap.appendChild(o);
  }
  document.body.appendChild(wrap);
  return wrap;
}

describe('fillCustomSelect', () => {
  it('clicks the option whose text matches', async () => {
    const t = trigger();
    const panel = overlay(['北京', '上海', '广州']);
    expect(await fillElement(t, '上海', 'custom-select')).toBe(true);
    expect(panel.getAttribute('data-picked')).toBe('上海');
  });

  // Ant Design leaves a closed dropdown's panel in the DOM. Querying the whole
  // document means a stale, invisible panel from another select can win.
  it('ignores options inside a hidden overlay', async () => {
    const t = trigger();
    const stale = overlay(['上海'], { hidden: true });
    const live = overlay(['北京', '上海']);
    expect(await fillElement(t, '上海', 'custom-select')).toBe(true);
    expect(stale.getAttribute('data-picked')).toBeNull();
    expect(live.getAttribute('data-picked')).toBe('上海');
  });

  // A substring hit on an earlier option must not beat an exact hit later.
  it('prefers an exact match over a substring one', async () => {
    const t = trigger();
    const panel = overlay(['上海周边', '上海']);
    expect(await fillElement(t, '上海', 'custom-select')).toBe(true);
    expect(panel.getAttribute('data-picked')).toBe('上海');
  });

  it('reports failure when nothing matches, rather than clicking something else', async () => {
    const t = trigger();
    const panel = overlay(['北京', '广州']);
    expect(await fillElement(t, '上海', 'custom-select')).toBe(false);
    expect(panel.getAttribute('data-picked')).toBeNull();
  });

  it('opens Ant Design rc-select dropdown via mousedown on .ant-c-select-selector and picks option', async () => {
    const root = document.createElement('div');
    root.className = 'ant-c-select';
    root.innerHTML = `
      <div class="ant-c-select-selector">
        <span class="ant-c-select-selection-search">
          <input id="workStatusCode" type="search" role="combobox" readonly class="ant-c-select-selection-search-input">
        </span>
      </div>
    `;
    document.body.appendChild(root);

    let picked = '';
    const selector = root.querySelector('.ant-c-select-selector')!;
    selector.addEventListener('mousedown', () => {
      const dd = document.createElement('div');
      dd.className = 'ant-c-select-dropdown';
      for (const txt of ['离职，正在找工作', '在职，看看新机会']) {
        const opt = document.createElement('div');
        opt.className = 'ant-c-select-item-option';
        opt.textContent = txt;
        opt.addEventListener('click', () => { picked = txt; });
        dd.appendChild(opt);
      }
      document.body.appendChild(dd);
    });

    const input = document.getElementById('workStatusCode')!;
    expect(await fillElement(input, '离职', 'custom-select')).toBe(true);
    expect(picked).toBe('离职，正在找工作');
  });

  it('matches year-only BOSS .ui-select-dropdown options from YYYY-MM date values and ignores 无匹配数据', async () => {
    const root = document.createElement('div');
    root.className = 'ui-select ui-select-single';
    root.innerHTML = `
      <div class="ui-select-selection"><span class="ui-select-selected-value"></span></div>
      <div class="ui-select-dropdown" style="display:none">
        <ul><li>无匹配数据</li><li>2020</li><li>2012</li><li>2008</li></ul>
      </div>
    `;
    document.body.appendChild(root);

    let picked = '';
    const sel = root.querySelector('.ui-select-selection')!;
    const dd = root.querySelector('.ui-select-dropdown') as HTMLElement;
    sel.addEventListener('click', () => { dd.style.display = 'block'; });
    dd.querySelectorAll('li').forEach((li) => {
      li.addEventListener('click', () => { picked = li.textContent ?? ''; });
    });

    expect(await fillElement(sel, '2008-09', 'custom-select')).toBe(true);
    expect(picked).toBe('2008');
  });

  it('fills BOSS degree .ui-cascader-selection across both degree and 全日制 columns', async () => {
    document.body.innerHTML = `
      <div class="ui-cascader-selection">
        <input id="boss_deg" type="text" readonly placeholder="选择学历/学制类型">
      </div>
    `;
    const inp = document.getElementById('boss_deg')!;
    const clicks: string[] = [];
    inp.addEventListener('click', () => {
      const dd = document.createElement('div');
      dd.className = 'ui-select-dropdown';
      dd.innerHTML = `
        <div class="ui-cascader-menu">
          <ul class="ui-dropdown-list">
            <li class="ui-select-item-arrow ui-select-item">本科</li>
            <li class="ui-select-item-arrow ui-select-item">硕士</li>
          </ul>
        </div>
      `;
      dd.querySelectorAll('li').forEach((li) => {
        li.addEventListener('click', () => {
          clicks.push(li.textContent!.trim());
          const sub = document.createElement('div');
          sub.className = 'ui-cascader-menu';
          sub.innerHTML = `<ul><li class="ui-select-item">全日制</li><li class="ui-select-item">非全日制</li></ul>`;
          sub.querySelectorAll('li').forEach((s) => {
            s.addEventListener('click', () => { clicks.push(s.textContent!.trim()); });
          });
          dd.querySelector('.ui-cascader-menu')!.appendChild(sub);
        });
      });
      document.body.appendChild(dd);
    });

    expect(await fillElement(inp, '本科', 'custom-select', { resumePath: 'education.degree' })).toBe(true);
    expect(clicks).toEqual(['本科', '全日制']);
  });

  it('drives read-only BOSS decade/month datepicker (.datepicker-wrap)', async () => {
    document.body.innerHTML = `
      <div class="datepicker-wrap">
        <input id="boss_bday" type="text" readonly placeholder="请选择出生年月">
      </div>
    `;
    const inp = document.getElementById('boss_bday') as HTMLInputElement;
    let decade = 2020;
    let chosenYear = 0;

    const renderYear = (panel: HTMLElement) => {
      panel.className = 'datepicker-pannel datepicker-year';
      panel.innerHTML = `
        <div class="picker-header">
          <span class="prev"></span><span>${decade} - ${decade + 9}年</span><span class="next"></span>
        </div>
        <div class="picker-content">
          ${Array.from({ length: 10 }, (_, i) => `<span class="cell year">${decade + i}</span>`).join('')}
        </div>
      `;
      panel.querySelector('.prev')!.addEventListener('click', () => { decade -= 10; renderYear(panel); });
      panel.querySelector('.next')!.addEventListener('click', () => { decade += 10; renderYear(panel); });
      panel.querySelectorAll('.cell.year').forEach((c) => {
        c.addEventListener('click', () => {
          chosenYear = parseInt(c.textContent!, 10);
          renderMonth(panel);
        });
      });
    };

    const renderMonth = (panel: HTMLElement) => {
      panel.className = 'datepicker-pannel datepicker-month';
      const labels = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
      panel.innerHTML = `
        <div class="picker-header"><span class="month-year-btn">${chosenYear}年</span></div>
        <div class="picker-content">${labels.map((l) => `<span class="cell month">${l}</span>`).join('')}</div>
      `;
      panel.querySelectorAll('.cell.month').forEach((c, idx) => {
        c.addEventListener('click', () => {
          inp.value = `${chosenYear}-${String(idx + 1).padStart(2, '0')}`;
          panel.remove();
        });
      });
    };

    inp.addEventListener('click', () => {
      if (document.querySelector('.datepicker-pannel')) return;
      const panel = document.createElement('div');
      renderYear(panel);
      document.body.appendChild(panel);
    });

    expect(await fillElement(inp, '1987-03', 'date')).toBe(true);
    expect(inp.value).toBe('1987-03');
  });

  it('drives read-only Ant Design (.ant-c-picker) and Element UI (.el-date-editor) month pickers', async () => {
    // 1. Ant Design month panel
    document.body.innerHTML = `<div class="ant-c-picker"><input id="lp_date" type="text" readonly></div>`;
    const lpInp = document.getElementById('lp_date') as HTMLInputElement;
    let lpYear = 2026;
    const renderAnt = (dd: HTMLElement) => {
      dd.innerHTML = `
        <div class="ant-c-picker-month-panel">
          <div class="ant-c-picker-header">
            <button class="ant-c-picker-header-super-prev-btn"></button>
            <button class="ant-c-picker-year-btn">${lpYear}年</button>
            <button class="ant-c-picker-header-super-next-btn"></button>
          </div>
          <table><tr><td title="${lpYear}-03" class="ant-c-picker-cell"><div class="ant-c-picker-cell-inner">3月</div></td></tr></table>
        </div>
      `;
      dd.querySelector('.ant-c-picker-header-super-prev-btn')!.addEventListener('click', () => { lpYear -= 1; renderAnt(dd); });
      dd.querySelector(`td[title="${lpYear}-03"]`)!.addEventListener('click', () => {
        lpInp.value = `${lpYear}-03`;
        dd.remove();
      });
    };
    lpInp.addEventListener('click', () => {
      if (document.querySelector('.ant-c-picker-dropdown')) return;
      const dd = document.createElement('div');
      dd.className = 'ant-c-picker-dropdown';
      renderAnt(dd);
      document.body.appendChild(dd);
    });

    expect(await fillElement(lpInp, '2023-03', 'date')).toBe(true);
    expect(lpInp.value).toBe('2023-03');

    // 2. Element UI month panel
    document.body.innerHTML = `<div class="el-date-editor"><input id="el_date" type="text" readonly></div>`;
    const elInp = document.getElementById('el_date') as HTMLInputElement;
    let elYear = 2026;
    const renderEl = (p: HTMLElement) => {
      p.innerHTML = `
        <div class="el-date-picker__header">
          <button aria-label="前一年" class="el-date-picker__prev-btn el-icon-d-arrow-left"></button>
          <span class="el-date-picker__header-label">${elYear} 年</span>
          <button aria-label="后一年" class="el-date-picker__next-btn el-icon-d-arrow-right"></button>
        </div>
        <table class="el-month-table"><tr><td><a class="cell">九月</a></td></tr></table>
      `;
      p.querySelector('.el-icon-d-arrow-left')!.addEventListener('click', () => { elYear -= 1; renderEl(p); });
      p.querySelector('.el-month-table .cell')!.addEventListener('click', () => {
        elInp.value = `${elYear}-09`;
        p.remove();
      });
    };
    elInp.addEventListener('click', () => {
      if (document.querySelector('.el-picker-panel')) return;
      const p = document.createElement('div');
      p.className = 'el-picker-panel el-date-picker';
      renderEl(p);
      document.body.appendChild(p);
    });

    expect(await fillElement(elInp, '2024-09', 'date')).toBe(true);
    expect(elInp.value).toBe('2024-09');
  });
});
