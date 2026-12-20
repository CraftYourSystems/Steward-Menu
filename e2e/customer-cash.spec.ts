import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { MOCK_QR, MOCK_RESTAURANT_NAME } from '../src/test/factories/customer';

/** F-06 Cash checkout against the standalone mock API. */

const MENU = `/t/${MOCK_QR.table1}`;
const ORDER_PAGE = new RegExp(`${MENU}/orders/[0-9a-f-]{36}$`);

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

/** QR → menu → cart → details → review, at a restaurant in `scenario`. */
async function reachReview(page: Page, context: BrowserContext, scenario: string) {
  await context.addCookies([
    { name: 'mock_scenario', value: scenario, domain: 'localhost', path: '/' },
  ]);
  await page.goto(MENU);
  await expect(page.getByRole('heading', { level: 1, name: MOCK_RESTAURANT_NAME })).toBeVisible();
  await page.getByRole('button', { name: 'Add Dal Makhani' }).click();
  await expect(page.getByRole('button', { name: 'Add Dal Makhani' })).toBeEnabled();
  await page.goto(`${MENU}/details`);
  await page.getByRole('textbox', { name: 'Name' }).fill('Asha Rao');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill('98765 43210');
  await page.getByRole('button', { name: 'Continue to review' }).click();
  await page.getByRole('button', { name: 'Review order' }).click();
  await expect(page.getByRole('region', { name: 'Amounts' })).toContainText('Total₹231.00');
}

test('Cash places the order and shows it; going back returns to the order', async ({
  page,
  context,
}) => {
  await reachReview(page, context, 'cash_accepted');
  await expect(page.getByRole('button', { name: 'Pay online' })).toBeEnabled();
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: 'Cash' }).click();

  await expect(page).toHaveURL(ORDER_PAGE);
  await expect(page.getByText('Payment method: Cash')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Amounts' })).not.toContainText(/paid/i);
  await expectNoAxeViolations(page);

  await page.goto(`${MENU}/checkout`);
  await expect(page).toHaveURL(ORDER_PAGE);
  // Back in the browser, without a reload, never offers the order again.
  await page.goBack();
  await expect(page.getByRole('button', { name: /^(Cash|Pay)/ })).toHaveCount(0);
});

test('a Cash-only restaurant offers only Cash', async ({ page, context }) => {
  await reachReview(page, context, 'cash_only');
  await expect(page.getByRole('button', { name: /^Pay/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Cash' }).click();
  await expect(page).toHaveURL(ORDER_PAGE);
});
