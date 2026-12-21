import { expect, test } from '@playwright/test';
import { MOCK_QR } from '../src/test/factories/customer';

/** The approved colours on real controls (Phase 2 specification §2.3 and §9.2). */
const COCOA = 'rgb(75, 48, 43)';
const PEACH = 'rgb(232, 185, 140)';

test('focus is Cocoa on light surfaces and Peach inside the Cocoa cart bar', async ({ page }) => {
  await page.goto(`/t/${MOCK_QR.table1}`);
  const add = page.getByRole('button', { name: /^Add / }).first();
  // The last category chip is just before the first dish.
  const chip = page.getByRole('navigation').getByRole('link').last();
  await chip.focus();
  await page.keyboard.press('Tab');
  await expect(add).toBeFocused();
  await expect(add).toHaveCSS('outline', `${COCOA} solid 2px`);

  await add.click();
  const cart = page.getByRole('region', { name: 'Your cart' });
  await expect(cart).toHaveCSS('background-color', COCOA);

  const link = cart.getByRole('link', { name: /View cart/ });
  await link.focus();
  const ring = await link.evaluate((element) => {
    const { outlineColor, outlineStyle, outlineOffset } = getComputedStyle(element, '::after');
    return { outlineColor, outlineStyle, inside: parseFloat(outlineOffset) < 0 };
  });
  expect(ring).toEqual({ outlineColor: PEACH, outlineStyle: 'solid', inside: true });
});
