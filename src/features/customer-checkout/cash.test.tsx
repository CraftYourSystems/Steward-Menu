import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leaveForPayment } from '@/lib/navigation';
import { buildCheckout, MOCK_DISHES, MOCK_QR } from '@/test/factories/customer';
import { useCookielessMockDevice } from '@/test/msw/handlers/customer';
import { selectMockScenario, type MockScenario } from '@/test/msw/mock-scenario';
import { mswServer } from '@/test/msw/node';
import { routerPush } from '@/test/next-navigation';
import { recordRequests, renderCustomerPage, renderOrderPage } from '@/test/render-customer';
import { CANT_TAKE_ORDERS, CASH_UNAVAILABLE, ZERO_TOTAL } from './payment-problem';
import { CheckoutSchema } from './schemas';

vi.mock('@/lib/navigation', () => ({ leaveForPayment: vi.fn() }));

/*
 * F-06 Cash checkout on the Review page: pressing Cash places the order, with no
 * further confirmation and no payment, and the customer goes to the order page.
 * A restaurant without Cash keeps the page it had (`payment.test.tsx`).
 */

const API = 'http://api.test';
const BASE = `/t/${MOCK_QR.table1}`;
const ORDER_PAGE = new RegExp(`^${BASE}/orders/[0-9a-f-]{36}$`);

beforeEach(() => {
  useCookielessMockDevice();
});

afterEach(() => {
  vi.mocked(leaveForPayment).mockClear();
  mswServer.events.removeAllListeners();
});

