import type { ReactNode } from 'react';

/**
 * The page's next step, in reach at the bottom of the screen. It bleeds to the
 * edges of `<main>`. On a screen shorter than 600px (a phone on its side, or a
 * zoomed page) it would cover too much, so there it scrolls with the page.
 */
export function StickyFooter({ children }: { children: ReactNode }) {
  return (
    <div className="bottom-0 -mx-5 mt-6 border-t border-border bg-surface px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] [@media(min-height:600px)]:sticky">
      {children}
    </div>
  );
}
