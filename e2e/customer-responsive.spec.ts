import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { MOCK_QR } from '../src/test/factories/customer';

/** Phase 2C: the whole order journey at every supported width, and the menu page's new parts. */

const MENU = `/t/${MOCK_QR.table1}`;
const chips = (page: Page) => page.getByRole('navigation', { name: 'Menu categories' });
const bar = (page: Page) => page.getByRole('region', { name: 'Your cart' });

/** Nothing scrolls sideways, the column is centred and at most 576px, every target is 44px. */
async function expectSoundLayout(page: Page) {
  const found = await page.evaluate(() => {
    const main = document.querySelector('main')!.getBoundingClientRect();
    const small = [...document.querySelectorAll<HTMLElement>('a, button, input, textarea')]
      .filter((element) => element.checkVisibility())
      .map((element) => {
        // The search field's target is the capsule around it.
        const target = element.matches('[type="search"]') ? element.parentElement! : element;
        const { width, height } = target.getBoundingClientRect();
        const name = element.getAttribute('aria-label') ?? element.textContent ?? element.id;
        // Rounded: a sliding cart bar measures 43.99997.
        return { name, width: Math.round(width), height: Math.round(height) };
      })
      .filter(({ width, height }) => width < 44 || height < 44);
    return {
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      column: main.width,
      offCentre: Math.abs(main.left - (document.documentElement.clientWidth - main.right)),
      small,
    };
  });
  expect(found.overflow).toBeLessThanOrEqual(0);
  expect(found.column).toBeLessThanOrEqual(576);
  expect(found.offCentre).toBeLessThanOrEqual(1);
  expect(found.small).toEqual([]);
}

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [390, 664],
  [576, 900],
  [768, 1024],
  [1024, 768],
  [1440, 900],
] as const) {
  test(`the whole order fits ${width}×${height}`, async ({ page, context }) => {
    await context.addCookies([
      { name: 'mock_scenario', value: 'cash_accepted', domain: 'localhost', path: '/' },
    ]);
    await page.setViewportSize({ width, height });
    await page.goto(MENU);
    await page.getByRole('button', { name: 'Add Dal Makhani' }).click();
    await expect(bar(page)).toContainText('1 item');
    await expect(bar(page)).toBeInViewport({ ratio: 1 });
    await expectSoundLayout(page);

    await bar(page).getByRole('link', { name: 'View cart' }).click();
    await expect(page.getByRole('listitem', { name: 'Dal Makhani' })).toBeVisible();
    await expectSoundLayout(page);
    await page.getByRole('button', { name: /^Add instructions/ }).click();
    await page.getByRole('textbox').fill('No onion, less oil, and please keep the chillies aside');
    await expectSoundLayout(page);
    await page.getByRole('button', { name: 'Save note' }).click();
    await expect(page.getByText(/^Note: No onion/)).toBeVisible();

    // Back to the menu and the cart again: nothing is lost.
    await page.getByRole('link', { name: 'Back to menu' }).click();
    await expect(bar(page)).toContainText('1 item');
    await bar(page).getByRole('link', { name: 'View cart' }).click();

    await page.getByRole('link', { name: 'Continue' }).click();
    const mobile = page.getByRole('textbox', { name: 'Mobile number' });
    await page.getByRole('textbox', { name: 'Name' }).fill('Asha Rao');
    await mobile.fill('123');
    await page.getByRole('button', { name: 'Continue to review' }).click();
    await expect(mobile).toBeFocused(); // the field to correct
    await expect(mobile).toBeInViewport({ ratio: 1 });
    await expectSoundLayout(page);
    await mobile.fill('9876543210');
    await page.getByRole('button', { name: 'Continue to review' }).click();
    await page.getByRole('button', { name: 'Review order' }).click();

    const pay = page.getByRole('button', { name: 'Pay online' });
    await expect(pay).toBeEnabled();
    if (height >= 600) await expect(pay).toBeInViewport({ ratio: 1 });
    await expectSoundLayout(page);
    await page.getByRole('button', { name: 'Cash', exact: true }).click();
    await expect(page.getByText('Payment method: Cash')).toBeVisible();
    await expectSoundLayout(page);
  });
}

