import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { FOCUS, FOCUS_ON_DARK } from "./tokens";

type DisclosureProps = {
  /** What is folded away, in a few words: "Technical detail". */
  summary: string;
  children: ReactNode;
  /** For a disclosure on a toast. */
  onDark?: boolean;
  /** Told when it opens or closes. */
  onToggle?(open: boolean): void;
};

/**
 * What most people do not need to read, one press away: a key hash, a whole
 * address, a node's own words. It is the browser's `details`, so it opens
 * with the keyboard and is found by a search in the page.
 */
export function Disclosure({ summary, children, onDark = false, onToggle }: DisclosureProps) {
  return (
    <details
      className="group/fold text-small"
      onToggle={onToggle === undefined ? undefined : (event) => onToggle(event.currentTarget.open)}
    >
      <summary
        className={`-ml-1 inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-sm pr-1 font-medium pointer-coarse:min-h-11 ${
          onDark
            ? `text-white/75 hover:text-white ${FOCUS_ON_DARK}`
            : `text-ink-3 hover:text-ink ${FOCUS}`
        }`}
      >
        <ChevronRight
          aria-hidden
          className="size-4 transition-transform duration-[120ms] group-open/fold:rotate-90 motion-reduce:transition-none"
        />
        {summary}
      </summary>
      <div className="mt-1.5">{children}</div>
    </details>
  );
}
