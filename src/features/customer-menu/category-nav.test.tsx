import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildCustomerMenu } from '@/test/factories/customer';
import { reportInView } from '@/test/fake-intersection-observer';
import { useCookielessMockDevice } from '@/test/msw/handlers/customer';
import { mswServer } from '@/test/msw/node';
import { renderCustomerPage } from '@/test/render-customer';

/* The category chips. Scrolling and stickiness are checked in a real browser:
   e2e/customer-responsive.spec.ts. */

beforeEach(() => {
  useCookielessMockDevice();
});

const chips = () => screen.findByRole('navigation', { name: 'Menu categories' });
const section = (name: string) => screen.getByRole('region', { name });
const marked = (nav: HTMLElement) =>
  within(nav)
    .getAllByRole('link')
    .filter((chip) => chip.getAttribute('aria-current') === 'true')
    .map((chip) => chip.textContent);

describe('category chips', () => {
  it('list every section in the menu’s order and link to its heading', async () => {
    renderCustomerPage();
    const links = within(await chips()).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Mains', 'Starters', 'Other dishes']);
    // Only the chips take focus, not the row that scrolls them.
    expect(links[0]?.parentElement).toHaveAttribute('tabindex', '-1');
    for (const link of links) {
      const heading = document.querySelector(link.getAttribute('href')!);
      expect(heading).toHaveTextContent(link.textContent!);
      expect(heading?.tagName).toBe('H2');
    }
  });

  it('mark the first section in view, and follow the scroll', async () => {
    renderCustomerPage();
    const nav = await chips();
    reportInView([
      [section('Mains'), true],
      [section('Starters'), true],
      [section('Other dishes'), false],
    ]);
    expect(marked(nav)).toEqual(['Mains']);
    reportInView([
      [section('Mains'), false],
      [section('Other dishes'), true],
    ]);
    expect(marked(nav)).toEqual(['Starters']);
  });

  it('take the guest to the heading, and stay marked while its section is in view', async () => {
    renderCustomerPage();
    const nav = await chips();
    reportInView([
      [section('Mains'), true],
      [section('Starters'), true],
      [section('Other dishes'), true],
    ]);
    await userEvent.click(within(nav).getByRole('link', { name: 'Other dishes' }));
    expect(screen.getByRole('heading', { name: 'Other dishes' })).toHaveFocus();
    expect(marked(nav)).toEqual(['Other dishes']);
    expect(window.location.hash).toBe(''); // no history entry per chip

    reportInView([[section('Other dishes'), false]]);
    expect(marked(nav)).toEqual(['Mains']);
    reportInView([[section('Other dishes'), true]]);
    expect(marked(nav)).toEqual(['Mains']);
  });

  it('are hidden during a search, and every dish stays on the page otherwise', async () => {
    renderCustomerPage();
    const nav = await chips();
    await userEvent.click(within(nav).getByRole('link', { name: 'Starters' }));
    expect(screen.getByRole('button', { name: 'Add Dal Makhani' })).toBeInTheDocument();

    await userEvent.type(screen.getByRole('searchbox'), 'a');
    expect(screen.queryByRole('navigation')).toBeNull();
    await userEvent.clear(screen.getByRole('searchbox'));
    expect(screen.getByRole('navigation')).toBeInTheDocument();
  });

  it('are hidden when the menu has one section', async () => {
    const menu = buildCustomerMenu();
    menu.data.categories.splice(1);
    menu.data.uncategorized = [];
    mswServer.use(http.get('*/customer/menu', () => HttpResponse.json(menu)));
    renderCustomerPage();
    expect(await screen.findByRole('region', { name: 'Mains' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});

describe('cart updates', () => {
  it('are announced with the server’s count', async () => {
    renderCustomerPage();
    const add = await screen.findByRole('button', { name: 'Add Dal Makhani' });
    await waitFor(() => expect(add).toBeEnabled());
    const news = screen.getByRole('status');
    expect(news).toBeEmptyDOMElement();
    await userEvent.click(add);
    await waitFor(() => expect(news).toHaveTextContent('Cart updated: 1 in total.'));
  });
});
