import type { FillStatus } from '@/lib/engine/adapters/types';

/**
 * The four states FormPilot paints onto a live form, and the marks it uses to
 * name them.
 *
 * These are the product's own vocabulary, so every surface that reports a fill
 * must use the same ones: the in-page result bubble, the popup summary, and
 * anything added later. The values are CSS variables, not literals — the
 * palette lives in DESIGN.md's token files (lib/ui/page-tokens.css for pages,
 * lib/ui/inject-css.ts for shadow UI), and a status colour must flip with the
 * same prefers-color-scheme as everything else.
 */
export const STATUS_COLORS: Record<FillStatus, string> = {
  filled: 'var(--fp-filled)',
  uncertain: 'var(--fp-uncertain)',
  empty: 'var(--fp-empty)',
  unrecognized: 'var(--fp-unrecognized)',
};

/**
 * The same four values as literals, for the one place a CSS variable cannot
 * reach: the ring painted onto a field of *someone else's* page, which has no
 * access to our token files.
 *
 * These must equal `--fp-filled/uncertain/empty/unrecognized` in both token
 * files — `tests/lib/ui/status-palette.test.ts` asserts it, because the last
 * time they drifted the page said neon green while the bubble said Google
 * green about the same field.
 */
export const STATUS_HEX: Record<FillStatus, string> = {
  filled: '#188038',
  uncertain: '#b06000',
  empty: '#1a73e8',
  unrecognized: '#d93025',
};
