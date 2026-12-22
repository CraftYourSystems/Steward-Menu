import Link from 'next/link';

/**
 * A page's title bar: a round back button, the page title in the middle.
 * The back control stays a link with a spoken name ("Back to menu").
 */
export function PageTitleBar({
  id,
  title,
  back,
}: {
  /** The heading's id, for the page section's `aria-labelledby`. */
  id: string;
  title: string;
  back?: { href: string; label: string };
}) {
  return (
    <div className="mb-5 grid min-h-11 grid-cols-[2.75rem_1fr_2.75rem] items-center gap-2">
      {back ? (
        <Link
          href={back.href}
          aria-label={back.label}
          className="flex size-11 items-center justify-center rounded-full border border-border-control bg-surface text-text shadow-xs transition-transform hover:bg-accent-subtle motion-safe:active:scale-90"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-5"
          >
            <path d="M16 10H4m5-5-5 5 5 5" />
          </svg>
        </Link>
      ) : (
        <span />
      )}
      <h2 id={id} className="text-center text-xl font-bold tracking-tight text-text">
        {title}
      </h2>
      <span />
    </div>
  );
}
