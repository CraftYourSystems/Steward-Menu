'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { Money } from '@/components/ui/Money';
import { PageTitleBar } from '@/components/ui/PageTitleBar';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatePanel } from '@/components/ui/StatePanel';
import { StickyFooter } from '@/components/ui/StickyFooter';
import { orderPagePath } from '@/features/customer-order/paths';
import { customerKeys } from '@/features/customer-session/query-keys';
import {
  isUnauthorized,
  useCustomerSession,
  useSessionOutcome,
} from '@/features/customer-session/session-context';
import { ApiError, userMessageFor } from '@/lib/api/errors';
import { leaveForPayment } from '@/lib/navigation';
import { chooseCash, fetchCheckout, initiatePayment, reviewOrder } from '../api';
import {
  BELOW_MINIMUM,
  CANT_TAKE_ORDERS,
  CASH_UNAVAILABLE,
  paymentProblemFor,
  rateLimitedMessage,
  TALK_TO_STAFF,
  ZERO_TOTAL,
  type PaymentProblem,
} from '../payment-problem';
import { reviewProblemFor, type ReviewProblem } from '../review-problem';
import type { Checkout, PaymentMethod } from '../schemas';
import type { PaymentNotice } from './PaymentReturnPage';

/**
 * `/t/[qrCode]/checkout` (route map; F-01 S3): the review step. It shows the
 * session's open checkout exactly as the backend priced it: details, table,
 * line snapshots, subtotal, tax and total. Loading the page never creates a
 * checkout; Review runs only when the customer asks for it.
 *
 * **Pay** (S4) asks the backend to start the payment of the reviewed checkout
 * and sends the browser to the returned gateway URL. The backend first checks
 * the order against current data: a dish that became unavailable sends the
 * customer to the cart, a changed price or tax rate back to Review, an inactive
 * table to staff. The amount is never sent: the backend charges the locked total.
 *
 * **Cash** (F-06), where the restaurant accepts it, places the order at once: the
 * same checks, no payment, and then the order page. Pressing it is the confirmation.
 */
