import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { MOCK_QR, MOCK_RESTAURANT_NAME } from '../../src/test/factories/customer';
import type { MockScenario } from '../../src/test/msw/mock-scenario';
import { capture } from './capture';
import { VISUAL_NOW } from './now';

/*
 * Screenshots of the customer application at every viewport of
 * `playwright.visual.config.ts`. The first baselines show the UI before the
 * redesign, known problems included; they do not claim that it is right.
 * Each test proves its content rendered before it is captured.
 */

const MENU = `/t/${MOCK_QR.table1}`;
const RETURN = new RegExp(`${MENU}/payment/return(\\?.*)?$`);
const ORDER_PAGE = new RegExp(`${MENU}/orders/([0-9a-f-]{36})$`);
const MOCK_API = 'http://localhost:8798';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(VISUAL_NOW);
  // The mock API numbers tokens across all tests, so the number depends on test order.
  await page.route('**/customer/orders/*', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body.data) body.data.token_number = '7';
    await route.fulfill({ response, json: body });
  });
});

async function setScenario(context: BrowserContext, scenario: MockScenario) {
  await context.addCookies([
    { name: 'mock_scenario', value: scenario, domain: 'localhost', path: '/' },
  ]);
}

async function openMenu(page: Page) {
  await page.goto(MENU);
  await expect(page.getByRole('heading', { level: 1, name: MOCK_RESTAURANT_NAME })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Mains' })).toBeVisible();
}

/** Two Dal Makhani and one Masala Chaas in the cart. */
async function fillCart(page: Page) {
  await openMenu(page);
  for (const dish of ['Dal Makhani', 'Dal Makhani', 'Masala Chaas']) {
    const add = page.getByRole('button', { name: `Add ${dish}` });
    await add.click();
    await expect(add).toBeEnabled();
  }
  await expect(page.getByText('2 in cart')).toBeVisible();
}

async function reachCheckout(page: Page) {
  await fillCart(page);
  await page.goto(`${MENU}/details`);
  await page.getByRole('textbox', { name: 'Name' }).fill('Asha Rao');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill('98765 43210');
  await page.getByRole('button', { name: 'Continue to review' }).click();
  await expect(page.getByRole('heading', { name: 'Ready to review?' })).toBeVisible();
}

async function reachReview(page: Page) {
  await reachCheckout(page);
  await page.getByRole('button', { name: 'Review order' }).click();
  await expect(page.getByRole('region', { name: 'Amounts' })).toContainText('Total₹525.00');
}

async function payAndChoose(page: Page, choice: string) {
  await page.getByRole('button', { name: 'Pay', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Mock payment' })).toBeVisible();
  await page.getByRole('button', { name: choice, exact: true }).click();
}

const status = (page: Page) => page.getByRole('status', { name: 'Current status' });

test.describe('menu', () => {
  test('menu', async ({ page }) => {
    await openMenu(page);
    await capture(page, 'menu');
  });

  test('with dishes in the cart: the cart bar', async ({ page }) => {
    await fillCart(page);
    await capture(page, 'menu-with-cart', { fullPage: true });
  });

  test('with photos, long names and enough dishes to scroll', async ({ page }) => {
    const photo = (width: number, height: number) =>
      `data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#8a5a3b"/><circle cx="50%" cy="50%" r="${Math.min(width, height) / 2.4}" fill="#f4efe6"/></svg>`,
      )}`;
    await page.route('**/customer/menu', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const [dal] = body.data.categories[0].items;
      body.data.categories[0].items = Array.from({ length: 8 }, (_, index) => {
        const [width, height] = index % 2 === 0 ? [1200, 800] : [800, 1200];
        return {
          ...dal,
          id: index === 0 ? dal.id : `item-photo-${index}`,
          name:
            index === 0
              ? dal.name
              : index === 1
                ? 'Slow-cooked Hyderabadi Vegetable Dum Biryani with Mirchi ka Salan'
                : `House Special ${index}`,
          ...(index % 3 === 2
            ? {}
            : {
                image_ref: 'f'.repeat(32),
                image: { url: photo(width!, height!), width, height, content_type: 'image/webp' },
              }),
        };
      });
      await route.fulfill({ response, json: body });
    });
    await openMenu(page);
    await expect(page.getByRole('img', { name: 'Photo of Dal Makhani' })).toBeVisible();
    await page.getByRole('button', { name: 'Add Dal Makhani' }).click();
    await expect(page.getByText('1 in cart')).toBeVisible();
    await capture(page, 'menu-photos', { fullPage: true });
  });

  test('search with no match', async ({ page }) => {
    await openMenu(page);
    await page.getByRole('searchbox', { name: 'Search dishes' }).fill('pizza');
    await expect(page.getByRole('heading', { name: 'No dishes match' })).toBeVisible();
    await capture(page, 'menu-no-match');
  });

  test('while a dish is being added: Add is disabled', async ({ page }) => {
    await openMenu(page);
    await page.route('**/customer/cart/**', () => {}); // never answered
    await page.getByRole('button', { name: 'Add Dal Makhani' }).click();
    await expect(page.getByRole('button', { name: 'Add Paneer Tikka' })).toBeDisabled();
    await capture(page, 'menu-adding');
  });

  test('loading', async ({ page }) => {
    await page.route('**/customer/menu', () => {}); // never answered
    await page.goto(MENU);
    await expect(page.getByText('Loading the menu…')).toBeAttached();
    await capture(page, 'menu-loading', { loading: true });
  });

  for (const [name, scenario, heading] of [
    ['menu-empty', 'empty', "The menu isn't available yet"],
    ['menu-error', 'server_error', "We couldn't load the menu"],
  ] as const) {
    test(scenario, async ({ page, context }) => {
      await setScenario(context, scenario);
      await page.goto(MENU);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 15_000 });
      await capture(page, name);
    });
  }

  test('a table that is not taking orders', async ({ page }) => {
    await page.goto(`/t/${MOCK_QR.inactive}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Table unavailable' })).toBeVisible();
    await capture(page, 'table-unavailable');
  });
});

test.describe('cart and details', () => {
  test('cart', async ({ page }) => {
    await fillCart(page);
    await page.goto(`${MENU}/cart`);
    await expect(page.getByRole('listitem', { name: 'Masala Chaas' })).toBeVisible();
    await capture(page, 'cart');
  });

  test('empty cart', async ({ page }) => {
    await openMenu(page);
    await page.goto(`${MENU}/cart`);
    await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible();
    await capture(page, 'cart-empty');
  });

  test('a dish in the cart became unavailable', async ({ page, context }) => {
    await fillCart(page);
    await setScenario(context, 'dal_unavailable');
    await page.goto(`${MENU}/cart`);
    await expect(page.getByRole('listitem', { name: 'Dal Makhani' })).toContainText('Unavailable');
    await capture(page, 'cart-unavailable');
  });

  test('details', async ({ page }) => {
    await fillCart(page);
    await page.goto(`${MENU}/details`);
    await expect(page.getByRole('textbox', { name: 'Mobile number' })).toBeVisible();
    await capture(page, 'details');
  });

  test('details with errors', async ({ page }) => {
    await fillCart(page);
    await page.goto(`${MENU}/details`);
    await page.getByRole('textbox', { name: 'Mobile number' }).fill('123');
    await page.getByRole('button', { name: 'Continue to review' }).click();
    await expect(page.getByRole('textbox', { name: 'Mobile number' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await capture(page, 'details-errors');
  });
});

test.describe('checkout and payment', () => {
  test('before Review', async ({ page }) => {
    await reachCheckout(page);
    await capture(page, 'checkout');
  });

  test('reviewed, pay online', async ({ page }) => {
    await reachReview(page);
    await expect(page.getByRole('button', { name: 'Pay', exact: true })).toBeEnabled();
    await capture(page, 'checkout-reviewed', { fullPage: true });
  });

  test('reviewed, online or Cash', async ({ page, context }) => {
    await setScenario(context, 'cash_accepted');
    await reachReview(page);
    await expect(page.getByRole('button', { name: 'Cash', exact: true })).toBeEnabled();
    await capture(page, 'checkout-cash', { fullPage: true });
  });

  test('payment return: confirming', async ({ page }) => {
    await reachReview(page);
    await payAndChoose(page, 'Leave pending');
    await expect(page).toHaveURL(RETURN);
    await expect(page.getByRole('heading', { name: 'Confirming payment…' })).toBeVisible();
    await capture(page, 'payment-confirming');
  });

  test('payment return: not completed', async ({ page }) => {
    await reachReview(page);
    await payAndChoose(page, 'Fail');
    await expect(page).toHaveURL(RETURN);
    await expect(page.getByRole('heading', { name: 'Payment not completed' })).toBeVisible();
    await capture(page, 'payment-failed');
  });
});

test.describe('order', () => {
  test('placed, then being prepared', async ({ page }) => {
    await reachReview(page);
    await payAndChoose(page, 'Pay successfully');
    await expect(page).toHaveURL(ORDER_PAGE);
    await expect(status(page)).toContainText('Order received');
    await expect(page.getByLabel('Token 7')).toBeVisible();
    await expect(page.getByText('Live updates on')).toBeVisible();
    await capture(page, 'order-placed', { fullPage: true });

    const ref = ORDER_PAGE.exec(page.url())![1]!;
    const moved = await page.request.post(`${MOCK_API}/mock-control/orders/${ref}/advance`);
    expect(moved.ok()).toBe(true);
    await expect(status(page)).toContainText('Being prepared');
    await capture(page, 'order-preparing');
  });

  test('placed with Cash', async ({ page, context }) => {
    await setScenario(context, 'cash_accepted');
    await reachReview(page);
    await page.getByRole('button', { name: 'Cash', exact: true }).click();
    await expect(page).toHaveURL(ORDER_PAGE);
    await expect(page.getByText('Payment method: Cash')).toBeVisible();
    await expect(page.getByText('Live updates on')).toBeVisible();
    await capture(page, 'order-cash', { fullPage: true });
  });

  test('a link that no longer opens', async ({ page }) => {
    await page.goto(`${MENU}/orders/00000000-0000-4000-8000-999999999999`);
    await expect(
      page.getByRole('heading', { name: "This order link isn't available" }),
    ).toBeVisible();
    await capture(page, 'order-unavailable');
  });
});
