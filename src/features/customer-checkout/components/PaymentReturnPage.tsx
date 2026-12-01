'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, buttonClasses } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { Money } from '@/components/ui/Money';
import { PageTitleBar } from '@/components/ui/PageTitleBar';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatePanel } from '@/components/ui/StatePanel';
import { orderPagePath } from '@/features/customer-order/paths';
import { customerKeys } from '@/features/customer-session/query-keys';
import {
  isUnauthorized,
  useCustomerSession,
  useSessionOutcome,
} from '@/features/customer-session/session-context';
import { ApiError, userMessageFor } from '@/lib/api/errors';
import { leaveForPayment } from '@/lib/navigation';
import { useCustomerRealtime } from '@/lib/realtime/use-customer-realtime';
import { fetchCheckout, initiatePayment, releaseCheckout } from '../api';
import {
  CANT_TAKE_ORDERS,
  ON_HOLD,
  paymentProblemFor,
  rateLimitedMessage,
  type PaymentProblem,
} from '../payment-problem';
import { usePaymentStatusPolling } from '../polling';
import type { Checkout, CheckoutPaymentState } from '../schemas';

/**
 * A notice the page shows on top of the backend state, after the customer's own
 * action (Pay on Review, Retry, Review / change order). It never decides the
 * payment's state, which only ever comes from the backend.
 */
export type PaymentNotice =
  | 'gateway_error'
  | 'still_confirming'
  | 'item_unavailable'
  | 'retry_limit'
  | 'configuration'
  | 'on_hold'
  | { message: string };

/**
 * `/t/[qrCode]/payment/return` (F-01 S4; technical design §14): where the
 * gateway sends the customer back, and where a payment-stage session resumes.
 *
 * It **never trusts the URL**: the gateway's query parameters are ignored, and
 * the state comes from `GET /customer/checkout`, then from polling
 * `GET /customer/checkout/{id}/status` with backoff (2 s, growing, at most 30 s)
 * while the latest attempt awaits payment. Coming back from the gateway is never
 * shown as paid: S4 never marks a payment Paid (S5 does, with the order).
 *
 * States: confirming; still confirming (an earlier attempt is unresolved);
 * not completed (failed or abandoned: Retry payment, or Review / change order);
 * gateway error; and Review only, when a dish became unavailable or no attempt
 * is left.
 *
 * After a verified payment (S5) the backend reports the outcome: **Order
 * placed**, and the customer goes on to the order page (S6) with the token,
 * items, total and live status; or **paid but not placed** (F1-22): the refund
 * notice, with no order and no token.
 *
 * While the payment is in progress the page also listens on the customer
 * WebSocket (S7): `order.placed` arrives the moment the backend places the
 * order, without waiting for the next poll.
 */
