import { expect, test, type Page } from '@playwright/test';
import { MOCK_QR, MOCK_RESTAURANT_NAME } from '../src/test/factories/customer';

/**
 * Layout checks for the customer pages at the configured viewport. They run in
 * every Playwright project, so the `mobile-chromium` project (Pixel 7) proves
 * the customer flow fits a phone screen: nothing scrolls sideways, and the
 * page can still be zoomed.
 */

async function expectFitsViewport(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

test('the menu fits the viewport without horizontal scrolling', async ({ page }) => {
  await page.goto(`/t/${MOCK_QR.table1}`);
  await expect(page.getByRole('heading', { level: 1, name: MOCK_RESTAURANT_NAME })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Mains' })).toBeVisible();
  await expectFitsViewport(page);
});

test('entry problem states fit the viewport', async ({ page }) => {
  await page.goto(`/t/${MOCK_QR.inactive}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Table unavailable' })).toBeVisible();
  await expectFitsViewport(page);
});

test('pinch-zoom is never disabled', async ({ page }) => {
  await page.goto(`/t/${MOCK_QR.table1}`);
  const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
  expect(viewport).not.toMatch(/user-scalable\s*=\s*(no|0)/i);
  expect(viewport).not.toMatch(/maximum-scale\s*=\s*1(\.0)?\b/i);
});

test('the cart page fits the viewport without horizontal scrolling', async ({ page }) => {
  await page.goto(`/t/${MOCK_QR.table1}`);
  await page.getByRole('button', { name: 'Add Dal Makhani' }).click();
  await expect(page.getByText('1 in cart')).toBeVisible();
  await page.goto(`/t/${MOCK_QR.table1}/cart`);
  await expect(page.getByRole('listitem', { name: 'Dal Makhani' })).toBeVisible();
  await expectFitsViewport(page);
});

test('the payment page fits the viewport without horizontal scrolling', async ({ page }) => {
  await page.goto(`/t/${MOCK_QR.table1}`);
  await page.getByRole('button', { name: 'Add Dal Makhani' }).click();
  await expect(page.getByText('1 in cart')).toBeVisible();
  await page.goto(`/t/${MOCK_QR.table1}/details`);
  await page.getByRole('textbox', { name: 'Name' }).fill('Asha Rao');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill('9876543210');
  await page.getByRole('button', { name: 'Continue to review' }).click();
  await page.getByRole('button', { name: 'Review order' }).click();
  await page.getByRole('button', { name: 'Pay' }).click();
  await page.getByRole('button', { name: 'Fail' }).click();
  await expect(page.getByRole('heading', { name: 'Payment not completed' })).toBeVisible();
  await expectFitsViewport(page);
});

test('the order page fits the viewport without horizontal scrolling', async ({ page }) => {
  await page.goto('/t/' + MOCK_QR.table1);
  await page.getByRole('button', { name: 'Add Dal Makhani' }).click();
  await expect(page.getByText('1 in cart')).toBeVisible();
  await page.goto('/t/' + MOCK_QR.table1 + '/details');
  await page.getByRole('textbox', { name: 'Name' }).fill('Asha Rao');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill('9876543210');
  await page.getByRole('button', { name: 'Continue to review' }).click();
  await page.getByRole('button', { name: 'Review order' }).click();
  await page.getByRole('button', { name: 'Pay', exact: true }).click();
  await page.getByRole('button', { name: 'Pay successfully' }).click();
  await expect(page.getByRole('status', { name: 'Current status' })).toBeVisible();
  await expectFitsViewport(page);
});

/** A drawn picture of the given shape, as a data URL, so the test needs no media server. */
const picture = (width: number, height: number) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#8a5a3b"/><circle cx="50%" cy="50%" r="${Math.min(width, height) / 2.4}" fill="#f4efe6"/></svg>`,
  )}`;

/**
 * The mock menu plus images: wide (Dal Makhani) and tall (Masala Chaas, which also gets a time).
 * Paneer Tikka gets neither image nor time: the shortest row there can be.
 */
async function serveMenuWithImages(page: Page) {
  await page.route('**/customer/menu', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const give = (item: Record<string, unknown>, width: number, height: number) =>
      Object.assign(item, {
        image_ref: 'f'.repeat(32),
        image: { url: picture(width, height), width, height, content_type: 'image/webp' },
      });
    give(body.data.categories[0].items[0], 1200, 800); // Dal Makhani: wide
    Object.assign(body.data.uncategorized[0], { preparation_time_minutes: 10 });
    give(body.data.uncategorized[0], 800, 1200); // Masala Chaas: tall
    Object.assign(body.data.categories[1].items[0], { preparation_time_minutes: null });
    await route.fulfill({ response, json: body });
  });
  await page.goto(`/t/${MOCK_QR.table1}`);
  await expect(page.getByRole('img', { name: 'Photo of Dal Makhani' })).toBeVisible();
}

type Box = { left: number; right: number; top: number; bottom: number };
type RowGeometry = {
  name: string;
  row: Box;
  nameBox: Box;
  timeBox: Box | null;
  priceBox: Box;
  addBox: Box;
  badgeBox: Box | null;
  imageBox: (Box & { fit: string }) | null;
};

/** What the browser actually laid out for every menu row. */
async function measureRows(page: Page): Promise<RowGeometry[]> {
  const rows = await page.getByRole('listitem').evaluateAll((items) =>
    items.map((item) => {
      const box = (element: Element | null | undefined): Box => {
        const { left, right, top, bottom } = (element as Element).getBoundingClientRect();
        return { left, right, top, bottom };
      };
      const paragraphs = [...item.querySelectorAll('p')];
      const time = paragraphs.find((p) => p.textContent?.includes('min'));
      const badge = [...item.querySelectorAll('span')].find((span) =>
        span.textContent?.endsWith('in cart'),
      );
      const image = item.querySelector('img');
      return {
        name: paragraphs[0]?.textContent ?? '',
        row: box(item),
        nameBox: box(paragraphs[0]),
        timeBox: time ? box(time) : null,
        priceBox: box(paragraphs.find((p) => p.textContent?.includes('₹'))),
        addBox: box(item.querySelector('button[aria-label^="Add "]')),
        badgeBox: badge ? box(badge) : null,
        imageBox: image ? { ...box(image), fit: getComputedStyle(image).objectFit } : null,
      };
    }),
  );
  if (process.env.LAYOUT_DEBUG) {
    console.table(
      rows.map((r) => ({
        viewport: page.viewportSize()?.width,
        name: r.name,
        height: Math.round(r.row.bottom - r.row.top),
        textWidth: Math.round(r.nameBox.right - r.nameBox.left),
        nameHeight: Math.round(r.nameBox.bottom - r.nameBox.top),
        addRight: Math.round(r.addBox.right),
        thumb: r.imageBox ? Math.round(r.imageBox.right - r.imageBox.left) : '-',
        badge: r.badgeBox ? 'yes' : '-',
      })),
    );
  }
  return rows;
}

const height = (box: Box) => box.bottom - box.top;

const overlap = (a: Box, b: Box) =>
  a.left < b.right - 0.5 &&
  b.left < a.right - 0.5 &&
  a.top < b.bottom - 0.5 &&
  b.top < a.bottom - 0.5;

/** The layout promises, checked on rendered geometry (rows with and without images). */
function expectConsistentRows(rows: RowGeometry[], { shortNames = true } = {}) {
  expect(rows).toHaveLength(3);
  expect(rows.filter((r) => r.imageBox)).toHaveLength(2);
  const first = rows[0] as RowGeometry;
  for (const r of rows) {
    // Add fills the 112px column at the far right (inside the row's padding) of every row.
    expect(r.addBox.right).toBeCloseTo(first.addBox.right, 0);
    expect(r.addBox.right - r.addBox.left).toBeCloseTo(112, 0);
    expect(height(r.addBox)).toBeGreaterThanOrEqual(44);
    expect(r.row.right - r.addBox.right).toBeCloseTo(20, 0);
    // At the top of a row without a photo, and right under the photo otherwise.
    expect(r.addBox.top).toBeCloseTo(r.imageBox ? r.imageBox.bottom + 8 : r.nameBox.top, 0);
    // The photo and Add set the height of a row with a photo, unless its name is long.
    if (shortNames && r.imageBox) {
      expect(Math.abs(height(r.row) - (20 + 84 + 8 + 44 + 20))).toBeLessThan(1.5); // 1px divider
    }
    // Name, time and price share one left edge, and the price sits right under the text above.
    expect(r.nameBox.left).toBeCloseTo(first.nameBox.left, 0);
    expect(r.priceBox.left).toBeCloseTo(first.nameBox.left, 0);
    const above = r.timeBox ?? r.nameBox;
    expect(r.priceBox.top).toBeGreaterThanOrEqual(above.bottom - 0.5);
    expect(r.priceBox.top - above.bottom).toBeLessThan(16);
    // Readable: short names and every price stay on one line; long names wrap instead.
    if (shortNames) expect(height(r.nameBox)).toBeLessThanOrEqual(24.5);
    expect(height(r.priceBox)).toBeLessThanOrEqual(24.5);
    // The photo is 112 × 84 at every width, cropped to fill its box, above the cart control.
    if (r.imageBox) {
      expect(r.imageBox.right).toBeCloseTo(r.addBox.right, 0);
      expect(r.imageBox.right - r.imageBox.left).toBeCloseTo(112, 0);
      expect(height(r.imageBox)).toBeCloseTo(84, 0);
      expect(r.imageBox.fit).toBe('cover');
    }
    // Nothing collides, and nothing is clipped by the row.
    const boxes = [r.nameBox, r.timeBox, r.priceBox, r.addBox, r.badgeBox, r.imageBox].filter(
      (box) => box !== null,
    );
    boxes.forEach((a, i) => {
      expect(a.top).toBeGreaterThanOrEqual(r.row.top);
      expect(a.bottom).toBeLessThanOrEqual(r.row.bottom);
      for (const b of boxes.slice(i + 1)) expect(overlap(a, b)).toBe(false);
    });
  }
}

test('Add stays at the far right of every row, with or without an image', async ({ page }) => {
  await serveMenuWithImages(page);
  expectConsistentRows(await measureRows(page));
  await expectFitsViewport(page);
});

test('the layout holds on a 320 px screen with dishes in the cart', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await serveMenuWithImages(page);
  const before = await measureRows(page);
  await page.getByRole('button', { name: 'Add Dal Makhani' }).click();
  await expect(page.getByText('1 in cart')).toBeVisible();
  await page.getByRole('button', { name: 'Add Paneer Tikka' }).click();
  await expect(page.getByText('1 in cart')).toHaveCount(2);
  const after = await measureRows(page);
  expectConsistentRows(after);
  expect(after.filter((r) => r.badgeBox)).toHaveLength(2);
  // The count appears without moving anything: no row grows under the customer's finger.
  after.forEach((r, i) =>
    expect(height(r.row)).toBeCloseTo(height((before[i] as RowGeometry).row), 0),
  );
  await expectFitsViewport(page);
});

/** Realistic worst cases, up to the backend's 120-character name limit. */
const LONG_NAMES = [
  'Thiruvananthapuramspecialkozhukattai',
  'Slow-Cooked Hyderabadi Dum Biryani with Saffron Basmati, Caramelised Onions, Boiled Egg and Mint Cucumber Raita',
  'Charcoal-Smoked Tandoori Broccoli with Cashew-Cheese Marinade',
];

type Item = Record<string, unknown>;

/** Serves the menu with images, after `change` has edited its three dishes in place. */
async function serveMenu(
  page: Page,
  change: (dishes: Item[], data: Record<string, unknown>) => void,
) {
  await page.route('**/customer/menu', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const dishes: Item[] = [
      body.data.categories[0].items[0],
      body.data.categories[1].items[0],
      body.data.uncategorized[0],
    ];
    for (const [dish, width, height] of [
      [dishes[0], 1200, 800],
      [dishes[2], 800, 1200],
    ] as const) {
      Object.assign(dish as Item, {
        image_ref: 'f'.repeat(32),
        image: { url: picture(width, height), width, height, content_type: 'image/webp' },
      });
    }
    change(dishes, body.data);
    await route.fulfill({ response, json: body });
  });
  await page.goto(`/t/${MOCK_QR.table1}`);
  await expect(page.getByRole('listitem').first()).toBeVisible();
}

async function addToCart(page: Page, dish: string, expectedBadges: number) {
  await page.getByRole('button', { name: `Add ${dish}`, exact: true }).click();
  await expect(page.getByText(/in cart$/)).toHaveCount(expectedBadges);
  await expect(page.getByRole('button', { name: `Add ${dish}`, exact: true })).toBeEnabled();
}

for (const width of [390, 360, 320]) {
  // Rotated, so every long name is seen both with and without an image.
  for (const shift of [0, 1, 2]) {
    test(`long dish names wrap without collisions at ${width} px (set ${shift + 1})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 700 });
      const names = LONG_NAMES.map((_, i) => LONG_NAMES[(i + shift) % 3] as string);
      await serveMenu(page, (dishes) =>
        dishes.forEach((dish, i) => Object.assign(dish, { name: names[i] })),
      );
      for (const [i, name] of names.entries()) await addToCart(page, name, i + 1);

      const rows = await measureRows(page);
      expect(rows.map((r) => r.name)).toEqual(names);
      expectConsistentRows(rows, { shortNames: false });
      // No text spills out of its own box (an unbroken word would).
      const spilling = await page
        .getByRole('listitem')
        .locator('p')
        .evaluateAll((all) =>
          all
            .filter((p) => p.scrollWidth > p.clientWidth || p.scrollHeight > p.clientHeight)
            .map((p) => p.textContent),
        );
      expect(spilling).toEqual([]);
      await expectFitsViewport(page);
    });
  }
}

