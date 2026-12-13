import { describe, expect, it } from "vitest";

import {
  CLOSE_DELAY_MS,
  OPEN_DELAY_MS,
  SIDEBAR_CLOSED,
  type SidebarEvent,
  type SidebarState,
  sidebarStep,
} from "./sidebar";

/** Runs events in order, firing a timer when one is asked for and `fire` names it. */
function run(events: (SidebarEvent["type"])[], from: SidebarState = SIDEBAR_CLOSED) {
  let state = from;
  let timer: "open" | "close" | null = null;
  const timers: { timer: "open" | "close"; ms: number }[] = [];
  for (const type of events) {
    const { state: next, effect } = sidebarStep(state, { type } as SidebarEvent);
    state = next;
    if (effect !== undefined) {
      timer = effect.timer;
      if (effect.timer !== null) timers.push(effect);
    }
    if ((type === "openTimer" && timer !== "open") || (type === "closeTimer" && timer !== "close")) {
      throw new Error(`${type} fired with no such timer running`);
    }
    if (type === "openTimer" || type === "closeTimer") timer = null;
  }
  return { state, timer, timers };
}

describe("the sidebar", () => {
  it("starts collapsed", () => {
    expect(SIDEBAR_CLOSED.open).toBe(false);
  });

  it("opens as soon as the keyboard's focus is inside it", () => {
    const { state, timer } = run(["focusIn"]);
    expect(state.open).toBe(true);
    expect(timer).toBeNull();
  });

  it("closes with Escape, with the focus still inside", () => {
    const { state } = run(["focusIn", "escape"]);
    expect(state).toMatchObject({ open: false, focused: true });
  });

  it("closes when the focus leaves it", () => {
    expect(run(["focusIn", "focusOut"]).state.open).toBe(false);
  });

  it("waits for a resting mouse before opening", () => {
    const entered = run(["pointerEnter"]);
    expect(entered.state.open).toBe(false);
    expect(entered.timers).toEqual([{ timer: "open", ms: OPEN_DELAY_MS }]);
    expect(run(["pointerEnter", "openTimer"]).state.open).toBe(true);
  });

  it("does not open for a mouse that only crosses it", () => {
    const { state, timer } = run(["pointerEnter", "pointerLeave"]);
    expect(state.open).toBe(false);
    expect(timer).toBeNull();
  });

  it("closes a while after the mouse leaves, and not if it comes back", () => {
    const left = run(["pointerEnter", "openTimer", "pointerLeave"]);
    expect(left.state.open).toBe(true);
    expect(left.timers.at(-1)).toEqual({ timer: "close", ms: CLOSE_DELAY_MS });
    expect(run(["pointerEnter", "openTimer", "pointerLeave", "closeTimer"]).state.open).toBe(false);
    const back = run(["pointerEnter", "openTimer", "pointerLeave", "pointerEnter"]);
    expect(back.state.open).toBe(true);
    expect(back.timer).toBeNull();
  });

  it("stays open while the focus is inside, even when the mouse leaves", () => {
    const { state, timer } = run(["focusIn", "pointerEnter", "pointerLeave"]);
    expect(state.open).toBe(true);
    expect(timer).toBeNull();
  });

  it("opens with a tap on the logo, and closes with a tap elsewhere", () => {
    const tapped = run(["toggle"]);
    expect(tapped.state).toMatchObject({ open: true, pinned: true });
    expect(run(["toggle", "outside"]).state.open).toBe(false);
    expect(run(["toggle", "toggle"]).state.open).toBe(false);
  });

  it("closes after a tab is chosen with a tap, and not under a resting mouse", () => {
    expect(run(["toggle", "navigate"]).state.open).toBe(false);
    expect(run(["pointerEnter", "openTimer", "navigate"]).state.open).toBe(true);
  });

  it("ignores a tap outside when nothing was tapped open", () => {
    const { state } = run(["focusIn", "outside"]);
    expect(state.open).toBe(true);
  });
});