export function CustomerCheckoutPage() {
  const { qrCode, reportSessionEnded, reportSessionWorking, reportSessionStage } =
    useCustomerSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [problem, setProblem] = useState<ReviewProblem | null>(null);
  const [payProblem, setPayProblem] = useState<PaymentProblem | null>(null);
  const base = `/t/${encodeURIComponent(qrCode)}`;

  const checkout = useQuery({
    queryKey: customerKeys.checkout(qrCode),
    queryFn: ({ signal }) => fetchCheckout({ signal }),
    retry: (failureCount, error) =>
      !isUnauthorized(error) &&
      failureCount < 2 &&
      error instanceof ApiError &&
      (error.kind === 'server' || error.kind === 'network'),
  });
  useSessionOutcome(checkout);

  const review = useMutation({
    mutationFn: reviewOrder,
    onMutate: () => {
      setProblem(null);
      setPayProblem(null);
    },
    onSuccess: (result) => {
      queryClient.setQueryData(customerKeys.checkout(qrCode), result);
      reportSessionWorking();
    },
    onError: (error) => {
      const next = reviewProblemFor(error);
      if (next.kind === 'session_ended') {
        reportSessionEnded();
        return;
      }
      if (next.kind === 'revalidation') {
        void queryClient.invalidateQueries({ queryKey: customerKeys.cart(qrCode) });
        void queryClient.invalidateQueries({ queryKey: customerKeys.menu(qrCode) });
        router.push(`${base}/cart?changed=availability`);
        return;
      }
      if (next.kind === 'cart_empty') {
        router.push(`${base}/cart`);
        return;
      }
      if (next.kind === 'details_required') {
        router.push(`${base}/details`);
        return;
      }
      if (next.kind === 'cart_locked') {
        reportSessionStage('payment'); // the session boundary takes the customer to payment
        return;
      }
      if (next.kind === 'order_already_placed') {
        reportSessionStage('placed'); // ... and to the order confirmation (S5)
        return;
      }
      setProblem(next);
    },
  });

  /** Payment started and the gateway was involved: the return page takes over. */
  const toPayment = (notice: PaymentNotice | null) => {
    if (notice) queryClient.setQueryData(customerKeys.paymentNotice(qrCode), notice);
    void queryClient.invalidateQueries({ queryKey: customerKeys.checkout(qrCode) });
    reportSessionStage('payment');
  };

  /** What a refused Pay or Cash does next. */
  const onRefused = (next: PaymentProblem) => {
    switch (next.kind) {
      case 'session_ended':
        reportSessionEnded();
        return;
      case 'item_unavailable':
        void queryClient.invalidateQueries({ queryKey: customerKeys.cart(qrCode) });
        void queryClient.invalidateQueries({ queryKey: customerKeys.menu(qrCode) });
        void queryClient.invalidateQueries({ queryKey: customerKeys.checkout(qrCode) });
        router.push(`${base}/cart?changed=availability`);
        return;
      case 'review_again':
      case 'table_unavailable':
      case 'cash_unavailable':
        // The backend superseded the checkout: Review is offered again. Or Cash was
        // switched off: the checkout now says what is left.
        void queryClient.invalidateQueries({ queryKey: customerKeys.checkout(qrCode) });
        setPayProblem(next);
        return;
      case 'gateway_unavailable':
        toPayment('gateway_error');
        return;
      case 'still_confirming':
        toPayment('still_confirming');
        return;
      case 'on_hold':
        toPayment(null);
        return;
      case 'retry_limit':
        toPayment('retry_limit');
        return;
      case 'cart_locked':
        toPayment(null);
        return;
      case 'order_already_placed':
        void queryClient.invalidateQueries({ queryKey: customerKeys.checkout(qrCode) });
        reportSessionStage('placed');
        return;
      default:
        setPayProblem(next);
    }
  };

  const pay = useMutation({
    mutationFn: (checkoutId: string) => initiatePayment(checkoutId),
    onMutate: () => {
      setProblem(null);
      setPayProblem(null);
    },
    onSuccess: ({ redirectUrl }) => leaveForPayment(redirectUrl),
    onError: (error) => onRefused(paymentProblemFor(error)),
  });

  /** A Cash order was placed: its order page is the confirmation. */
  const toOrder = (orderRef: string) => {
    void queryClient.invalidateQueries({ queryKey: customerKeys.checkout(qrCode) });
    // Read again when a table page next opens: the session is now `placed`.
    void queryClient.invalidateQueries({
      queryKey: customerKeys.session(qrCode),
      refetchType: 'none',
    });
    router.replace(orderPagePath(qrCode, orderRef));
  };

  const cash = useMutation({
    mutationFn: (checkoutId: string) => chooseCash(checkoutId),
    onMutate: () => {
      setProblem(null);
      setPayProblem(null);
    },
    onSuccess: ({ orderRef }) => toOrder(orderRef),
    // Awaited, so the buttons stay disabled while the outcome is checked.
    onError: async (error) => {
      const next = paymentProblemFor(error);
      if (next.kind === 'error' || next.kind === 'order_already_placed') {
        // The answer may have been lost after the order was placed: the checkout knows.
        const { data } = await checkout.refetch();
        if (data?.status === 'placed' && data.order) {
          toOrder(data.order.orderRef);
          return;
        }
      }
      onRefused(next);
    },
  });

  return (
    <section aria-labelledby="review-title">
      <PageTitleBar
        id="review-title"
        title="Review your order"
        back={{ href: `${base}/cart`, label: 'Back to cart' }}
      />

      <ReviewProblemNotice problem={problem} />
      <PayProblemNotice problem={payProblem} />

      {checkout.isPending || isUnauthorized(checkout.error) ? (
        <div aria-busy="true" aria-live="polite">
          <p className="sr-only">Loading your order…</p>
          <Skeleton className="h-28 w-full" />
          <Skeleton className="mt-4 h-40 w-full" />
        </div>
      ) : checkout.isError ? (
        <ErrorState
          title="We couldn't load your order"
          message={userMessageFor(checkout.error)}
          requestId={checkout.error instanceof ApiError ? checkout.error.requestId : undefined}
          action={<Button onClick={() => void checkout.refetch()}>Try again</Button>}
        />
      ) : checkout.data ? (
        <ReviewedOrder
          checkout={checkout.data}
          base={base}
          pending={
            pay.isPending || pay.isSuccess
              ? 'online'
              : cash.isPending || cash.isSuccess
                ? 'cash'
                : null
          }
          onPay={(checkoutId) => pay.mutate(checkoutId)}
          onCash={(checkoutId) => cash.mutate(checkoutId)}
        />
      ) : (
        <StatePanel
          title="Ready to review?"
          description="We'll check your cart and calculate the total, including tax."
          action={
            <Button
              disabled={review.isPending}
              pending={review.isPending}
              onClick={() => review.mutate()}
            >
              {review.isPending ? 'Reviewing…' : 'Review order'}
            </Button>
          }
        />
      )}
    </section>
  );
}