/** Enough dishes to scroll, so the floating cart bar really does float over rows. */
const manyDishes = (dishes: Item[], data: Record<string, unknown>) => {
  const extra = data.uncategorized as Item[];
  for (let i = 1; i <= 5; i += 1) {
    extra.push({ ...(dishes[1] as Item), id: `extra-${i}`, name: `Extra dish ${i}` });
  }
};

/** A large order, the widest the bar's text gets. Only the displayed summary changes. */
async function serveLargeTotal(page: Page) {
  await page.route('**/customer/cart**', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (body.data?.lines?.length) {
      Object.assign(body.data, { item_count: 128, subtotal_minor: 12499900 });
    }
    await route.fulfill({ response, json: body });
  });
}

/** The bar slides in from below; geometry read before it lands is meaningless. */
const barSettled = (page: Page) =>
  page
    .getByRole('region', { name: 'Your cart' })
    .evaluate((bar) => Promise.all(bar.getAnimations().map((animation) => animation.finished)));

/** The bar's two texts, each on one line, inside the bar, and the whole bar tappable. */
async function expectTidyBar(page: Page) {
  const bar = page.getByRole('region', { name: 'Your cart' });
  await expect(bar).toBeVisible();
  await barSettled(page);
  const geometry = await bar.evaluate((section) => {
    const link = section.querySelector('a') as HTMLAnchorElement;
    const label = document.createRange();
    label.selectNodeContents(link.firstChild as Node);
    const total = section.querySelector('p > span:last-child') as HTMLElement;
    const box = section.getBoundingClientRect();
    const hit = (x: number) => document.elementFromPoint(x, box.top + box.height / 2);
    return {
      labelLines: label.getClientRects().length,
      totalHeight: total.getBoundingClientRect().height,
      // A visible "·" only makes sense with the count and the total on one line.
      separatorDangles: (() => {
        const [count, dot] = section.querySelectorAll('p > span');
        const shown = (dot as Element).getBoundingClientRect().width > 1;
        return (
          shown &&
          (count as Element).getBoundingClientRect().bottom <= total.getBoundingClientRect().top
        );
      })(),
      barHeight: box.height,
      inside: [...section.querySelectorAll('p span, a')].every((part) => {
        const r = part.getBoundingClientRect();
        return r.left >= box.left && r.right <= box.right;
      }),
      tappable: [box.left + 24, box.left + box.width / 2, box.right - 24].every(
        (x) => hit(x) === link,
      ),
    };
  });
  expect(geometry.labelLines).toBe(1);
  expect(geometry.separatorDangles).toBe(false);
  expect(geometry.totalHeight).toBeLessThanOrEqual(28.5);
  expect(geometry.barHeight).toBeGreaterThanOrEqual(44);
  expect(geometry.inside).toBe(true);
  expect(geometry.tappable).toBe(true);
}

