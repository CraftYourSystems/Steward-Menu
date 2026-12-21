/**
 * The page's top bar on the page colour: the restaurant name and the table as a
 * chip. The menu page greets the guest with a large header; every later page
 * has one 48px row. It bleeds to the edges of `<main>` (whose padding it cancels).
 */
export function RestaurantHeader({
  restaurantName,
  tableNumber,
  eyebrow,
}: {
  restaurantName: string;
  tableNumber: number | string;
  /** The small label above the name ("Welcome to"). Only the menu page's large header has it. */
  eyebrow?: string | undefined;
}) {
  return (
    <header
      className={`-mx-5 -mt-6 flex justify-between gap-4 border-b border-border bg-background px-5 ${
        eyebrow ? 'mb-6 items-start pt-6 pb-5' : 'mb-5 min-h-12 items-center py-2'
      }`}
    >
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-1 text-xs font-semibold tracking-eyebrow text-brand uppercase">
            {eyebrow}
          </p>
        ) : null}
        <h1
          className={`break-words text-text ${
            eyebrow ? 'font-display text-3xl leading-[2.125rem]' : 'text-base font-bold'
          }`}
        >
          {restaurantName}
        </h1>
      </div>
      <p className="shrink-0 rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-brand">
        Table {tableNumber}
      </p>
    </header>
  );
}