async function call(path: string, body?: unknown, method = 'POST') {
  return fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** A reviewed order (₹525.00) on the Review page of a restaurant in `scenario`. */
async function openReview(scenario: MockScenario) {
  selectMockScenario(scenario);
  await call('/customer/sessions', { qr_code: MOCK_QR.table1 });
  await call('/customer/cart/lines', { menu_item_id: MOCK_DISHES.dal.id, quantity: 2 });
  await call('/customer/cart/lines', { menu_item_id: MOCK_DISHES.chaas.id, quantity: 1 });
  await call('/customer/details', { name: 'Asha Rao', mobile: '9876543210' }, 'PUT');
  await call('/customer/checkout/review');
  const view = renderCustomerPage('checkout');
  await screen.findByRole('region', { name: 'Amounts' });
  return view;
}

const cashButton = () => screen.getByRole('button', { name: 'Cash' });
const orderPagesOpened = () => routerPush.mock.calls.flat().filter((href) => ORDER_PAGE.test(href));

function conflict(code: string, details?: Record<string, unknown>) {
  return HttpResponse.json(
    { error: { code, message: 'm', request_id: 'req-1', ...(details ? { details } : {}) } },
    { status: 409 },
  );
}

describe('the payment methods of a checkout', () => {
  const parse = (paymentMethods?: string[]) =>
    CheckoutSchema.parse(
      buildCheckout({ lines: [{ dish: MOCK_DISHES.dal, quantity: 1 }], paymentMethods }),
    ).paymentMethods;

  it('is absent when the backend names none, and never an unknown method', () => {
    expect(parse()).toBeUndefined();
    expect(parse(['cash', 'online', 'barter'])).toEqual(['online', 'cash']);
    expect(parse([])).toEqual([]);
  });
});

describe('the Review page', () => {
  it('without Cash offers exactly Pay', async () => {
    await openReview('default');
    expect(screen.getByRole('button', { name: 'Pay' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Cash' })).not.toBeInTheDocument();
    expect(screen.queryByText(/cash/i)).not.toBeInTheDocument();
  });

  it('offers both, and says what pressing Cash does', async () => {
    await openReview('cash_accepted');
    expect(screen.getByRole('button', { name: 'Pay online' })).toBeEnabled();
    expect(cashButton()).toHaveAccessibleDescription(
      'Choosing Cash places your order now. You pay at the restaurant.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Pay online' }));
    await waitFor(() => expect(leaveForPayment).toHaveBeenCalledTimes(1));
    expect(cashButton()).toBeDisabled();
  });

  it('offers only Cash where online payment cannot be used', async () => {
    await openReview('cash_only');
    expect(cashButton()).toBeEnabled();
    expect(screen.queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument();
  });

  it('says so when no method can take the order', async () => {
    mswServer.use(
      http.get('*/customer/checkout', () =>
        HttpResponse.json(
          buildCheckout({ lines: [{ dish: MOCK_DISHES.dal, quantity: 1 }], paymentMethods: [] }),
        ),
      ),
    );
    await openReview('cash_only');
    expect(screen.getByRole('alert')).toHaveTextContent(CANT_TAKE_ORDERS);
    expect(screen.queryByRole('button', { name: /^(Pay|Cash)/ })).not.toBeInTheDocument();
  });

  it('explains a ₹0 total at Review', async () => {
    selectMockScenario('cash_only');
    mswServer.use(
      http.post('*/customer/checkout/review', () =>
        conflict('checkout_below_minimum_amount', { minimum_minor: 1 }),
      ),
    );
    await call('/customer/sessions', { qr_code: MOCK_QR.table1 });
    renderCustomerPage('checkout');
    await userEvent.click(await screen.findByRole('button', { name: 'Review order' }));
    expect(await screen.findByText(ZERO_TOTAL)).toBeInTheDocument();
  });
});

describe('Cash', () => {
  it('places the order with one press and opens its page, with no payment', async () => {
    await openReview('cash_accepted');
    const requests = recordRequests();
    await userEvent.dblClick(cashButton());

    await waitFor(() => expect(orderPagesOpened()).toHaveLength(1));
    const sent = requests.filter((request) => request.path.endsWith('/cash'));
    expect(sent).toHaveLength(1); // the second press found the button disabled
    expect(sent[0]!.headers.get('Content-Type')).toBeNull(); // no body: never an amount
    expect(requests.some((request) => request.path.endsWith('/payments'))).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(leaveForPayment).not.toHaveBeenCalled();
  });

  it('disables both buttons while the order is being placed', async () => {
    await openReview('cash_accepted');
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    mswServer.use(
      http.post('*/customer/checkout/:id/cash', async () => {
        await waiting;
        return conflict('cash_unavailable');
      }),
    );
    await userEvent.click(cashButton());
    expect(screen.getByRole('button', { name: 'Placing your order…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pay online' })).toBeDisabled();
    answer();
    expect(await screen.findByText(CASH_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay online' })).toBeEnabled();
  });

  it('finds the order when the answer was lost', async () => {
    await openReview('cash_only');
    mswServer.use(
      http.post(
        '*/customer/checkout/:id/cash',
        async ({ request }) => {
          await fetch(request.clone()); // the backend placed it (the handler below, once)
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await userEvent.click(cashButton());
    await waitFor(() => expect(orderPagesOpened()).toHaveLength(1));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a press that finds the order already placed opens it', async () => {
    await openReview('cash_only');
    const checkout = (await (await fetch(`${API}/customer/checkout`)).json()) as {
      data: { checkout_id: string };
    };
    await call(`/customer/checkout/${checkout.data.checkout_id}/cash`); // another tab
    await userEvent.click(cashButton());
    await waitFor(() => expect(orderPagesOpened()).toHaveLength(1));
  });

  it('a failure that placed nothing is shown and can be tried again', async () => {
    await openReview('cash_only');
    mswServer.use(
      http.post('*/customer/checkout/:id/cash', () => HttpResponse.error(), { once: true }),
    );
    await userEvent.click(cashButton());
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(orderPagesOpened()).toHaveLength(0);
    await userEvent.click(cashButton());
    await waitFor(() => expect(orderPagesOpened()).toHaveLength(1));
  });

  it('a changed price asks for a new Review', async () => {
    await openReview('cash_only');
    mswServer.use(
      http.post('*/customer/checkout/:id/cash', () =>
        conflict('checkout_revalidation_required', {
          reasons: ['price_changed'],
          unavailable_item_ids: [],
        }),
      ),
    );
    await userEvent.click(cashButton());
    expect(await screen.findByText(/Some prices changed/)).toBeInTheDocument();
  });

  it('is confirmed on the order page as Cash, never as paid', async () => {
    const reviewPage = await openReview('cash_only');
    await userEvent.click(cashButton());
    await waitFor(() => expect(orderPagesOpened()).toHaveLength(1));
    reviewPage.unmount();
    const view = renderOrderPage(orderPagesOpened()[0]!.split('/').at(-1)!);
    expect(await view.findByText('Payment method: Cash')).toBeInTheDocument();
    const amounts = view.getByRole('region', { name: 'Amounts' });
    expect(amounts).toHaveTextContent('Total₹525.00');
    expect(amounts).not.toHaveTextContent(/paid/i);
  });
});
