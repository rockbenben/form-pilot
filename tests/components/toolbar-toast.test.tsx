import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createToastElement } from '@/components/toolbar/mount';

let host: HTMLDivElement;
let cleanup: (() => void) | null = null;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  cleanup?.();
  cleanup = null;
  host.remove();
  vi.useRealTimers();
});

describe('ToolbarToast timers', () => {
  it('leaves a failure up until the user dismisses it', () => {
    const onDismiss = vi.fn();
    vi.useFakeTimers();
    const t = createToastElement({
      message: 'Storage full. Clear old drafts',
      variant: 'error',
      actionLabel: 'Retry',
      onDismiss,
    });
    cleanup = t.cleanup;
    host.appendChild(t.el);
    vi.advanceTimersByTime(30_000);
    expect(onDismiss).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Retry');
  });

  it('still fades a success', () => {
    const onDismiss = vi.fn();
    vi.useFakeTimers();
    const t = createToastElement({
      message: 'Saved 9 fields',
      variant: 'success',
      onDismiss,
    });
    cleanup = t.cleanup;
    host.appendChild(t.el);
    vi.advanceTimersByTime(4100);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('honours an explicit timeout for non-error variants', () => {
    const onDismiss = vi.fn();
    vi.useFakeTimers();
    const t = createToastElement({
      message: 'Quick note',
      variant: 'info',
      timeoutMs: 500,
      onDismiss,
    });
    cleanup = t.cleanup;
    host.appendChild(t.el);
    vi.advanceTimersByTime(400);
    expect(onDismiss).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