for (const width of [320, 360, 390]) {
  test(`the floating cart bar stays tidy at ${width} px, up to a large order`, async ({ page }) => {
    await page.setViewportSize({ width, height: 568 });
    await serveMenu(page, manyDishes);
    await expect(page.getByRole('region', { name: 'Your cart' })).toHaveCount(0);
    await addToCart(page, 'Dal Makhani', 1);
    await expectTidyBar(page); // one item
    await addToCart(page, 'Dal Makhani', 1);
    await addToCart(page, 'Masala Chaas', 2);
    await expectTidyBar(page); // several items
    await serveLargeTotal(page);
    await page.reload();
    await expect(page.getByText('128 items')).toBeVisible();
    await expectTidyBar(page);
    await expectFitsViewport(page);
  });
}

/** The category chips are between the search field and the first dish. */
async function tabPastCategories(page: Page) {
  const chips = page.getByRole('navigation', { name: 'Menu categories' }).getByRole('link');
  for (const chip of await chips.all()) {
    await page.keyboard.press('Tab');
    await expect(chip).toBeFocused();
  }
}

/** Whether the bar covers any part of the element. */
async function underBar(page: Page, name: string) {
  await barSettled(page);
  return page.getByRole('button', { name, exact: true }).evaluate((button) => {
    const bar = document.querySelector('section[aria-label="Your cart"]') as Element;
    const a = button.getBoundingClientRect();
    const b = bar.getBoundingClientRect();
    return a.top < b.bottom && b.top < a.bottom;
  });
}

