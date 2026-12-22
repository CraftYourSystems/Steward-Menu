import { expect, type Page } from '@playwright/test';

type CaptureOptions = {
  /** Also compare the whole page, for content below the first screen. */
  fullPage?: boolean;
  /** The state under test is a loading state, so `aria-busy` is expected. */
  loading?: boolean;
};

/**
 * Compares the page with its baseline(s) once it is really ready. Callers first
 * assert the content that proves the intended screen rendered; this then checks
 * that nothing is loading and that every font and image arrived, and fails if one
 * did not, so a fallback font or a broken image never becomes a baseline.
 */
export async function capture(page: Page, name: string, options: CaptureOptions = {}) {
  if (!options.loading) await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await page.mouse.move(0, 0); // no hover style left by the last click
  await page.evaluate(async () => {
    await document.fonts.ready;
    // next/font also declares `local(Arial)` stand-ins, which Linux does not have.
    const faces = [...document.fonts].filter((face) => !/ Fallback"?$/.test(face.family));
    if (!faces.some((face) => face.status === 'loaded')) throw new Error('No web font loaded.');
    if (faces.some((face) => face.status === 'error')) throw new Error('A web font failed.');
    await Promise.all(
      [...document.images].map((image) => {
        image.loading = 'eager';
        return image.decode();
      }),
    );
    // A bar still sliding in is drawn on its own layer, so its text and shadow rasterise
    // slightly differently (1 in 200 desktop runs). Endless ones, like the step pulse, are frozen by
    // the screenshot itself.
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished),
    );
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });

  // The viewport shot is the main check: it shows sticky elements and what is cut off.
  await expect(page).toHaveScreenshot(`${name}.png`);
  if (options.fullPage) {
    // Not Playwright's `fullPage`: each such capture shifts the scroll position, and a sticky
    // element (the cart bar, the checkout footer) moves with it, so the image depended on how
    // many captures came before. In a window as tall as the page there is nothing to scroll.
    const viewport = page.viewportSize()!;
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({
      width: viewport.width,
      height: Math.max(viewport.height, height),
    });
    await expect(page).toHaveScreenshot(`${name}-full.png`);
    await page.setViewportSize(viewport);
  }
}