function ReviewProblemNotice({ problem }: { problem: ReviewProblem | null }) {
  if (!problem) return null;
  const message = (() => {
    switch (problem.kind) {
      case 'configuration':
        return "This restaurant can't take orders right now. Please ask a member of staff.";
      case 'below_minimum':
        return BELOW_MINIMUM;
      case 'zero_total':
        return ZERO_TOTAL;
      case 'table_unavailable':
        return "This table isn't taking orders right now. Please ask a member of staff.";
      case 'rate_limited':
        return problem.retryAfterSeconds
          ? `Too many attempts. Please wait ${problem.retryAfterSeconds} seconds and try again.`
          : 'Too many attempts. Please wait a moment and try again.';
      case 'error':
        return problem.message;
      default:
        return null;
    }
  })();
  if (!message) return null;
  return (
    <Alert role="alert" tone="danger" className="mb-4">
      <p className="text-sm text-text">{message}</p>
      {problem.kind === 'error' && problem.requestId ? (
        <p className="mt-1 font-mono text-xs text-text-muted">Reference: {problem.requestId}</p>
      ) : null}
    </Alert>
  );
}

function PayProblemNotice({ problem }: { problem: PaymentProblem | null }) {
  if (!problem) return null;
  const message = (() => {
    switch (problem.kind) {
      case 'review_again':
        if (problem.reason === 'price_changed') {
          return 'Some prices changed since you reviewed your order. Please review it again.';
        }
        if (problem.reason === 'tax_changed') {
          return 'The tax rate changed since you reviewed your order. Please review it again.';
        }
        return 'Your order changed since you reviewed it. Please review it again.';
      case 'table_unavailable':
        return TALK_TO_STAFF;
      case 'configuration':
        return CANT_TAKE_ORDERS;
      case 'below_minimum':
        return BELOW_MINIMUM;
      case 'cash_unavailable':
        return CASH_UNAVAILABLE;
      case 'rate_limited':
        return rateLimitedMessage(problem.retryAfterSeconds);
      case 'error':
        return problem.message;
      default:
        return null;
    }
  })();
  if (!message) return null;
  return (
    <Alert role="alert" tone="danger" className="mb-4">
      <p className="text-sm text-text">{message}</p>
      {problem.kind === 'error' && problem.requestId ? (
        <p className="mt-1 font-mono text-xs text-text-muted">Reference: {problem.requestId}</p>
      ) : null}
    </Alert>
  );
}

type ReviewedOrderProps = {
  checkout: Checkout;
  base: string;
  /** The method the customer chose, while it is under way: both buttons wait. */
  pending: PaymentMethod | null;
  onPay: (checkoutId: string) => void;
  onCash: (checkoutId: string) => void;
};