test('the floating cart bar never traps a row or a focused button behind it at 320 px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await serveMenu(page, manyDishes);
  await addToCart(page, 'Dal Makhani', 1);

  // Keyboard: each Add button that takes focus is scrolled clear of the bar.
  const names = await page
    .getByRole('listitem')
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label') as string));
  expect(names).toHaveLength(8);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('searchbox').focus();
  await tabPastCategories(page);
  for (const name of names) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name, exact: true })).toBeFocused();
    expect(await underBar(page, name), `${name} is hidden behind the cart bar`).toBe(false);
  }

  // Scrolled to the end, the bar rests below the last row instead of over it.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const bar = await page.getByRole('region', { name: 'Your cart' }).boundingBox();
  const last = await page.getByRole('listitem').last().boundingBox();
  expect(bar!.y).toBeGreaterThanOrEqual(last!.y + last!.height);
  expect(bar!.y + bar!.height).toBeLessThanOrEqual(568);
});

/**
 * The bar appears with the first item and grows the page, possibly right over the
 * button that was just used. Set up: empty cart, that button at the screen's bottom edge.
 */
async function parkAddAtBottom(page: Page, width: number) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.setViewportSize({ width, height: 568 });
  await serveMenu(page, (dishes, data) => {
    manyDishes(dishes, data);
    Object.assign(dishes[1] as Item, { name: LONG_NAMES[1] });
  });
  const add = page.getByRole('button', { name: 'Add Masala Chaas', exact: true });
  const park = () =>
    add.evaluate((b) =>
      window.scrollBy(0, b.getBoundingClientRect().bottom - window.innerHeight + 8),
    );
  await expect(page.getByRole('region', { name: 'Your cart' })).toHaveCount(0);
  return { add, park, errors };
}

