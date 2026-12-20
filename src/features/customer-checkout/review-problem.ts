import { ApiError, userMessageFor } from '@/lib/api/errors';

/**
 * What a failed Review means (F-01 technical design §9, §10). Branches on the
 * error `code`, never on the message.
 */
export type ReviewProblem =
  /** A cart dish became unavailable: back to the cart to remove it. */
  | { kind: 'revalidation' }
  | { kind: 'cart_empty' }
  | { kind: 'details_required' }
  /** The restaurant cannot price orders (no tax rate). Nothing the customer can fix. */
  | { kind: 'configuration' }
  | { kind: 'table_unavailable' }
  /** Payment is in progress (S4): the order cannot be reviewed again until it is released. */
  | { kind: 'cart_locked' }
  /** Online payment needs a total of at least ₹1 (F-06 D-12): no checkout was made. */
  | { kind: 'below_minimum' }
  /** A ₹0 total (F-06 Cash checkout): no checkout was made, whatever the restaurant accepts. */
  | { kind: 'zero_total' }
  /** The session already placed its order (S5, F1-21). */
  | { kind: 'order_already_placed' }
  | { kind: 'rate_limited'; retryAfterSeconds: number | undefined }
  | { kind: 'session_ended' }
  | { kind: 'error'; message: string; requestId: string | undefined };

export function reviewProblemFor(error: unknown): ReviewProblem {
  if (!(error instanceof ApiError)) {
    return { kind: 'error', message: userMessageFor(error), requestId: undefined };
  }
  if (error.kind === 'unauthorized') return { kind: 'session_ended' };
  if (error.kind === 'rate_limited') {
    return { kind: 'rate_limited', retryAfterSeconds: error.retryAfterSeconds };
  }
  switch (error.code) {
    case 'checkout_revalidation_required':
      return { kind: 'revalidation' };
    case 'cart_empty':
      return { kind: 'cart_empty' };
    case 'customer_details_required':
      return { kind: 'details_required' };
    case 'restaurant_configuration_incomplete':
      return { kind: 'configuration' };
    case 'table_unavailable':
      return { kind: 'table_unavailable' };
    case 'cart_locked':
      return { kind: 'cart_locked' };
    case 'checkout_below_minimum_amount':
      return { kind: error.details?.minimum_minor === 1 ? 'zero_total' : 'below_minimum' };
    case 'order_already_placed':
      return { kind: 'order_already_placed' };
    default:
      return { kind: 'error', message: userMessageFor(error), requestId: error.requestId };
  }
}
