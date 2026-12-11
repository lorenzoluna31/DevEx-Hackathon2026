import { Check, X } from "lucide-react";
import type { ReactNode } from "react";

import { useT } from "@/i18n";

// The steps of something that takes several transactions, in order, with
// where it stands: subscribing is AddPermission, then propose, then a wait,
// then apply (docs/design.md, deviation D2).

export type StepState =
  /** It was done. */
  | "done"
  /** It is the one to do now. */
  | "current"
  /** Its turn has not come. */
  | "upcoming"
  /** It was tried and refused. */
  | "failed";

export type Step = {
  title: string;
  body: string;
  state: StepState;
  /** What the step is doing or left behind: a countdown, its transaction on its way. */
  aside?: ReactNode;
};

// A step is told by its mark as well as by its colour: a tick for what was
// done, its number in a ring for the one to do now, a cross for one refused.
const MARKER: Record<StepState, string> = {
  done: "bg-brand text-white",
  current: "bg-surface text-brand-ink ring-2 ring-brand-ink",
  upcoming: "border border-line-strong bg-sunken text-ink-3",
  failed: "bg-bad-solid text-white",
};

export function Stepper({ steps }: { steps: readonly Step[] }) {
  const t = useT();
  const label: Record<StepState, string> = {
    done: t.stepper.done,
    current: t.stepper.active,
    upcoming: t.stepper.pending,
    failed: t.stepper.failed,
  };
  return (
    <ol className="flex flex-col">
      {steps.map((step, index) => {
        const last = index === steps.length - 1;
        return (
          <li
            key={step.title}
            aria-current={step.state === "current" ? "step" : undefined}
            className="relative flex gap-3.5 pb-5 last:pb-0"
          >
            {!last && (
              // The line to the next step is drawn once this one is done.
              <span
                aria-hidden
                className={`absolute bottom-0 left-[0.8125rem] top-8 w-0.5 rounded-full ${
                  step.state === "done" ? "bg-brand-ink" : "bg-line"
                }`}
              />
            )}
            <span
              className={`relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full text-small font-semibold tabular-nums ${MARKER[step.state]}`}
            >
              {step.state === "done" ? (
                <Check aria-hidden className="size-4" strokeWidth={3} />
              ) : step.state === "failed" ? (
                <X aria-hidden className="size-4" strokeWidth={3} />
              ) : (
                index + 1
              )}
              <span className="sr-only">: {label[step.state]}</span>
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p
                className={`text-body font-semibold ${
                  step.state === "upcoming" ? "text-ink-2" : "text-ink"
                }`}
              >
                {step.title}
              </p>
              <p className="text-small text-ink-3">{step.body}</p>
              {step.aside !== undefined && <div className="mt-2.5">{step.aside}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
