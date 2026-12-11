import { ExternalLink } from "lucide-react";

import { CopyButton } from "./CopyButton";
import { CAPTION, FOCUS, MONO } from "./tokens";

type DetailProps = {
  label: string;
  /** The whole identifier: it is shown whole, and copied whole. */
  value: string;
  /** What the copy button says it copies. */
  copyLabel: string;
  /** Its page on a block explorer, when it has one. */
  href?: string;
  /** What the link says it opens. */
  linkLabel?: string;
};

/** One identifier of a list of technical details: its name, the value, a copy. */
export function Detail({ label, value, copyLabel, href, linkLabel }: DetailProps) {
  return (
    <div className="flex items-start gap-1 border-t border-line py-2 first:border-t-0 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 py-1">
        <dt className={CAPTION}>{label}</dt>
        <dd className={`mt-0.5 break-all text-ink-2 ${MONO}`}>{value}</dd>
      </div>
      {href !== undefined && (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          aria-label={linkLabel}
          title={linkLabel}
          className={`inline-flex size-9 shrink-0 items-center justify-center rounded-control text-ink-3 transition-colors duration-[120ms] hover:bg-sunken hover:text-ink pointer-coarse:size-11 ${FOCUS}`}
        >
          <ExternalLink aria-hidden className="size-[1.125rem]" />
        </a>
      )}
      <CopyButton text={value} label={copyLabel} />
    </div>
  );
}