export function PaymentReturnPage() {
  const { qrCode, reportSessionEnded, reportSessionWorking, reportSessionStage } =
    useCustomerSession();
  const queryClient = useQueryClient();
  const router = useRouter();
  const base = `/t/${encodeURIComponent(qrCode)}`;
  const [notice, setNotice] = useState<PaymentNotice | null>(() => {
    const handed = queryClient.getQueryData<PaymentNotice>(customerKeys.paymentNotice(qrCode));
    queryClient.removeQueries({ queryKey: customerKeys.paymentNotice(qrCode) });
    return handed ?? null;
  });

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

  const current = checkout.data ?? null;
  const paying = current?.status === 'payment_started' ? current : null;
  const latest = paying?.payment?.latestStatus ?? null;
  // F-06 C3: a held payment waits for staff; the page stops polling and says so.
  const held = paying !== null && (paying.payment?.stateHint === 'on_hold' || latest === 'held');
  // A Paid attempt on a checkout still `payment_started` is mid-confirmation.
  const awaiting =
    paying !== null &&
    !held &&
    (latest === null || latest === 'awaiting_payment' || latest === 'paid');

  // Keep the session boundary's stage in step with the backend's outcome (S5), and
  // take a placed order to its order page (S6).
  const outcome = current?.status;
  const placedOrderRef = outcome === 'placed' ? (current?.order?.orderRef ?? null) : null;
  useEffect(() => {
    if (outcome === 'paid_not_placed') reportSessionStage('payment_issue');
  }, [outcome, reportSessionStage]);
  useEffect(() => {
    if (placedOrderRef) router.replace(orderPagePath(qrCode, placedOrderRef));
  }, [placedOrderRef, router, qrCode]);

  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: customerKeys.checkout(qrCode) });

  const pollNow = usePaymentStatusPolling(
    paying?.checkoutId ?? null,
    awaiting,
    (state: CheckoutPaymentState) => {
      reportSessionWorking();
      // F-06: a new state hint (e.g. confirming → confirming_long) changes the page
      // even while the checkout and attempt statuses stay the same.
      if (
        state.status !== 'payment_started' ||
        state.payment?.latestStatus !== 'awaiting_payment' ||
        (state.payment?.stateHint ?? null) !== (paying?.payment?.stateHint ?? null)
      ) {
        refresh();
      }
    },
    reportSessionEnded,
  );

  // Realtime (S7, DoD 16): while the payment is in progress, this session's socket
  // hears `order.placed` and `checkout.updated` for its checkout (the backend picks
  // the channel). Each event, and every (re)connect, asks for the payment status at
  // once; polling above stays the fallback, so nothing depends on the socket.
  useCustomerRealtime(awaiting, {
    onResync: pollNow,
    onEvent: (message) => {
      if (message.type === 'order.placed' || message.type === 'checkout.updated') pollNow();
    },
  });

  const show = (problem: PaymentProblem) => {
    switch (problem.kind) {
      case 'session_ended':
        reportSessionEnded();
        return;
      case 'still_confirming':
        setNotice('still_confirming');
        refresh();
        return;
      case 'on_hold':
        setNotice('on_hold');
        refresh();
        return;
      case 'gateway_unavailable':
        setNotice('gateway_error');
        refresh();
        return;
      case 'item_unavailable':
        setNotice('item_unavailable');
        return;
      case 'retry_limit':
        setNotice('retry_limit');
        refresh();
        return;
      case 'configuration':
        setNotice('configuration');
        return;
      case 'rate_limited':
        setNotice({ message: rateLimitedMessage(problem.retryAfterSeconds) });
        return;
      case 'error':
        setNotice({ message: problem.message });
        return;
      default:
        // The checkout changed elsewhere (released, superseded): show what it is now.
        setNotice(null);
        refresh();
    }
  };

  const retry = useMutation({
    mutationFn: (checkoutId: string) => initiatePayment(checkoutId),
    onMutate: () => setNotice(null),
    onSuccess: ({ redirectUrl }) => leaveForPayment(redirectUrl),
    onError: (error) => show(paymentProblemFor(error)),
  });

  const release = useMutation({
    mutationFn: (checkoutId: string) => releaseCheckout(checkoutId),
    onSuccess: () => {
      const unavailable = notice === 'item_unavailable';
      setNotice(null);
      reportSessionStage('cart');
      queryClient.removeQueries({ queryKey: customerKeys.checkout(qrCode) });
      void queryClient.invalidateQueries({ queryKey: customerKeys.cart(qrCode) });
      void queryClient.invalidateQueries({ queryKey: customerKeys.menu(qrCode) });
      router.push(unavailable ? `${base}/cart?changed=availability` : `${base}/cart`);
    },
    onError: (error) => show(paymentProblemFor(error)),
  });

  const busy = retry.isPending || release.isPending || retry.isSuccess;

  return (
    <section aria-labelledby="payment-title">
      <PageTitleBar id="payment-title" title="Payment" />
      {checkout.isPending || isUnauthorized(checkout.error) || placedOrderRef ? (
        <div aria-busy="true" aria-live="polite">
          <p className="sr-only">Loading your payment…</p>
          <Skeleton className="h-48 w-full" />
        </div>
      ) : checkout.isError ? (
        <ErrorState
          title="We couldn't load your payment"
          message={userMessageFor(checkout.error)}
          requestId={checkout.error instanceof ApiError ? checkout.error.requestId : undefined}
          action={<Button onClick={() => void checkout.refetch()}>Try again</Button>}
        />
      ) : current?.status === 'paid_not_placed' ? (
        <PaidNotPlaced />
      ) : !paying ? (
        <NoPayment base={base} reviewed={checkout.data !== null} />
      ) : (
        <PaymentState
          checkout={paying}
          awaiting={awaiting}
          held={held || notice === 'on_hold'}
          onRefresh={refresh}
          notice={notice}
          busy={busy}
          onRetry={() => retry.mutate(paying.checkoutId)}
          onRelease={() => release.mutate(paying.checkoutId)}
        />
      )}
    </section>
  );
}

