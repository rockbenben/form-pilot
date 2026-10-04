import { describe, it, expect } from 'vitest';
import { outcomeFrom } from '@/lib/ui/message-outcome';

const t = (k: string) => `t(${k})`;

/**
 * The content script already names the failure it hit — `Storage full…`,
 * `Pick a profile first`. The popup used to print the fill path's advice
 * (`Reload the page…`) over the top of it for three different causes, because
 * the ternary that picked the message required `ok` to be true first.
 */
describe('what a surface says after an action answered', () => {
  it('keeps the actor’s own sentence on success', () => {
    expect(outcomeFrom({ ok: true, msg: 'Draft saved (9 fields)' }, t, 'popup.save.error'))
      .toEqual({ text: 'Draft saved (9 fields)', kind: 'ok' });
  });

  it('keeps the actor’s own sentence when the action failed', () => {
    const o = outcomeFrom({ ok: false, msg: 'Storage full. Clean up old drafts' }, t, 'popup.save.error');
    expect(o?.kind).toBe('error');
    expect(o?.text).toBe('Storage full. Clean up old drafts');
  });

  it('falls back only when nothing answered', () => {
    expect(outcomeFrom({ ok: false }, t, 'popup.save.error')?.text).toBe('t(popup.save.error)');
    expect(outcomeFrom(undefined, t, 'popup.save.error')?.text).toBe('t(popup.save.error)');
    expect(outcomeFrom({ ok: false, msg: '   ' }, t, 'popup.save.error')?.text).toBe('t(popup.save.error)');
  });

  it('says nothing when a success had nothing to report', () => {
    expect(outcomeFrom({ ok: true }, t, 'popup.save.error')).toBeNull();
  });

  it('ignores a message that is not text', () => {
    expect(outcomeFrom({ ok: false, msg: 7 }, t, 'popup.save.error')?.text).toBe('t(popup.save.error)');
    expect(outcomeFrom({ ok: true, msg: { a: 1 } }, t, 'popup.save.error')).toBeNull();
  });
});