/** Sends one add and returns the lines the server then holds. */
async function addedLines(page: Page, act: () => Promise<void>) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().endsWith('/customer/cart/lines'),
    ),
    act(),
  ]);
  const body = await response.json();
  return (body.data.lines as { name: string; quantity: number }[]).map((line) => [
    line.name,
    line.quantity,
  ]);
}

/** Every control still lines up, photos keep filling their box and nothing scrolls sideways. */
async function expectLayoutIntact(page: Page) {
  const rights = await page
    .getByRole('listitem')
    .getByRole('button')
    .evaluateAll((all) => all.map((b) => Math.round(b.getBoundingClientRect().right)));
  expect(new Set(rights).size).toBe(1);
  const fits = await page
    .getByRole('img', { name: /^Photo of/ })
    .evaluateAll((all) => all.map((img) => getComputedStyle(img).objectFit));
  expect(new Set(fits)).toEqual(new Set(['cover']));
  await expectFitsViewport(page);
}

for (const width of [320, 360, 390]) {
  test(`first item by tap at ${width} px: the button can be scrolled clear and used again`, async ({
    page,
  }) => {
    const { add, park, errors } = await parkAddAtBottom(page, width);
    await park();
    // Clicks a screen position: `add.click()` would scroll the button first and hide the problem.
    const tap = async () => {
      const box = (await add.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };

    expect(await addedLines(page, tap)).toEqual([['Masala Chaas', 1]]);
    await expect(page.getByRole('region', { name: 'Your cart' })).toContainText('1 item');
    await expectTidyBar(page);

    await page.mouse.wheel(0, 160);
    await expect.poll(() => underBar(page, 'Add Masala Chaas')).toBe(false);
    await expect(add).toBeInViewport({ ratio: 1 });
    await expect(page.getByText('1 in cart')).toBeInViewport({ ratio: 1 });
    await expect(add).toBeEnabled();
    expect(await addedLines(page, tap)).toEqual([['Masala Chaas', 2]]);
    await expect(page.getByText('2 in cart')).toBeVisible();
    await expectLayoutIntact(page);
    expect(errors).toEqual([]);
  });

  test(`first item by keyboard at ${width} px: focus stays on the button, clear of the bar`, async ({
    page,
  }) => {
    const { add, park, errors } = await parkAddAtBottom(page, width);
    await add.focus();
    await park();
    const press = () => page.keyboard.press('Enter');

    for (const quantity of [1, 2]) {
      expect(await addedLines(page, press)).toEqual([['Masala Chaas', quantity]]);
      await expect(page.getByText(`${quantity} in cart`)).toBeVisible();
      await expect(add).toBeFocused();
      await expect(add).toHaveCSS('outline-style', /solid|auto/);
      await expect.poll(() => underBar(page, 'Add Masala Chaas')).toBe(false);
      await expect(add).toBeInViewport({ ratio: 1 });
      // The count under the button is clear of the bar too.
      const badge = (await page.getByText(`${quantity} in cart`).boundingBox())!;
      const bar = (await page.getByRole('region', { name: 'Your cart' }).boundingBox())!;
      expect(badge.y + badge.height).toBeLessThanOrEqual(bar.y);
    }
    await expectTidyBar(page);
    await expectLayoutIntact(page);
    expect(errors).toEqual([]);
  });
}

test('a finished add does not pull focus back from where the customer went', async ({ page }) => {
  const { add } = await parkAddAtBottom(page, 320);
  await page.route('**/customer/cart/lines', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.continue();
  });
  await add.focus();
  await page.keyboard.press('Enter');
  await expect(add).toBeDisabled();
  await page.getByRole('searchbox').focus();
  await expect(page.getByText('1 in cart')).toBeVisible();
  await expect(page.getByRole('searchbox')).toBeFocused();
});