function ReviewedOrder({ checkout, base, pending, onPay, onCash }: ReviewedOrderProps) {
  const methods = checkout.paymentMethods ?? ['online']; // absent: online only
  const online = methods.includes('online');
  const cash = methods.includes('cash');
  return (
    <div className="space-y-4">
      <section aria-labelledby="review-customer" className="rounded-3xl bg-surface p-5 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <h3 id="review-customer" className="text-base font-bold tracking-tight text-text">
            Your details
          </h3>
          <Link
            href={`${base}/details`}
            className="inline-flex min-h-8 items-center rounded-full border-[1.5px] border-border-control bg-accent-subtle px-3 text-xs font-semibold text-brand hover:bg-accent"
          >
            Change
          </Link>
        </div>
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-text-muted">Name</dt>
          <dd className="text-text">{checkout.customerName}</dd>
          <dt className="text-text-muted">Mobile</dt>
          <dd className="text-text tabular-nums">{checkout.mobileDisplay}</dd>
          <dt className="text-text-muted">Table</dt>
          <dd className="text-text">{checkout.tableNumber}</dd>
        </dl>
      </section>

      <section aria-labelledby="review-items" className="rounded-3xl bg-surface p-5 shadow-sm">
        <h3 id="review-items" className="text-base font-bold tracking-tight text-text">
          Your order
        </h3>
        <ul className="mt-2 divide-y divide-border">
          {checkout.lines.map((line, index) => (
            <li key={index} className="flex items-start justify-between gap-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium break-words text-text">
                  <span className="font-bold text-brand tabular-nums">{line.quantity} ×</span>{' '}
                  {line.name}
                </p>
                <p className="mt-0.5 text-xs text-text-muted">
                  <Money amountMinor={line.unitPriceMinor} /> each
                </p>
                {line.specialInstructions ? (
                  <p className="mt-0.5 text-xs break-words text-text-muted italic">
                    Note: {line.specialInstructions}
                  </p>
                ) : null}
              </div>
              <p className="shrink-0 font-semibold text-text">
                <Money amountMinor={line.lineTotalMinor} />
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Amounts" className="rounded-3xl bg-surface p-5 shadow-sm">
        <dl className="space-y-3 text-sm">
          <div className="flex justify-between">
            <dt className="text-text-muted">Subtotal</dt>
            <dd className="text-text-muted">
              <Money amountMinor={checkout.subtotalMinor} />
            </dd>
          </div>
          {checkout.taxes.map((tax, index) => (
            <div key={index} className="flex justify-between">
              <dt className="text-text-muted">{tax.label}</dt>
              <dd className="text-text-muted">
                <Money amountMinor={tax.amountMinor} />
              </dd>
            </div>
          ))}
          <div className="flex justify-between border-t-[1.5px] border-dashed border-border-control pt-4 text-xl font-bold tracking-tight">
            <dt className="text-text">Total</dt>
            <dd className="text-text">
              <Money amountMinor={checkout.totalMinor} />
            </dd>
          </div>
        </dl>
      </section>

      {checkout.status === 'open' ? (
        <StickyFooter>
          {/* Repeats the Amounts card's Total, so it is in view when the order is long. */}
          <dl className="mb-3 flex justify-between text-xl font-bold tracking-tight text-text">
            <dt>Total</dt>
            <dd>
              <Money amountMinor={checkout.totalMinor} />
            </dd>
          </dl>
          {online ? (
            <Button
              variant="payment"
              className="w-full"
              disabled={pending !== null}
              pending={pending === 'online'}
              onClick={() => onPay(checkout.checkoutId)}
            >
              {pending === 'online' ? 'Opening payment…' : cash ? 'Pay online' : 'Pay'}
            </Button>
          ) : null}
          {cash ? (
            <>
              <Button
                variant={online ? 'secondary' : 'payment'}
                className={online ? 'mt-3 w-full' : 'w-full'}
                disabled={pending !== null}
                pending={pending === 'cash'}
                aria-describedby="cash-hint"
                onClick={() => onCash(checkout.checkoutId)}
              >
                {pending === 'cash' ? 'Placing your order…' : 'Cash'}
              </Button>
              <p id="cash-hint" className="mt-2 text-center text-xs text-text">
                Choosing Cash places your order now. You pay at the restaurant.
              </p>
            </>
          ) : null}
          {!online && !cash ? (
            <p role="alert" className="text-sm text-text">
              {CANT_TAKE_ORDERS}
            </p>
          ) : null}
        </StickyFooter>
      ) : null}
    </div>
  );
}