/** A menu with more categories than fit one row, each with enough dishes to scroll. */
async function openLongMenu(page: Page, imageUrl?: string) {
  await page.route('**/customer/menu', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const [dish] = body.data.categories[0].items;
    body.data.categories = [
      'Starters',
      'Soups & Salads',
      'Tandoor',
      'Main Course',
      'Rice & Biryani',
      'Breads',
      'Desserts',
    ].map((name, category) => ({
      id: `cat-${category}`,
      name,
      items: Array.from({ length: category === 6 ? 1 : 5 }, (_, index) => ({
        ...dish,
        id: `item-${category}-${index}`,
        name: `${name} ${index + 1}`,
        ...(imageUrl
          ? {
              image_ref: 'f'.repeat(32),
              image: { url: imageUrl, width: 300, height: 300, content_type: 'image/webp' },
            }
          : {}),
      })),
    }));
    body.data.uncategorized = [];
    await route.fulfill({ response, json: body });
  });
  await page.goto(MENU);
  await expect(chips(page)).toBeVisible();
}

test('category chips: sticky, one marked, and they never scroll the page sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openLongMenu(page);
  const marked = chips(page).locator('[aria-current="true"]');
  await expect(marked).toHaveText('Starters');
  await expectSoundLayout(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // Scrolling the page moves the mark, and brings the marked chip into the row.
  await page
    .getByRole('heading', { name: 'Rice & Biryani' })
    .evaluate((heading) => heading.scrollIntoView());
  await expect(marked).toHaveText('Rice & Biryani');
  await expect(marked).toBeInViewport({ ratio: 1 });
  expect((await chips(page).boundingBox())!.y).toBe(0);

  // A chip takes the guest to its heading, clear of the sticky row, and is not a Back step.
  const entries = await page.evaluate(() => history.length);
  for (const name of ['Tandoor', 'Desserts']) {
    await chips(page).getByRole('link', { name }).click();
    const heading = page.getByRole('heading', { name, exact: true });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 1 });
    const row = (await chips(page).boundingBox())!;
    expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(row.y + row.height);
    await expect(marked).toHaveText(name); // Desserts is too short to reach the top
  }
  expect(await page.evaluate(() => history.length)).toBe(entries);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('moving back up by keyboard, no button hides behind the category chips', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await openLongMenu(page);
  await page.getByRole('button', { name: 'Add Tandoor 5' }).focus();
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Shift+Tab');
    const clear = await page.evaluate(() => {
      const row = document.querySelector('nav')!.getBoundingClientRect();
      return document.activeElement!.getBoundingClientRect().top >= row.bottom;
    });
    expect(clear).toBe(true);
  }
});

test('photos are 112×84 and lazy at every width; a broken one leaves a text row', async ({
  page,
}) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="100%" height="100%" fill="#8a5a3b"/></svg>`;
  await openLongMenu(page, `data:image/svg+xml,${encodeURIComponent(svg)}`);
  const photo = page.getByRole('img', { name: 'Photo of Starters 1' });
  await expect(photo).toHaveAttribute('loading', 'lazy');
  for (const width of [320, 390, 576, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await photo.boundingBox()).toMatchObject({ width: 112, height: 84 });
  }

  await page.unroute('**/customer/menu');
  await openLongMenu(page, 'http://localhost:1/missing.webp');
  await expect(page.getByRole('img', { name: 'Photo of Starters 1' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add Starters 1' })).toBeVisible();
});

test('with reduced motion the cart bar does not slide in', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(MENU);
  await page.getByRole('button', { name: 'Add Dal Makhani' }).click();
  await expect(bar(page)).toHaveCSS('animation-name', 'none');
});
