import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";

import { useT } from "@/i18n";
import { IconButton } from "@/ui/Button";
import { MODAL_BACKDROP, MODAL_CARD } from "@/ui/tokens";

type ModalProps = {
  open: boolean;
  /** Asked for by Escape, by a click outside the card and by the close button. */
  onClose(): void;
  title: string;
  children: ReactNode;
  /** The actions, kept at the bottom of the card. */
  footer?: ReactNode;
  /** `wide` for a modal that holds a form with long fields or a stepper. */
  size?: "regular" | "wide";
};

/**
 * A modal dialog: a card of glass over a blurred scrim.
 *
 * It is the browser's own `<dialog>`, opened as a modal: the focus is kept
 * inside it and goes back to where it was when it closes, the page behind it
 * cannot be reached, and Escape closes it.
 */
export function Modal({ open, onClose, title, children, footer, size = "regular" }: ModalProps) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Escape asks to close; whoever owns `open` decides.
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A click that lands on the dialog itself is a click on the scrim: the
      // card inside covers all of the dialog's own box.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className={`max-h-[min(88dvh,46rem)] w-[calc(100vw-2rem)] overflow-visible bg-transparent p-0 open:flex ${
        size === "wide" ? "max-w-2xl" : "max-w-lg"
      } ${MODAL_BACKDROP}`}
    >
      {open && (
        <div
          className={`flex max-h-[min(88dvh,46rem)] w-full flex-col motion-safe:animate-modal-in ${MODAL_CARD}`}
        >
          <header className="flex items-start gap-4 px-6 pb-2 pt-6 sm:px-7">
            <h2 id={titleId} className="flex-1 text-xl font-bold tracking-[-0.01em] text-[#0F172A]">
              {title}
            </h2>
            <IconButton label={t.common.close} onClick={onClose} className="-mr-2 -mt-1">
              <X />
            </IconButton>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2 sm:px-7">{children}</div>
          {footer !== undefined && (
            <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-900/8 px-6 py-4 sm:px-7">
              {footer}
            </footer>
          )}
        </div>
      )}
    </dialog>
  );
}
