import { act } from '@testing-library/react';

/** jsdom has no layout, so tests say which elements are in view (installed in `setup.ts`). */
const observers = new Set<FakeIntersectionObserver>();

export class FakeIntersectionObserver {
  readonly targets = new Set<Element>();
  constructor(readonly callback: IntersectionObserverCallback) {
    observers.add(this);
  }
  observe(target: Element) {
    this.targets.add(target);
  }
  unobserve(target: Element) {
    this.targets.delete(target);
  }
  disconnect() {
    observers.delete(this);
  }
}

/** Reports `changes` to whoever observes those elements, as the browser would after a scroll. */
export function reportInView(changes: [Element, boolean][]) {
  act(() => {
    for (const observer of observers) {
      const entries = changes
        .filter(([target]) => observer.targets.has(target))
        .map(([target, isIntersecting]) => ({ target, isIntersecting }));
      if (entries.length > 0) {
        observer.callback(
          entries as IntersectionObserverEntry[],
          observer as unknown as IntersectionObserver,
        );
      }
    }
  });
}
