import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import ToolbarToast from '@/components/capture/ToolbarToast';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

/**
 * The failure toast is the one that carries a next step (retry, clean up
 * storage). Its longest sentence measured 4867ms to read in Japanese against a
 * 4000ms timer — the door closed before the instruction could be finished.
 */
describe('ToolbarToast timers', () => {
  it('leaves a failure up until the user dismisses it', () => {
    const onDismiss = vi.fn();
    vi.useFakeTimers();
    act(() => root.render(
      <ToolbarToast message="Storage full. Clear old drafts" variant="error" actionLabel="Retry" onDismiss={onDismiss} />,
    ));
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(onDismiss).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Retry');
  });

  it('still fades a success', () => {
    const onDismiss = vi.fn();
    vi.useFakeTimers();
    act(() => root.render(<ToolbarToast message="Saved 9 fields" variant="success" onDismiss={onDismiss} />));
    act(() => { vi.advanceTimersByTime(4100); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('honours an explicit timeout for non-error variants', () => {
    const onDismiss = vi.fn();
    vi.useFakeTimers();
    act(() => root.render(
      <ToolbarToast message="Quick note" variant="info" timeoutMs={500} onDismiss={onDismiss} />,
    ));
    act(() => { vi.advanceTimersByTime(400); });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(200); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
