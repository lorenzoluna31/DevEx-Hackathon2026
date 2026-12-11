import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

const LOOK = {
  info: { box: "border-line bg-sunken", icon: "text-brand-ink", Icon: Info },
  success: { box: "border-ok-line bg-ok-soft", icon: "text-ok", Icon: CircleCheck },
  warning: { box: "border-warn-line bg-warn-soft", icon: "text-warn", Icon: TriangleAlert },
  error: { box: "border-bad-line bg-bad-soft", icon: "text-bad", Icon: CircleAlert },
} as const;

type NoticeProps = {
  /**
   * `error` is for something that really failed, `warning` for something the
   * person should do, `success` for what just went well.
   */
  kind?: keyof typeof LOOK;
  title?: string;
  children?: ReactNode;
  /** What the person can do about it. */
  action?: ReactNode;
};

/** A few words inside a view: what is going on, and what to do about it. */
export function Notice({ kind = "info", title, children, action }: NoticeProps) {
  const { box, icon, Icon } = LOOK[kind];
  return (
    <div
      role={kind === "error" ? "alert" : undefined}
      className={`flex flex-wrap items-start gap-x-3 gap-y-2.5 rounded-control border px-3.5 py-3 ${box}`}
    >
      <Icon aria-hidden className={`mt-0.5 size-[1.125rem] shrink-0 ${icon}`} />
      <div className="min-w-0 flex-1 basis-56 text-small text-ink-2">
        {title !== undefined && <p className="font-semibold text-ink">{title}</p>}
        {children !== undefined && <div>{children}</div>}
      </div>
      {action !== undefined && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}

/** Why a button next to it cannot be pressed, in words. */
export function Reason({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="text-small text-ink-2">
      {children}
    </p>
  );
}
