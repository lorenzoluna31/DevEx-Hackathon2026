import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";

import { useT } from "@/i18n";
import { IconButton } from "@/ui/Button";
import { DIALOG_BACKDROP, DIALOG_PANEL } from "@/ui/tokens";

import "./modal.css";

/** How many modals are open: the page behind steps back for the first. */
let openModals = 0;

/**
 * The page steps back behind a modal (`modal.css`): it shrinks around the
 * middle of the screen, its corners rounded where the screen cuts it. Not
 * while the home's activity sheet is open over the screen: a page that
 * shrinks would carry the sheet away with it.
 */
function stepBack(): () => void {
  openModals += 1;
  const root = document.documentElement;
  const panel = document.querySelector<HTMLElement>(".app-panel");
  if (openModals === 1 && panel !== null && document.querySelector(".sheet[data-expanded]") === null) {
    const box = panel.getBoundingClientRect();
    panel.style.setProperty("--behind-origin", `${window.innerHeight / 2 - box.top}px`);
    panel.style.setProperty("--behind-top", `${Math.max(0, -box.top)}px`);
    panel.style.setProperty("--behind-bottom", `${Math.max(0, box.bottom - window.innerHeight)}px`);
    root.dataset.modal = "";
  }
  return () => {
    openModals = Math.max(0, openModals - 1);
    if (openModals === 0) delete root.dataset.modal;
  };
}

type ModalProps = {
  open: boolean;
  /** Asked for by Escape, by a click outside the panel and by the close button. */
  onClose(): void;
  title: string;
  children: ReactNode;
  /** The actions, kept at the bottom of the panel: the main one last. */
  footer?: ReactNode;
  /** `wide` for a dialog that holds a form with long fields or a stepper. */
  size?: "regular" | "wide";
};

/**
 * A modal dialog: a panel over a dark scrim.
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

  useEffect(() => (open ? stepBack() : undefined), [open]);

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
      // panel inside covers all of the dialog's own box.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className={`modal max-h-[min(90dvh,46rem)] w-[calc(100vw-1.5rem)] overflow-visible bg-transparent p-0 open:flex ${
        size === "wide" ? "max-w-[38rem]" : "max-w-[30rem]"
      } ${DIALOG_BACKDROP}`}
    >
      {open && (
        <div
          className={`modal-panel flex max-h-[min(90dvh,46rem)] w-full flex-col motion-safe:animate-dialog-in ${DIALOG_PANEL}`}
        >
          <span aria-hidden className="modal-grip" />
          <header className="flex items-start gap-4 px-5 pb-1 pt-5 sm:px-6">
            <h2 id={titleId} className="flex-1 pt-1 text-[1.1875rem] font-semibold leading-7 tracking-[-0.01em] text-ink">
              {title}
            </h2>
            <IconButton label={t.common.close} onClick={onClose} className="-mr-2">
              <X />
            </IconButton>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-2 sm:px-6">{children}</div>
          {footer !== undefined && (
            <footer className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2.5 rounded-b-panel border-t border-line bg-sunken px-5 py-3.5 sm:px-6">
              {footer}
            </footer>
          )}
        </div>
      )}
    </dialog>
  );
}
