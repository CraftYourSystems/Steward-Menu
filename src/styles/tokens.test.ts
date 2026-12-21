// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const appCssPath = resolve(dirname(fileURLToPath(import.meta.url)), '../app/globals.css');

async function buildCss(candidates: string[]): Promise<string> {
  const compiler = await compile(await readFile(appCssPath, 'utf8'), {
    base: dirname(appCssPath),
    loadStylesheet: async (id, base) => {
      const path =
        id === 'tailwindcss' ? require.resolve('tailwindcss/index.css') : resolve(base, id);
      return { path, base: dirname(path), content: await readFile(path, 'utf8') };
    },
  });
  return compiler.build(candidates);
}

describe('design tokens', () => {
  it('removes the Tailwind default palette', async () => {
    const css = await buildCss(['bg-blue-500', 'text-gray-700', 'bg-green-500', 'bg-red-600']);
    expect(css).not.toMatch(/\.bg-blue-500|\.text-gray-700|\.bg-green-500|\.bg-red-600/);
  });

  it('exposes Steward semantic tokens as utilities', async () => {
    const css = await buildCss(['bg-brand', 'text-text-muted', 'text-danger', 'bg-payment']);
    expect(css).toContain('.bg-brand');
    expect(css).toContain('var(--color-brand)');
    expect(css).toContain('.text-danger');
    expect(css).toContain('.bg-payment');
  });
});

/** The value behind a semantic token, following `var()` down to the primitive. */
async function readTokens(): Promise<(name: string) => string> {
  const css = (
    await Promise.all([
      readFile(appCssPath, 'utf8'),
      readFile(resolve(dirname(appCssPath), '../styles/tokens.css'), 'utf8'),
    ])
  ).join('\n');
  const values = new Map(
    [...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]),
  );
  const read = (name: string): string => {
    const value = values.get(name);
    if (!value) throw new Error(`No token ${name}`);
    const next = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    return next ? read(next) : value;
  };
  return (name) => read(`--color-${name}`);
}

/** WCAG 2.x contrast of two `#rrggbb` colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
      const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
      return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Phase 2 specification §9.1: every pair the design uses. */
describe('contrast', () => {
  it.each([
    ['text', 'background'],
    ['text', 'surface'],
    ['text', 'surface-muted'],
    ['text', 'accent-subtle'],
    ['text-muted', 'background'],
    ['text-muted', 'surface'],
    ['text-muted', 'surface-muted'],
    ['text-muted', 'disabled'],
    ['action-contrast', 'action'],
    ['action-contrast', 'action-hover'],
    ['payment-contrast', 'payment'],
    ['payment-contrast', 'payment-hover'],
    ['brand-contrast', 'brand'],
    ['brand-contrast', 'brand-hover'],
    ['nav-text', 'nav'],
    ['nav-text', 'nav-hover'],
    ['nav-muted', 'nav'],
    ['brand', 'accent'],
    ['brand', 'accent-subtle'],
    ['link', 'background'],
    ['link', 'surface'],
    ['link', 'surface-muted'],
    ['text-inverse', 'danger'],
    ['text-inverse', 'danger-hover'],
    ...['success', 'warning', 'danger', 'info'].flatMap((status) => [
      [status, 'background'],
      [status, 'surface'],
      [status, `${status}-subtle`],
    ]),
  ] as [string, string][])('%s text on %s reaches 4.5:1', async (foreground, background) => {
    const token = await readTokens();
    expect(contrast(token(foreground), token(background))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['focus', 'background'],
    ['focus', 'surface'],
    ['focus', 'accent-subtle'],
    ['focus-inverse', 'brand'],
    ['border-control', 'surface'],
    ['border-control', 'background'],
  ])('%s against %s reaches 3:1', async (edge, background) => {
    const token = await readTokens();
    expect(contrast(token(edge), token(background))).toBeGreaterThanOrEqual(3);
  });
});
