import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import SectionErrorBoundary from '@/components/popup/SectionErrorBoundary';

let host: HTMLDivElement;
let root: Root;
let errSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  // React logs the caught error; keep the suite output readable.
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => errSpy.mockRestore());

function Boom(): React.ReactElement {
  throw new Error('drafts.map is not a function');
}
const Fine = () => React.createElement('p', null, 'section content');

const t = (k: string) => ({
  'section.error.details': '查看技术细节',
  'section.error.copy': '复制诊断信息',
  'section.error.copied': '已复制',
  'status.export': '导出',
}[k] ?? k);

function render(resetKey: string, child: React.ReactNode, onExport?: () => void) {
  act(() => {
    root.render(
      React.createElement(SectionErrorBoundary, {
        resetKey,
        fallbackTitle: '这一页打不开',
        fallbackHint: '其余部分不受影响',
        t,
        onExport,
        children: child,
      }),
    );
  });
}

describe('SectionErrorBoundary', () => {
  it('renders children when nothing throws', () => {
    render('basic', React.createElement(Fine));
    expect(host.textContent).toContain('section content');
  });

  // The bug: one section throwing unmounted the whole Dashboard — no header,
  // no sidebar, no way to reach a section that still worked.
  it('contains a throwing section instead of unmounting the tree', () => {
    render('savedPages', React.createElement(Boom));
    expect(host.textContent).toContain('这一页打不开');
    expect(host.textContent).toContain('其余部分不受影响');
  });

  // The raw exception is for whoever debugs it, not for the person whose
  // education list will not open: it stays reachable, behind a fold.
  it('keeps the underlying message reachable but folded away', () => {
    render('savedPages', React.createElement(Boom));
    const details = host.querySelector('details');
    expect(details, 'no fold for the technical detail').toBeTruthy();
    expect(details?.open, 'the fold started open — the message is on screen').toBe(false);
    expect(details?.textContent).toContain('drafts.map is not a function');
  });

  it('offers a way to take the diagnosis with the broken pane', () => {
    const onExport = vi.fn();
    render('savedPages', React.createElement(Boom), onExport);
    const names = [...host.querySelectorAll('button')].map((b) => b.textContent);
    expect(names).toContain('复制诊断信息');
    const exportBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === '导出');
    expect(exportBtn, 'the card cannot offer a backup while the rest can').toBeTruthy();
    act(() => { exportBtn?.click(); });
    expect(onExport).toHaveBeenCalled();
  });

  it('recovers when the user picks another section', () => {
    render('savedPages', React.createElement(Boom));
    expect(host.textContent).toContain('这一页打不开');
    render('basic', React.createElement(Fine));
    expect(host.textContent).toContain('section content');
    expect(host.textContent).not.toContain('这一页打不开');
  });

  it('stays in the error state while the same section is re-rendered', () => {
    render('savedPages', React.createElement(Boom));
    render('savedPages', React.createElement(Boom));
    expect(host.textContent).toContain('这一页打不开');
  });
});
