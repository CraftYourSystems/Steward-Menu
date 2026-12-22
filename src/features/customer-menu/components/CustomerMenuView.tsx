import { useState, type ReactNode } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { Money } from '@/components/ui/Money';
import type { CustomerMenu, CustomerMenuItem } from '../schemas';
import { CategoryNav } from './CategoryNav';

/** Heading of the group of available items that have no category (TD-7). */
export const UNCATEGORIZED_HEADING = 'Other dishes';

/**
 * The customer menu, as returned by the backend: categories in its order, then
 * available uncategorized items. `renderAction` adds the cart control of each
 * item (S2) and `inCart` counts each dish in the cart; `empty` replaces the default
 * empty state (for a search with no match). `showCategories` adds the category chips.
 */
export function CustomerMenuView({
  menu,
  renderAction,
  inCart,
  showCategories = false,
  empty,
}: {
  menu: CustomerMenu;
  renderAction?: (item: CustomerMenuItem) => ReactNode;
  inCart?: ReadonlyMap<string, number>;
  showCategories?: boolean;
  empty?: ReactNode;
}) {
  const sections = [
    ...menu.categories.map((category) => ({
      headingId: `menu-section-${category.id}`,
      title: category.name,
      items: category.items,
    })),
    ...(menu.uncategorized.length > 0
      ? [
          {
            headingId: 'menu-section-uncategorized',
            title: UNCATEGORIZED_HEADING,
            items: menu.uncategorized,
          },
        ]
      : []),
  ];

  if (sections.length === 0) {
    return (
      empty ?? (
        <EmptyState
          title="The menu isn't available yet"
          description="Please ask a member of staff for help."
        />
      )
    );
  }

  return (
    <div>
      {showCategories && sections.length > 1 ? <CategoryNav sections={sections} /> : null}
      <div className="space-y-8 pt-5">
        {sections.map((section) => (
          // Full-width rows: the section cancels `<main>`'s side padding.
          <section key={section.headingId} aria-labelledby={section.headingId} className="-mx-5">
            {/* Focused by its chip; the scroll margin keeps it clear of the sticky chips. */}
            <h2
              id={section.headingId}
              tabIndex={-1}
              className="mx-5 mb-3 scroll-mt-19 text-xl font-bold tracking-tight break-words text-text"
            >
              {section.title}
            </h2>
            <ul className="divide-y divide-border border-y border-border bg-surface">
              {section.items.map((item) => (
                <MenuItemRow
                  key={item.id}
                  item={item}
                  action={renderAction?.(item)}
                  count={inCart?.get(item.id) ?? 0}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

/**
 * The dish on the left; on the right a 112px column with the photo (when there is
 * one) above the cart control, so the controls line up down the whole menu.
 */
function MenuItemRow({
  item,
  action,
  count,
}: {
  item: CustomerMenuItem;
  action: ReactNode;
  count: number;
}) {
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const image = item.image && item.image.url !== brokenUrl ? item.image : null;
  return (
    <li className="flex items-start gap-3 px-5 py-5">
      <div className="min-w-0 flex-1">
        <p className="font-bold tracking-tight break-words text-text">{item.name}</p>
        {item.preparationTimeMinutes !== null ? (
          <p className="mt-1 text-xs font-medium text-text-muted">
            <span className="sr-only">Approximate preparation time: </span>~
            {item.preparationTimeMinutes} min
          </p>
        ) : null}
        {/* The count sits beside the price, so adding a dish does not make its row grow. */}
        <div className="mt-2 flex flex-wrap items-center gap-x-2">
          <p className="font-semibold text-text">
            <Money amountMinor={item.basePriceMinor} />
          </p>
          {count > 0 ? (
            <span className="rounded-full bg-accent px-2 text-xs leading-4 font-semibold whitespace-nowrap text-brand tabular-nums">
              {count} in cart
            </span>
          ) : null}
        </div>
      </div>
      {image || action ? (
        <div className="flex w-28 shrink-0 flex-col gap-2">
          {image ? (
            // A plain lazy <img>: the backend serves the stored WebP at its own size (O-2), and
            // the box is reserved, so the list does not shift. A photo that fails is removed.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={image.url}
              alt={`Photo of ${item.name}`}
              width={image.width}
              height={image.height}
              loading="lazy"
              decoding="async"
              onError={() => setBrokenUrl(image.url)}
              className="h-21 w-28 rounded-xl object-cover"
            />
          ) : null}
          {action}
        </div>
      ) : null}
    </li>
  );
}
