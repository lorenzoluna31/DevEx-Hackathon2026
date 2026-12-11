import { CircleAlert, Info } from "lucide-react";
import type { ReactNode } from "react";

import { ERROR_SOLID, GLASS_INSET } from "./tokens";

type NoticeProps = {
  /** `error` is for something that really failed: its mark is solid red. */
  kind?: "info" | "error";
  title?: string;
  children: ReactNode;
  /** What the person can do about it. */
  action?: ReactNode;
};

/** A few words inside a card: what is going on, and what to do about it. */
export function Notice({ kind = "info", title, children, action }: NoticeProps) {
  return (
    <div
      role={kind === "error" ? "alert" : undefined}
      className={`flex flex-wrap items-start gap-3 p-3.5 ${GLASS_INSET}`}
    >
      <span
        aria-hidden
        className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg ${
          kind === "error" ? ERROR_SOLID : "bg-[#0033AD]/10 text-[#0033AD]"
        }`}
      >
        {kind === "error" ? <CircleAlert className="size-4" /> : <Info className="size-4" />}
      </span>
      <div className="min-w-0 flex-1 basis-56 text-sm leading-6 text-slate-600">
        {title !== undefined && <p className="font-semibold text-[#0F172A]">{title}</p>}
        <div>{children}</div>
      </div>
      {action !== undefined && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}

/** The words under a button that this phase cannot press yet. */
export function Soon({ children }: { children: ReactNode }) {
  return <p className="text-[0.8125rem] font-medium text-slate-500">{children}</p>;
}
