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
  /** What the step left behind: a countdown, a link to its transaction. */
  aside?: ReactNode;
};

// The current step is pink: it is the live one. Its number is written in the
// dark pink on white, which reads at any size, inside the pink ring.
const MARKER: Record<StepState, string> = {
  done: "bg-linear-to-b from-[#1952E0] to-[#0033AD] text-white shadow-[inset_0_1.5px_1px_rgba(255,255,255,0.38)]",
  current:
    "bg-white text-[#BE185D] ring-[3px] ring-[#EC4899] shadow-[0_0_0_7px_rgba(249,168,212,0.4)]",
  upcoming: "border border-white bg-slate-100 text-slate-500 shadow-[inset_0_2px_4px_rgba(15,23,42,0.07)]",
  failed: "border border-[#DC2626] bg-[#0F172A] text-[#DC2626]",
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
            className="relative flex gap-4 pb-6 last:pb-0"
          >
            {!last && (
              <span
                aria-hidden
                className={`absolute left-[1.0625rem] top-10 bottom-1 w-0.5 rounded-full ${
                  step.state === "done" ? "bg-[#0033AD]/60" : "bg-slate-200"
                }`}
              />
            )}
            <span
              className={`relative z-10 flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${MARKER[step.state]}`}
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
            <div className="min-w-0 flex-1 pt-1.5">
              <p
                className={`font-semibold leading-6 ${
                  step.state === "upcoming" ? "text-slate-600" : "text-[#0F172A]"
                }`}
              >
                {step.title}
              </p>
              <p className="mt-0.5 text-sm leading-6 text-slate-600">{step.body}</p>
              {step.aside !== undefined && <div className="mt-2">{step.aside}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
