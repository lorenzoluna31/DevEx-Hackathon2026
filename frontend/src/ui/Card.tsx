import { type ReactNode, useId } from "react";

import { HEADING, SURFACE } from "./tokens";

type CardProps = {
  title?: string;
  /** One line under the title: what the section is for. */
  hint?: ReactNode;
  /** What sits at the right of the title: a count, a small action. */
  aside?: ReactNode;
  children: ReactNode;
  /** Layout only: where the card sits in its grid. */
  className?: string;
  /** Without padding around the content: for a list that runs edge to edge. */
  flush?: boolean;
};

/** A panel with a title: the container of a section of a view. */
export function Card({ title, hint, aside, children, className = "", flush = false }: CardProps) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={title === undefined ? undefined : titleId}
      className={`flex flex-col ${SURFACE} ${className}`}
    >
      {title !== undefined && (
        <header className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 pt-5 sm:px-6">
          <div className="mr-auto min-w-0">
            <h2 id={titleId} className={HEADING}>
              {title}
            </h2>
            {hint !== undefined && <p className="mt-0.5 text-small text-ink-3">{hint}</p>}
          </div>
          {aside}
        </header>
      )}
      {/* A container: what is inside lays itself out by the card's width, not the window's. */}
      <div
        className={`@container flex min-h-0 flex-1 flex-col ${
          flush ? "pt-3" : `px-5 pb-5 sm:px-6 sm:pb-6 ${title === undefined ? "pt-5 sm:pt-6" : "pt-4"}`
        }`}
      >
        {children}
      </div>
    </section>
  );
}

type EmptyProps = {
  /** What will be here, and what brings it. */
  children: ReactNode;
  /** A mark for the thing that is missing. */
  icon?: ReactNode;
  /** What the person can do about it. */
  action?: ReactNode;
};

/** What a list says when it has nothing in it yet: what will show up, and when. */
export function Empty({ children, icon, action }: EmptyProps) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
      {icon !== undefined && (
        <span aria-hidden className="text-line-strong [&>svg]:size-7 [&>svg]:stroke-[1.5]">
          {icon}
        </span>
      )}
      <p className="max-w-[34ch] text-small text-ink-3">{children}</p>
      {action}
    </div>
  );
}

/** A bar of the outline of something on its way. */
export function Bone({ className = "" }: { className?: string }) {
  return <span aria-hidden className={`block rounded-md bg-off ${className}`} />;
}

/**
 * The outline of a list that is being read: rows with the shape of the real
 * ones, a title and a date on the left and an amount on the right.
 */
export function SkeletonRows({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden className="flex flex-col motion-safe:animate-pulse">
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="flex items-center gap-3 border-b border-line py-3.5 last:border-b-0"
        >
          <Bone className="size-5 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Bone className="h-3.5" />
            <Bone className="h-3 w-2/5" />
          </div>
          <Bone className="h-3.5 w-20" />
        </div>
      ))}
    </div>
  );
}
