'use client';

import { useEffect, useRef, useState } from 'react';

/** The sticky row's height plus a little air: a section above this line is out of view. */
const OBSERVED_AREA = '-72px 0px 0px 0px';

/**
 * A sticky row of chips, one per menu section, in the menu's order. A chip takes
 * the guest to its heading. The marked chip follows the section in view; a pressed
 * chip stays marked while its section is in view, because a short last section
 * cannot scroll all the way up.
 */
export function CategoryNav({ sections }: { sections: { headingId: string; title: string }[] }) {
  const [inView, setInView] = useState<ReadonlySet<string>>(new Set());
  const [pressed, setPressed] = useState<string | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const current =
    pressed && inView.has(pressed)
      ? pressed
      : sections.find(({ headingId }) => inView.has(headingId))?.headingId;

  const headingIds = sections.map(({ headingId }) => headingId).join(' ');
  useEffect(() => {
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          const id = target.getAttribute('aria-labelledby')!;
          if (isIntersecting) visible.add(id);
          else visible.delete(id);
        }
        setInView(new Set(visible));
        setPressed((id) =>
          entries.some(
            ({ target, isIntersecting }) =>
              !isIntersecting && target.getAttribute('aria-labelledby') === id,
          )
            ? null
            : id,
        );
      },
      { rootMargin: OBSERVED_AREA },
    );
    for (const id of headingIds.split(' ')) {
      const section = document.getElementById(id)?.closest('section');
      if (section) observer.observe(section);
    }
    return () => observer.disconnect();
  }, [headingIds]);

  // Keep the marked chip in sight. Only the row scrolls, never the page.
  useEffect(() => {
    const chip = row.current?.querySelector<HTMLElement>('[aria-current]');
    if (chip && row.current) row.current.scrollLeft = chip.offsetLeft - 20;
  }, [current]);

  const goTo = (headingId: string) => {
    const heading = document.getElementById(headingId);
    if (!heading) return;
    heading.scrollIntoView();
    heading.focus({ preventScroll: true });
    setPressed(headingId);
  };

  return (
    <nav
      aria-label="Menu categories"
      className="sticky top-0 z-10 -mx-5 border-b border-border bg-background"
    >
      <div
        ref={row}
        // Firefox otherwise adds the overflowing row as an unnamed Tab stop; each chip scrolls into view on focus.
        tabIndex={-1}
        className="relative flex [scrollbar-width:none] gap-2 overflow-x-auto px-5 py-2"
      >
        {sections.map(({ headingId, title }) => {
          const isCurrent = headingId === current;
          return (
            <a
              key={headingId}
              href={`#${headingId}`}
              aria-current={isCurrent ? 'true' : undefined}
              onClick={(event) => {
                // Not a history entry: Back leaves the menu instead of replaying the chips.
                event.preventDefault();
                goTo(headingId);
              }}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-full border-[1.5px] px-4 text-sm font-semibold ${
                isCurrent
                  ? 'border-brand bg-brand text-brand-contrast'
                  : 'border-border-control bg-surface text-text hover:bg-accent-subtle'
              }`}
            >
              <span className="max-w-56 truncate">{title}</span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}
