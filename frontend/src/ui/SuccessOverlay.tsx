import { Check } from "lucide-react";
import { useEffect, useId, useRef } from "react";

import { useT } from "@/i18n";

import type { ConfirmPoint } from "./SlideToConfirm";

import "./confirm.css";

export type Success = {
  title: string;
  body?: string;
  /** `ok` for money sent or loaded and a subscription made; `brand` for one cancelled. */
  tone: "ok" | "brand";
  /** Where the circle grows from: where the slider was let go. */
  point: ConfirmPoint | null;
};

/**
 * The screen of a transaction confirmed on the chain: a circle grows from
 * where the slider was let go until it fills the screen, then "✓" and what
 * was done. A tap, Enter or Escape closes it. It is a modal `<dialog>` of its
 * own, over any dialog it comes from.
 */
export function SuccessOverlay({ success, onClose }: { success: Success | null; onClose(): void }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (success !== null && !dialog.open) dialog.showModal();
    if (success === null && dialog.open) dialog.close();
  }, [success]);

  const point = success?.point ?? null;
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className="success-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {success !== null && (
        <div
          className="success-burst"
          data-tone={success.tone}
          style={
            {
              "--burst-x": point === null ? "50%" : `${point.x}px`,
              "--burst-y": point === null ? "50%" : `${point.y}px`,
            } as React.CSSProperties
          }
        >
          <button type="button" autoFocus className="success-close" onClick={onClose}>
            <span aria-hidden className="success-check">
              <Check strokeWidth={3} className="size-9" />
            </span>
            <span id={titleId} className="success-title">
              {success.title}
            </span>
            {success.body !== undefined && <span className="success-body">{success.body}</span>}
            <span className="success-hint">{t.success.close}</span>
          </button>
        </div>
      )}
    </dialog>
  );
}