/** Paid but not placed (F1-22, technical design §14): the refund notice. No order, no token. */
function PaidNotPlaced() {
  return (
    <StatePanel
      role="alert"
      title="Payment received, but your order could not be placed"
      description={
        <p>
          A dish in your order became unavailable before it could be placed. The restaurant will
          handle your refund. Please ask a member of staff if you need help.
        </p>
      }
    />
  );
}

function NoPayment({ base, reviewed }: { base: string; reviewed: boolean }) {
  return (
    <StatePanel
      title="No payment in progress"
      description="Nothing is being paid for this table right now."
      action={
        <Link
          href={reviewed ? `${base}/checkout` : `${base}/cart`}
          className={buttonClasses('secondary', 'sm')}
        >
          {reviewed ? 'Back to your order' : 'Back to your cart'}
        </Link>
      }
    />
  );
}

type PaymentStateProps = {
  checkout: Checkout;
  awaiting: boolean;
  held: boolean;
  onRefresh: () => void;
  notice: PaymentNotice | null;
  busy: boolean;
  onRetry: () => void;
  onRelease: () => void;
};

function PaymentState({
  checkout,
  awaiting,
  held,
  onRefresh,
  notice,
  busy,
  onRetry,
  onRelease,
}: PaymentStateProps) {
  const payment = checkout.payment;
  const attemptsLeft = payment ? payment.attemptsMade < payment.attemptsLimit : true;
  // The prototype's payment amount: a quiet label over the large total.
  const total = (
    <p className="mt-5 text-sm text-text-muted">
      Order total{' '}
      <span className="mt-1 block text-3xl font-bold tracking-tight text-text">
        <Money amountMinor={checkout.totalMinor} />
      </span>
    </p>
  );
  const review = (variant: 'primary' | 'secondary') => (
    <Button variant={variant} disabled={busy} onClick={onRelease}>
      Review / change order
    </Button>
  );
  const retry = (label: string, variant: 'confirm' | 'secondary' = 'confirm') => (
    <Button variant={variant} disabled={busy} onClick={onRetry}>
      {label}
    </Button>
  );
  const actions = (...buttons: ReactNode[]) => (
    <div className="flex flex-wrap justify-center gap-3">{buttons}</div>
  );

  if (notice === 'item_unavailable') {
    return (
      <StatePanel
        role="alert"
        title="A dish in your order is no longer available"
        description={
          <>
            <p>{"This order can't be paid as it is. Review your order to change it."}</p>
            {total}
          </>
        }
        action={review('primary')}
      />
    );
  }
  if (notice === 'configuration') {
    return (
      <StatePanel
        role="alert"
        title="We can't take this payment"
        description={<p>{CANT_TAKE_ORDERS}</p>}
        action={review('secondary')}
      />
    );
  }
  if (held) {
    // F-06 C3: never "charged" or "not charged"; staff resolve it with PhonePe.
    return (
      <StatePanel
        role="alert"
        title="Your payment needs a member of staff"
        description={
          <>
            <p>{ON_HOLD}</p>
            <p className="mt-3 text-sm text-text-muted">
              Checkout reference{' '}
              <span className="block font-mono text-xs break-all text-text">
                {checkout.checkoutId}
              </span>
            </p>
            {total}
          </>
        }
        action={
          <Button variant="secondary" disabled={busy} onClick={onRefresh}>
            Check again
          </Button>
        }
      />
    );
  }
  const hint = checkout.payment?.stateHint ?? null;
  if (awaiting && (hint === 'confirming_long' || hint === 'could_not_open')) {
    // F-06 C4 / C6: no retry button until PhonePe settles the payment.
    const long = hint === 'confirming_long';
    return (
      <div key={hint} className="space-y-4">
        <StatePanel
          role="status"
          title={long ? 'This payment is taking longer than usual' : "We couldn't open PhonePe"}
          description={
            <>
              <Spinner />
              <p>
                {long
                  ? "Please don't pay again. A member of staff can help."
                  : "You haven't been asked to pay yet. We're checking with PhonePe. This can take up to 15 minutes."}
              </p>
              {total}
            </>
          }
        />
        <NoticeMessage notice={notice} />
      </div>
    );
  }
  if (awaiting) {
    // F-06 MN-2: no action while an attempt blocks. Pay never replays its redirect and
    // release is refused (Addendum p.22), so the page only updates by itself.
    const still = notice === 'still_confirming';
    return (
      // A key per state: React mounts fresh elements, so no button animates
      // between states (a mid-transition colour once failed axe contrast).
      <div key="confirming" className="space-y-4">
        <StatePanel
          role="status"
          title={still ? 'Still confirming your previous payment…' : 'Confirming payment…'}
          description={
            <>
              <Spinner />
              <p>
                {still
                  ? 'Your last payment is still being confirmed. You can change your order once it is.'
                  : "We're checking with the payment provider. This page updates by itself."}
              </p>
              {total}
            </>
          }
        />
        <NoticeMessage notice={notice} />
      </div>
    );
  }
  if (notice === 'retry_limit' || !attemptsLeft) {
    return (
      <StatePanel
        role="alert"
        title="This order can't be paid again"
        description={
          <>
            <p>Payment was tried the most times allowed. Review your order to start again.</p>
            {total}
          </>
        }
        action={review('primary')}
      />
    );
  }
  const gatewayError = notice === 'gateway_error';
  return (
    <div key={gatewayError ? 'gateway-error' : 'not-completed'} className="space-y-4">
      <StatePanel
        role="alert"
        tone={gatewayError ? 'danger' : 'neutral'}
        title={gatewayError ? "We couldn't start the payment" : 'Payment not completed'}
        description={
          <>
            <p>
              {gatewayError
                ? "We couldn't reach the payment provider. Try again, or review your order."
                : 'Your payment did not go through. You can try again or change your order.'}
            </p>
            {total}
          </>
        }
        action={actions(
          <span key="retry">{retry('Retry payment')}</span>,
          <span key="review">{review('secondary')}</span>,
        )}
      />
      <NoticeMessage notice={notice} />
    </div>
  );
}

/** The prototype's payment spinner. Decorative: the heading says what is happening. */
function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="mx-auto mb-4 block size-6 rounded-full border-2 border-border border-t-confirmation motion-safe:animate-spin"
    />
  );
}

function NoticeMessage({ notice }: { notice: PaymentNotice | null }) {
  if (!notice || typeof notice === 'string') return null;
  return (
    <div role="alert" className="rounded-2xl border border-danger bg-danger-subtle px-4 py-3">
      <p className="text-sm text-text">{notice.message}</p>
    </div>
  );
}
