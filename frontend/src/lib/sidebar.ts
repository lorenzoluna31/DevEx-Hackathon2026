// When the glass sidebar of a desktop is open, as a small state machine. The
// component (`components/app/Sidebar.tsx`) feeds it the events of the page
// and runs the timers it asks for; the rules live here, where a test can run
// them without a browser.
//
// - A mouse opens it by resting on it: after OPEN_DELAY_MS, so that crossing
//   it on the way to somewhere else does not open it. It closes CLOSE_DELAY_MS
//   after the mouse leaves, so that a hand that slips out for a moment does
//   not make it flicker.
// - The keyboard opens it as soon as the focus is inside, and closes it when
//   the focus leaves. Escape closes it whatever opened it.
// - Where there is no mouse to rest (a tablet), a tap on the logo opens it and
//   a tap anywhere else closes it.

export const OPEN_DELAY_MS = 120;
export const CLOSE_DELAY_MS = 300;

export type SidebarState = {
  open: boolean;
  /** The mouse is over the sidebar. */
  hovering: boolean;
  /** The keyboard's focus is inside it. */
  focused: boolean;
  /** It was opened by a tap on the logo, and stays until a tap elsewhere. */
  pinned: boolean;
};

export const SIDEBAR_CLOSED: SidebarState = { open: false, hovering: false, focused: false, pinned: false };

export type SidebarEvent =
  | { type: "pointerEnter" }
  | { type: "pointerLeave" }
  | { type: "openTimer" }
  | { type: "closeTimer" }
  | { type: "focusIn" }
  | { type: "focusOut" }
  | { type: "escape" }
  | { type: "toggle" }
  | { type: "outside" }
  | { type: "navigate" };

/**
 * What the component does with its one timer after an event: start it (for
 * the opening or the closing, after `ms`), or stop it. Without an effect the
 * timer is left as it is.
 */
export type SidebarEffect = { timer: "open" | "close"; ms: number } | { timer: null };

const STOP: SidebarEffect = { timer: null };

/** The state after `event`, and what to do with the timer. */
export function sidebarStep(
  state: SidebarState,
  event: SidebarEvent,
): { state: SidebarState; effect?: SidebarEffect } {
  switch (event.type) {
    case "pointerEnter": {
      const next = { ...state, hovering: true };
      return state.open ? { state: next, effect: STOP } : { state: next, effect: { timer: "open", ms: OPEN_DELAY_MS } };
    }
    case "pointerLeave": {
      const next = { ...state, hovering: false };
      if (!state.open) return { state: next, effect: STOP };
      if (next.focused || next.pinned) return { state: next, effect: STOP };
      return { state: next, effect: { timer: "close", ms: CLOSE_DELAY_MS } };
    }
    case "openTimer":
      return state.hovering ? { state: { ...state, open: true } } : { state };
    case "closeTimer":
      return !state.hovering && !state.focused && !state.pinned ? { state: { ...state, open: false } } : { state };
    case "focusIn":
      return { state: { ...state, focused: true, open: true }, effect: STOP };
    case "focusOut": {
      const next = { ...state, focused: false };
      return { state: { ...next, open: next.open && (next.hovering || next.pinned) }, effect: STOP };
    }
    case "escape":
      return { state: { ...state, open: false, pinned: false }, effect: STOP };
    case "toggle":
      return state.open
        ? { state: { ...state, open: false, pinned: false }, effect: STOP }
        : { state: { ...state, open: true, pinned: true }, effect: STOP };
    case "outside":
      return state.pinned ? { state: { ...state, open: false, pinned: false }, effect: STOP } : { state };
    case "navigate": {
      // A tab chosen with a tap closes what the tap opened; a mouse resting
      // on it, or the focus inside, keep it open.
      const next = { ...state, pinned: false };
      return { state: { ...next, open: next.open && (next.hovering || next.focused) } };
    }
  }
}
