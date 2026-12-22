import Link from 'next/link';
import { Money } from '@/components/ui/Money';
import type { Cart } from '../schemas';

/**
 * The cart at a glance on the menu: the server's item count and subtotal, and a
 * link to the cart, as a floating Cocoa bar. The link covers the whole bar,
 * so it is one tap target, and its focus ring is drawn inside: outside, it would
 * sit on Sand, where Peach cannot be seen.
 */
export function CartSummary({ cart, cartHref }: { cart: Cart; cartHref: string }) {
  if (cart.lines.length === 0) return null;
  const items = cart.itemCount === 1 ? '1 item' : `${cart.itemCount} items`;
  return (
    <section
      aria-label="Your cart"
      className="sticky bottom-[calc(1rem+env(safe-area-inset-bottom))] mt-8 flex items-center justify-between gap-4 rounded-3xl bg-brand px-5 py-3 text-nav-text shadow-md motion-safe:animate-bar-in"
    >
      {/* Stacked on narrow phones, where one line would break wherever it ran out of room. */}
      <p className="flex flex-col items-start gap-1 text-sm min-[390px]:block">
        <span className="rounded-full border border-nav-muted px-2 py-0.5 text-xs font-bold tabular-nums">
          {items}
        </span>
        <span className="sr-only min-[390px]:not-sr-only"> · </span>
        <span className="text-lg font-bold tracking-tight">
          <Money amountMinor={cart.subtotalMinor} />
        </span>
      </p>
      <Link
        href={cartHref}
        className="inline-flex min-h-11 shrink-0 items-center gap-2 text-sm font-semibold whitespace-nowrap outline-none after:absolute after:inset-0 after:rounded-3xl focus-visible:after:outline-2 focus-visible:after:-outline-offset-6 focus-visible:after:outline-focus-inverse"
      >
        View cart
        <span aria-hidden="true">→</span>
      </Link>
    </section>
  );
}
