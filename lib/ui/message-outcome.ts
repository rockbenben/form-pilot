/**
 * One row that reports what an action just did, in the same colour language
 * wherever it appears.
 *
 * This exists because of a specific bug: the popup used
 * `res?.ok && res.msg ? res.msg : fallback`, which discarded the content
 * script's accurate failure sentence (`Storage full…`, `Pick a profile first`)
 * and printed the fill path's advice (`Reload the page…`) for three different
 * causes. A message the surface already has always wins now; the fallback is
 * only for the case where nothing answered.
 */
export interface Outcome {
  text: string;
  kind: 'ok' | 'error';
  /** Re-run the action that produced this outcome. Shown only for errors. */
  retry?: () => void;
}

/**
 * How a restored draft reports itself. Two doors say it — the badge on the page
 * and the saved-pages list — and they must not disagree about what happened.
 */
export function restoredMessage(
  t: (key: string, vars?: Record<string, string | number>) => string,
  filled: number,
  total: number,
): string {
  return filled === 0
    ? t('capture.badge.restored.none', { total })
    : t('capture.badge.restored', { filled, total });
}

/** A response from the page: `{ ok }` plus the sentence the actor chose. */
export interface Answer {
  ok?: boolean;
  msg?: unknown;
}

/**
 * `fallbackKey` is what to say when the action failed and the actor sent no
 * sentence of its own — so callers pick the advice that matches the failure
 * they can actually diagnose from here.
 */
export function outcomeFrom(
  res: Answer | null | undefined,
  t: (key: string) => string,
  fallbackKey: string,
): Outcome | null {
  const msg = typeof res?.msg === 'string' ? res.msg.trim() : '';
  if (msg) return { text: msg, kind: res?.ok ? 'ok' : 'error' };
  if (res?.ok) return null;
  return { text: t(fallbackKey), kind: 'error' };
}
