import { type ReactNode, useId } from "react";

import { CARD_TITLE, GLASS_CARD } from "./tokens";

type CardProps = {
  title?: string;
  /** What sits at the right of the title: a count, a small action. */
  aside?: ReactNode;
  children: ReactNode;
  /** Layout only: where the card sits in its grid. */
  className?: string;
  /**
   * Its place in the page's entrance: the cards of a view rise one after
   * another, once, when the view opens.
   */
  order?: number;
};

/** A pane of glass with a title: the container of every section of a view. */
export function Card({ title, aside, children, className = "", order = 0 }: CardProps) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={title === undefined ? undefined : titleId}
      style={{ animationDelay: `${order * 70}ms` }}
      className={`flex flex-col p-5 motion-safe:animate-rise sm:p-6 ${GLASS_CARD} ${className}`}
    >
      {title !== undefined && (
        <header className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 id={titleId} className={`mr-auto ${CARD_TITLE}`}>
            {title}
          </h2>
          {aside}
        </header>
      )}
      {/* A container: what is inside lays itself out by the card's width, not the window's. */}
      <div className="@container flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/** What a list says when it has nothing in it yet: what will show up, and when. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm leading-6 text-slate-500">{children}</p>;
}

/** The shape of what is on its way: a few bars that breathe. */
export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-hidden className="flex flex-col gap-3 motion-safe:animate-pulse">
      {Array.from({ length: lines }, (_, index) => (
        <div
          key={index}
          className="h-11 rounded-2xl bg-slate-200/60"
          style={{ width: `${100 - index * 12}%` }}
        />
      ))}
    </div>
  );
}
