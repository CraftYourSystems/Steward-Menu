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

/** The open checkout, shown with `dishes` lines: the layout is under test, not the amounts. */
async function showDishes(page: Page, dishes: number) {
  await page.unroute('**/customer/checkout');
  await page.route('**/customer/checkout', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const [line] = body.data.lines;
    body.data.lines = Array.from({ length: dishes }, (_, index) => ({
      ...line,
      name: `${line.name} ${index + 1}`,
    }));
    await route.fulfill({ response, json: body });
  });
  await page.reload();
  await expect(page.getByText(`Dal Makhani ${dishes}`)).toBeAttached();
}

/** The Totals (the Amounts card's, then the footer's), and which are wholly on screen, uncovered. */
async function totals(page: Page) {
  return page.locator('dt', { hasText: /^Total$/ }).evaluateAll((labels) =>
    labels.map((label) => {
      const row = label.parentElement!;
      const box = row.getBoundingClientRect();
      const uncovered = [box.top + 1, box.bottom - 1].every((y) =>
        [box.left + 1, box.right - 1].every((x) => row.contains(document.elementFromPoint(x, y))),
      );
      return { text: row.textContent, inView: uncovered };
    }),
  );
}

const SCREENS = [
  [390, 844],
  [390, 664],
  [768, 1024],
  [1024, 768],
] as const;

for (const [methods, scenario, cashButtons] of [
  ['online and Cash', 'cash_accepted', 1],
  ['online only', 'default', 0],
] as const) {
  test(`the Total is in the first view: ${methods}`, async ({ page, context }) => {
    await reachReview(page, context, scenario);
    for (const dishes of [2, 10]) {
      for (const [width, height] of SCREENS) {
        await test.step(`${width}×${height}, ${dishes} dishes`, async () => {
          await page.setViewportSize({ width, height });
          await showDishes(page, dishes);
          await expect(page.getByRole('button', { name: 'Cash' })).toHaveCount(cashButtons);

          expect(await page.evaluate(() => window.scrollY)).toBe(0);
          const [card, footer] = await totals(page);
          expect(footer).toEqual({ text: 'Total₹231.00', inView: true });
          expect(card?.text).toBe(footer?.text);
        });
      }
    }
  });
}

test('on a short screen the checkout footer scrolls with the page', async ({ page, context }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await reachReview(page, context, 'cash_accepted');
  await showDishes(page, 10);
  expect((await totals(page)).map((total) => total.inView)).toEqual([false, false]);
  await expect(page.getByRole('button', { name: 'Pay online' })).not.toBeInViewport();

  // Every amount and action is reached by scrolling, and nothing covers it.
  const amounts = page.getByRole('region', { name: 'Amounts' });
  await amounts.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  expect((await totals(page))[0]?.inView).toBe(true);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.getByRole('button', { name: 'Pay online' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Cash' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Choosing Cash places your order now.')).toBeInViewport({ ratio: 1 });
});
