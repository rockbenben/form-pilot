import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import ResultBubble from '@/components/toolbar/ResultBubble';
import type { FillResult } from '@/lib/engine/adapters/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const t = (key: string, vars?: Record<string, string | number>) => {
  const table: Record<string, string> = {
    'toolbar.result': '填写结果',
    'toolbar.filled': '已填',
    'toolbar.uncertain': '待确认',
    'toolbar.empty': '资料里没有',
    'bubble.locate': '定位到输入框',
    'bubble.fix': `去资料里补这 ${vars?.n ?? 0} 项`,
    'dialog.dismiss': '知道了',
    'import.close': '关闭',
  };
  return table[key] ?? key;
};

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('ResultBubble click-to-locate', () => {
  it('scrolls to and focuses the target input when a missing/uncertain item is clicked', () => {
    const input = document.createElement('input');
    input.scrollIntoView = vi.fn();
    input.focus = vi.fn();
    document.body.appendChild(input);

    const result: FillResult = {
      filled: 2,
      uncertain: 1,
      empty: 1,
      unrecognized: 0,
      items: [
        { element: input, resumePath: 'basic.name', label: '姓名', status: 'empty', confidence: 0, source: 'heuristic' },
        { resumePath: 'basic.gender', label: '性别', status: 'uncertain', confidence: 0.5, source: 'heuristic' },
      ],
    };

    act(() => {
      root.render(<ResultBubble result={result} onClose={() => {}} t={t} />);
    });

    const locateBtn = host.querySelector<HTMLButtonElement>('button[title="定位到输入框"]');
    expect(locateBtn).toBeTruthy();
    expect(locateBtn?.textContent).toContain('姓名');

    act(() => {
      locateBtn!.click();
    });

    expect(input.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    expect(input.focus).toHaveBeenCalledWith({ preventScroll: true });

    input.remove();
  });
});