/** Reaches the parked Add button the way a keyboard user does: Tab from the search field. */
async function tabToAdd(page: Page) {
  const { add, park, errors } = await parkAddAtBottom(page, 320);
  await page.getByRole('searchbox').focus();
  await tabPastCategories(page);
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('Tab'); // the third dish
  await expect(add).toBeFocused();
  await park();
  return { add, errors };
}

test('first item by Space at 320 px: added once, focus returns clear of the bar', async ({
  page,
}) => {
  const { add, errors } = await tabToAdd(page);
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/customer/cart/lines')) {
      posts.push(request.postData() ?? '');
    }
  });

  expect(await addedLines(page, () => page.keyboard.press('Space'))).toEqual([['Masala Chaas', 1]]);
  await expect(page.getByRole('region', { name: 'Your cart' })).toContainText('1 item');
  await expect(add).toBeFocused();
  await expect(add).toHaveCSS('outline-style', /solid|auto/);
  await expect.poll(() => underBar(page, 'Add Masala Chaas')).toBe(false);
  await expect(add).toBeInViewport({ ratio: 1 });
  const count = page.getByText('1 in cart');
  await expect(count).toBeInViewport({ ratio: 1 });
  const badge = (await count.boundingBox())!;
  const bar = (await page.getByRole('region', { name: 'Your cart' }).boundingBox())!;
  expect(badge.y + badge.height).toBeLessThanOrEqual(bar.y);
  expect(posts).toHaveLength(1);
  await expectTidyBar(page);
  await expectLayoutIntact(page);
  expect(errors).toEqual([]);
});

test('an add by Space does not pull focus back from the search field', async ({ page }) => {
  const { add, errors } = await tabToAdd(page);
  // The answer is held until focus has moved, so the order of events is certain.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/customer/cart/lines', async (route) => {
    await held;
    await route.continue();
  });

  const lines = addedLines(page, () => page.keyboard.press('Space'));
  await expect(add).toBeDisabled();
  await page.getByRole('searchbox').focus();
  release();
  expect(await lines).toEqual([['Masala Chaas', 1]]);
  await expect(page.getByText('1 in cart')).toBeVisible();
  await expect(add).toBeEnabled();
  await expect(page.getByRole('searchbox')).toBeFocused();
  await expectFitsViewport(page);
  expect(errors).toEqual([]);
});
