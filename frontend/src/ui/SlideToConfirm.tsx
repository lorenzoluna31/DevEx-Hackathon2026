import { ArrowRight, LoaderCircle } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

import { useT } from "@/i18n";
import { noteSlide } from "@/lib/consent";
import { release, slideKey, slideShare } from "@/lib/slide";

import { FOCUS } from "./tokens";

import "./confirm.css";

export type ConfirmPoint = { x: number; y: number };

type SlideToConfirmProps = {
  /** What confirming does, with its amount: "Enviar $20,00". It names the slider. */
  action: string;
  /** Confirmed: where on the screen it was let go, for the circle that grows from there. */
  onConfirm(point: ConfirmPoint): void;
  /** Working: the knob stays at the end and the track says how it goes. */
  busy?: boolean;
  /** What the track says while it works: where the transaction is. */
  status?: string;
  /** `danger` for what takes something away: cancelling a subscription. */
  tone?: "brand" | "danger";
  disabled?: boolean;
};

/** The knob's inset in the track, px: `.slide` in `confirm.css`. */
const PAD = 5;

/**
 * "Deslizá para confirmar": a pill whose knob is dragged to its end before a
 * signature is asked for. Let go before most of the way, it springs back. It
 * is a slider for the keyboard (Enter or Space confirm, the arrows move it),
 * and a "Confirmar" button shows when the keyboard reaches it. To offer it
 * again after a failure, the owner mounts a new one (a new `key`).
 */
export function SlideToConfirm({ action, onConfirm, busy = false, status, tone = "brand", disabled = false }: SlideToConfirmProps) {
  const t = useT();
  const track = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x0: number; from: number } | null>(null);
  const [share, setShare] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [travel, setTravel] = useState(0);
  const held = busy || confirmed;
  const shown = held ? 1 : share;

  // The px the knob can run: the track's width less the knob and its insets.
  useLayoutEffect(() => {
    const element = track.current;
    if (element === null) return;
    const measure = () => setTravel(Math.max(0, element.clientWidth - (knob.current?.offsetWidth ?? 0) - 2 * PAD));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const confirm = (point: ConfirmPoint) => {
    if (disabled || held) return;
    setShare(1);
    setConfirmed(true);
    // The person's gesture: what lets the test wallet sign the operation it starts.
    noteSlide();
    onConfirm(point);
  };

  const knobCenter = (): ConfirmPoint => {
    const box = knob.current?.getBoundingClientRect();
    return box === undefined ? { x: window.innerWidth / 2, y: window.innerHeight / 2 } : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || held || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x0: event.clientX, from: share };
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const at = drag.current;
    if (at === null || at.id !== event.pointerId) return;
    setShare(slideShare(at.from * travel + event.clientX - at.x0, travel));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const at = drag.current;
    if (at === null || at.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    const reached = slideShare(at.from * travel + event.clientX - at.x0, travel);
    if (event.type !== "pointercancel" && release(reached) === "confirm") confirm({ x: event.clientX, y: event.clientY });
    else setShare(0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || held) return;
    const next = slideKey(event.key, share);
    if (next === null) return;
    event.preventDefault();
    if ("confirm" in next) confirm(knobCenter());
    else setShare(next.share);
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={track}
        className="slide"
        data-tone={tone}
        data-dragging={dragging || undefined}
        data-held={held || undefined}
        aria-disabled={disabled || undefined}
        style={{ "--slide-x": `${shown * travel}px`, "--slide-share": shown } as React.CSSProperties}
      >
        <span aria-hidden className="slide-fill" />
        <span aria-hidden className="slide-text">
          {busy && status !== undefined ? status : t.confirm.slide}
        </span>
        <div
          ref={knob}
          role="slider"
          tabIndex={disabled || held ? -1 : 0}
          aria-label={t.confirm.slideLabel(action)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(shown * 100)}
          aria-disabled={disabled || held || undefined}
          aria-busy={busy || undefined}
          className={`slide-knob ${FOCUS}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
        >
          {busy ? (
            <LoaderCircle aria-hidden className="size-5 animate-spin motion-reduce:animate-none" />
          ) : (
            <ArrowRight aria-hidden className="size-5" />
          )}
        </div>
      </div>
      {!held && !disabled && (
        <button
          type="button"
          className={`slide-confirm ${FOCUS}`}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            confirm({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
          }}
        >
          {t.confirm.button}
        </button>
      )}
    </div>
  );
}
