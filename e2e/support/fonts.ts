import { expect, type Locator, type Page } from '@playwright/test';

/** The fonts the browser really drew `target` with, not the ones the CSS asks for. */
export async function renderedFonts(page: Page, target: Locator): Promise<string[]> {
  await page.evaluate(() => document.fonts.ready);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const handle = await target.elementHandle();
  await handle!.evaluate((element) => element.setAttribute('data-font-probe', ''));
  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: '[data-font-probe]',
  });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  await handle!.evaluate((element) => element.removeAttribute('data-font-probe'));
  await cdp.detach();
  // Figtree is one variable file that names itself after its lightest weight.
  return fonts.map((font) => font.familyName.replace(/ Light$/, ''));
}

/** The width of each text inside `money`, a rendered `Money`, whose own text is then restored. */
export function widthsOf(money: Locator, texts: string[]): Promise<number[]> {
  return money.evaluate((element, values) => {
    const original = element.textContent;
    const widths = values.map((value) => {
      element.textContent = value;
      return element.getBoundingClientRect().width;
    });
    element.textContent = original;
    return widths;
  }, texts);
}

/**
 * Opens `path` with every font held back, waits for `content` in the fallback
 * fonts, then lets the fonts in. Returns the layout shift that the swap caused.
 */
export async function shiftOnFontSwap(page: Page, path: string, content: Locator): Promise<number> {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let requested = 0;
  await page.route('**/*.woff2', async (route) => {
    requested += 1;
    await held;
    await route.continue();
  });
  await page.goto(path, { waitUntil: 'commit' });
  await expect(content).toBeVisible();
  await page.evaluate(() => {
    const shifts: number[] = [];
    Object.assign(window, { fontShifts: shifts });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) shifts.push((entry as LayoutShift).value);
    }).observe({ type: 'layout-shift' });
  });
  release();
  await page.waitForLoadState('load');
  await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe('loaded');
  await expect.poll(() => page.evaluate(() => document.fonts.check('16px Figtree'))).toBe(true);
  expect(requested).toBeGreaterThan(0);
  return page.evaluate(
    () =>
      new Promise<number>((resolve) =>
        requestAnimationFrame(() =>
          setTimeout(() => {
            const { fontShifts } = window as unknown as { fontShifts: number[] };
            resolve(fontShifts.reduce((sum, value) => sum + value, 0));
          }, 100),
        ),
      ),
  );
}

type LayoutShift = PerformanceEntry & { value: number };
