import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { STATUS_HEX } from '@/lib/ui/field-status';

/**
 * The four states have to be one vocabulary.
 *
 * DESIGN.md says the same four colours name the same four outcomes in the page
 * highlight, the result bubble, the popup bar and the dashboard. The first
 * three read `STATUS_COLORS` / the token variables; the page highlight is
 * inline CSS on someone else's DOM and can only take literals — and those
 * literals had drifted to Tailwind's neon green, amber and red, so a field the
 * page painted `#4ade80` was called 「已填」 in `#188038` a moment later.
 *
 * This test is the seam: literals are allowed in exactly one file, and they
 * have to equal what both token files say.
 */
const ROOT = path.resolve(__dirname, '../../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const TOKEN_VARS = {
  filled: '--fp-filled',
  uncertain: '--fp-uncertain',
  empty: '--fp-empty',
  unrecognized: '--fp-unrecognized',
} as const;

function firstLightBlock(src: string): string {
  // The light values live in the first `:root` / `.fp-scope` block, before any
  // `prefers-color-scheme` override.
  const at = src.search(/@media \(prefers-color-scheme: dark\)/);
  return at < 0 ? src : src.slice(0, at);
}

function hexOf(src: string, variable: string): string | null {
  const m = firstLightBlock(src).match(new RegExp(variable + '\\s*:\\s*(#[0-9a-fA-F]{3,8})\\s*;'));
  return m ? m[1].toLowerCase() : null;
}

describe('fill-status palette is one vocabulary', () => {
  const pages = read('lib/ui/page-tokens.css');
  const inject = read('lib/ui/inject-css.ts');

  it('finds all four variables in both token files', () => {
    // Without this the loop below could pass vacuously on a renamed variable.
    for (const [src, name] of [[pages, 'page-tokens.css'], [inject, 'inject-css.ts']] as const) {
      for (const v of Object.values(TOKEN_VARS)) {
        expect(hexOf(src, v), `${name} ${v}`).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it('keeps STATUS_HEX equal to the tokens', () => {
    for (const [status, variable] of Object.entries(TOKEN_VARS)) {
      const key = status as keyof typeof STATUS_HEX;
      const fromPages = hexOf(pages, variable);
      const fromInject = hexOf(inject, variable);
      expect(fromPages, `${variable} in page-tokens.css`).toBe(fromInject);
      expect(STATUS_HEX[key].toLowerCase(), `STATUS_HEX.${key}`).toBe(fromPages);
    }
  });

  it('keeps hex literals out of the content script', () => {
    const src = read('entrypoints/content.ts');
    const hits = [...src.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]);
    expect(hits, `content.ts must take colours from STATUS_HEX, found ${hits.join(', ')}`).toEqual([]);
  });

  it('never rings an unrecognised field', () => {
    // The search box and the captcha were painted in the danger colour, which
    // reads as a failure on a page that was never ours to fill.
    const src = read('entrypoints/content.ts');
    const block = src.slice(src.indexOf('function applyFieldHighlights'));
    expect(block).toMatch(/unrecognized'\s*\?\s*''/);
    expect(block).not.toMatch(/unrecognized:\s*'0 0 0/);
  });
});
