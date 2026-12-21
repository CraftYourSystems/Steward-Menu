import { expect, test } from '@playwright/test';
import { MOCK_QR, MOCK_RESTAURANT_NAME } from '../src/test/factories/customer';
import { renderedFonts, shiftOnFontSwap, widthsOf } from './support/fonts';

/** The approved fonts, checked on what the browser draws (Phase 2 specification §3). */

test('the restaurant name is DM Serif Display; prices are Figtree and line up', async ({
  page,
}) => {
  await page.goto(`/t/${MOCK_QR.table1}`);
  const name = page.getByRole('heading', { level: 1, name: MOCK_RESTAURANT_NAME });
  await expect(name).toBeVisible();
  expect(await renderedFonts(page, name)).toEqual(['DM Serif Display']);
  await expect(name).toHaveCSS('font-weight', '400');

  const money = page.getByText('₹220.00', { exact: true });
  expect(await renderedFonts(page, money)).toEqual(['Figtree']);
  const [ones, eights] = await widthsOf(money, ['₹111.11', '₹888.88']);
  expect(ones).toBe(eights);
});

test('fonts arriving late do not move the menu', async ({ page }) => {
  const price = page.getByText('₹220.00', { exact: true });
  // 0.1 is the Core Web Vitals limit for a good layout shift score.
  expect(await shiftOnFontSwap(page, `/t/${MOCK_QR.table1}`, price)).toBeLessThan(0.1);
});
