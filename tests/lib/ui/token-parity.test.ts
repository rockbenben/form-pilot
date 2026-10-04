import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

/**
 * One Chrome palette, two files.
 *
 * The page surfaces (popup, dashboard) read `lib/ui/page-tokens.css`; the UI
 * injected into someone else's page reads the tokens declared on `.fp-scope` in
 * `lib/ui/inject-css.ts`. They cannot import each other — one is Tailwind's
 * `@theme` input, the other a string inside a shadow root — so the same palette
 * is written down twice, and DESIGN.md is the contract that says what it is.
 *
 * That duplication already drifted once: the injected layer's dark `--fp-sunken`
 * sat at `#252525` while the pages used `#292a2d`, and the doc's table named
 * neither correctly. A token someone reaches for by name must mean the same
 * colour on both sides, so this pins:
 *   1. every name defined in both files has the same value, light and dark;
 *   2. the vocabulary split (four names exist on one side only) is exactly the
 *      documented one, so a role can never be silently re-named in one file;
 *   3. the two documented role pairs really do agree where Chrome says they
 *      should.
 */

const norm = (v: string) => v.replace(/\s+/g, '');

/** Split a token file into its light block and its dark block. */
function blocks(source: string, darkAnchor: RegExp) {
  const at = source.search(darkAnchor);
  const pairs = (s: string) => {
    const out: Record<string, string> = {};
    for (const m of s.matchAll(/(--fp-[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
    return out;
  };
  return at < 0 ? { light: pairs(source), dark: {} } : { light: pairs(source.slice(0, at)), dark: pairs(source.slice(at)) };
}

const PAGE = fs.readFileSync('lib/ui/page-tokens.css', 'utf8');
const INJECT = fs.readFileSync('lib/ui/inject-css.ts', 'utf8');
const page = blocks(PAGE, /prefers-color-scheme:\s*dark/);
const inject = blocks(INJECT, /prefers-color-scheme:\s*dark/);

/** Names only one file defines — each entry is a role with two spellings, or a
 *  role that surface genuinely does not have. */
const PAGE_ONLY = ['--fp-canvas', '--fp-danger-line', '--fp-ink2', '--fp-ink3', '--fp-success-bg', '--fp-warn-line'];
const INJECT_ONLY = ['--fp-ink-2', '--fp-ink-3', '--fp-shadow', '--fp-surface'];

describe('the two token sources are one palette', () => {
  it('defines the vocabulary each side claims', () => {
    expect(Object.keys(page.light).filter((k) => !(k in inject.light)).sort()).toEqual(PAGE_ONLY);
    expect(Object.keys(inject.light).filter((k) => !(k in page.light)).sort()).toEqual(INJECT_ONLY);
  });

  for (const mode of ['light', 'dark'] as const) {
    it(`keeps shared tokens equal in ${mode}`, () => {
      const shared = Object.keys(inject[mode]).filter((k) => k in page[mode]);
      expect(shared.length, `${mode}: nothing to compare`).toBeGreaterThan(15);
      const drift = shared
        .filter((k) => norm(page[mode][k]) !== norm(inject[mode][k]))
        .map((k) => `${k}: page=${page[mode][k]} inject=${inject[mode][k]}`);
      expect(drift, `drifted in ${mode}:\n${drift.join('\n')}`).toEqual([]);
    });
  }

  it('maps the role pairs the docs name', () => {
    // Page canvas and injected surface are the same role in light mode; in dark
    // they are deliberately different, because a floating card sits *above* the
    // page ground in Chrome's dark theme rather than being the page ground.
    expect(page.light['--fp-canvas']).toBe(inject.light['--fp-surface']);
    expect(page.dark['--fp-canvas']).not.toBe(inject.dark['--fp-surface']);
    expect(page.light['--fp-ink2']).toBe(inject.light['--fp-ink-2']);
    expect(page.dark['--fp-ink2']).toBe(inject.dark['--fp-ink-2']);
    expect(page.light['--fp-ink3']).toBe(inject.light['--fp-ink-3']);
    expect(page.dark['--fp-ink3']).toBe(inject.dark['--fp-ink-3']);
  });

});
