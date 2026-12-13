import { ArrowRight, ListFilter, Search } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";

import { ActivityRow, EntryDetail, StatusRows, useEntryTitle } from "@/components/activity/rows";
import { useFormat } from "@/hooks/useFormat";
import { useMyAccount } from "@/hooks/useMyAccount";
import { useT } from "@/i18n";
import { filterEntries, type MoneyWay } from "@/lib/activityFilter";
import { go } from "@/lib/router";
import type { HistoryEntry } from "@/types";
import { Button, IconButton } from "@/ui/Button";
import { SkeletonRows } from "@/ui/Card";
import { Notice } from "@/ui/Notice";
import { FOCUS, INPUT } from "@/ui/tokens";

import "./sheet.css";

/** How many movements the sheet shows before it is expanded. */
const FIRST_ROWS = 6;
/** How far up (px) the handle is dragged to open the sheet, or down to close it. */
const OPEN_DRAG = 60;
const CLOSE_DRAG = 90;
/** A flick: px per ms. */
const FLICK = 0.5;
const OPEN_MS = 460;
const CLOSE_MS = 340;

const phone = () => window.matchMedia("(max-width: 1023.98px)").matches;
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The latest movements. On a phone it is a light sheet that rises at the foot
 * of the home: dragging its handle up (or pressing it) opens it over the whole
 * screen with a short spring, and down closes it. On a desktop it is a card.
 */
export function ActivitySheet() {
  const t = useT();
  const format = useFormat();
  const title = useEntryTitle();
  const { history } = useMyAccount();
  const [expanded, setExpanded] = useState(false);
  const [way, setWay] = useState<MoneyWay>("all");
  const [query, setQuery] = useState("");
  const [filtering, setFiltering] = useState(false);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState<HistoryEntry | null>(null);
  const [slot, setSlot] = useState(0);
  const sheet = useRef<HTMLElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; y0: number; dy: number; t0: number; moved: boolean } | null>(null);
  const moved = useRef(false);

  const entries = history.status === "ready" ? history.history.entries : [];
  const nameOf = (entry: HistoryEntry) => (entry.puller !== null ? format.merchant(entry.puller) : title(entry));
  const shown = filterEntries(entries, { way, query }, nameOf);
  const rows = expanded ? shown : shown.slice(0, FIRST_ROWS);

  const animate = (element: HTMLElement, from: number, to: number, ms: number, curve: string, done?: () => void) => {
    element.style.transition = "none";
    element.style.transform = from === 0 ? "" : `translateY(${from}px)`;
    if (still() || from === to) {
      element.style.transform = to === 0 ? "" : `translateY(${to}px)`;
      done?.();
      return;
    }
    void element.getBoundingClientRect();
    element.style.transition = `transform ${ms}ms ${curve}`;
    element.style.transform = to === 0 ? "" : `translateY(${to}px)`;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      element.removeEventListener("transitionend", finish);
      element.style.transition = "";
      done?.();
    };
    element.addEventListener("transitionend", finish);
    window.setTimeout(finish, ms + 80);
  };

  const expand = () => {
    const element = sheet.current;
    if (element === null) return;
    const before = element.getBoundingClientRect().top;
    setSlot(element.offsetHeight);
    flushSync(() => setExpanded(true));
    element.style.transform = "";
    const after = element.getBoundingClientRect().top;
    animate(element, before - after, 0, OPEN_MS, "var(--sheet-spring)");
  };

  const collapse = () => {
    const element = sheet.current;
    if (element === null) return;
    element.scrollTop = 0;
    const base = element.getBoundingClientRect().top - currentShift(element);
    const target = Math.min(holder.current?.getBoundingClientRect().top ?? window.innerHeight, window.innerHeight);
    animate(element, currentShift(element), target - base, CLOSE_MS, "var(--sheet-out)", () => {
      flushSync(() => setExpanded(false));
      element.style.transform = "";
    });
  };

  const toggle = () => (expanded ? collapse() : expand());

  // While open, the page behind does not scroll, and Escape closes it.
  useEffect(() => {
    if (!expanded) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && document.querySelector("dialog[open]") === null) {
        collapse();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      root.style.overflow = before;
      document.removeEventListener("keydown", onKey);
    };
    // `collapse` reads refs only: the sheet is the same while it is open.
  }, [expanded]);

  // A desktop has no sheet to open: one that grows past a phone's width closes.
  useEffect(() => {
    if (!expanded) return;
    const wide = window.matchMedia("(min-width: 1024px)");
    const onChange = () => {
      if (wide.matches) {
        if (sheet.current !== null) sheet.current.style.transform = "";
        setExpanded(false);
      }
    };
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, [expanded]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!phone() || event.button !== 0 || sheet.current === null) return;
    if ((event.target as HTMLElement).closest("input, [data-no-drag]") !== null) return;
    drag.current = { id: event.pointerId, y0: event.clientY, dy: 0, t0: performance.now(), moved: false };
    moved.current = false;
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const at = drag.current;
    const element = sheet.current;
    if (at === null || element === null || at.id !== event.pointerId) return;
    const raw = event.clientY - at.y0;
    if (!at.moved && Math.abs(raw) < 6) return;
    if (!at.moved) {
      at.moved = true;
      moved.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      element.style.transition = "none";
    }
    // Up opens a closed sheet and down closes an open one; the other way
    // gives a little, and comes back.
    at.dy = expanded ? (raw > 0 ? raw : raw * 0.2) : raw < 0 ? raw : raw * 0.2;
    element.style.transform = `translateY(${at.dy}px)`;
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const at = drag.current;
    drag.current = null;
    const element = sheet.current;
    if (at === null || element === null || !at.moved) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const speed = at.dy / Math.max(1, performance.now() - at.t0);
    if (!expanded && (at.dy < -OPEN_DRAG || speed < -FLICK)) expand();
    else if (expanded && (at.dy > CLOSE_DRAG || speed > FLICK)) collapse();
    else animate(element, at.dy, 0, 320, "var(--sheet-spring)");
  };

  const body =
    history.status === "loading" || history.status === "idle" ? (
      <div className="px-4 py-4 sm:px-5">
        <SkeletonRows rows={4} />
      </div>
    ) : history.status === "error" ? (
      <div className="px-4 py-4 sm:px-5">
        <Notice
          kind="error"
          action={
            <Button variant="secondary" size="sm" onClick={history.retry}>
              {t.common.retry}
            </Button>
          }
        >
          {t.activity.error}
        </Notice>
      </div>
    ) : (
      <ul className="divide-y divide-line">
        <StatusRows />
        {rows.map((entry) => (
          <li key={entry.txHash}>
            <ActivityRow entry={entry} onOpen={setOpen} />
          </li>
        ))}
        {entries.length === 0 ? (
          <li className="px-4 py-6 text-small text-ink-3 sm:px-5">{t.activity.empty}</li>
        ) : (
          shown.length === 0 && <li className="px-4 py-6 text-small text-ink-3 sm:px-5">{t.home.sheet.noMatch}</li>
        )}
      </ul>
    );

  return (
    <>
      {expanded && <div ref={holder} aria-hidden style={{ height: slot }} className="sheet-holder" />}
      <section ref={sheet} className="sheet" data-expanded={expanded || undefined} aria-labelledby="sheet-title">
        <div
          className="sheet-head"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <button
            type="button"
            className={`sheet-handle ${FOCUS}`}
            aria-expanded={expanded}
            aria-label={expanded ? t.home.sheet.collapse : t.home.sheet.expand}
            onClick={() => {
              if (moved.current) {
                moved.current = false;
                return;
              }
              toggle();
            }}
          >
            <span className="sheet-grip" />
          </button>
          <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-1 sm:px-5 lg:pt-4">
            <h2 id="sheet-title" className="text-heading text-ink">
              {t.activity.title}
            </h2>
            <div className="flex items-center gap-1" data-no-drag>
              <IconButton
                label={t.home.sheet.filter}
                aria-expanded={filtering}
                aria-controls="sheet-filters"
                onClick={() => setFiltering((value) => !value)}
                className={filtering || way !== "all" ? "bg-brand-soft text-brand-ink" : ""}
              >
                <ListFilter />
              </IconButton>
              <IconButton
                label={t.home.sheet.search}
                aria-expanded={searching}
                aria-controls="sheet-search"
                onClick={() => {
                  setSearching((value) => !value);
                  if (searching) setQuery("");
                }}
                className={searching ? "bg-brand-soft text-brand-ink" : ""}
              >
                <Search />
              </IconButton>
            </div>
          </div>
        </div>
        {filtering && (
          <div id="sheet-filters" role="group" aria-label={t.home.sheet.filter} className="flex gap-2 px-4 pb-3 sm:px-5">
            {(["all", "in", "out"] as const).map((each) => (
              <button
                key={each}
                type="button"
                aria-pressed={way === each}
                onClick={() => setWay(each)}
                className={`h-9 rounded-full border px-3.5 text-small font-semibold transition-colors duration-150 motion-reduce:transition-none pointer-coarse:h-11 ${
                  way === each ? "border-brand bg-brand text-white" : "border-line-strong text-ink-2 hover:border-ink-3"
                } ${FOCUS}`}
              >
                {t.home.sheet.kinds[each]}
              </button>
            ))}
          </div>
        )}
        {searching && (
          <div id="sheet-search" className="px-4 pb-3 sm:px-5">
            <label className="block">
              <span className="sr-only">{t.home.sheet.searchLabel}</span>
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t.home.sheet.searchPlaceholder}
                className={`h-11 ${INPUT}`}
              />
            </label>
          </div>
        )}
        {body}
        <div className="hidden px-4 pb-4 pt-1 sm:px-5 lg:block">
          <a href="/activity" onClick={go("activity")} className={`inline-flex items-center gap-1.5 rounded-control text-small font-semibold text-brand-ink hover:underline ${FOCUS}`}>
            {t.home.sheet.expand}
            <ArrowRight aria-hidden className="size-4" />
          </a>
        </div>
      </section>
      <EntryDetail entry={open} onClose={() => setOpen(null)} />
    </>
  );
}

/** The vertical shift a transform gives an element now, in px. */
function currentShift(element: HTMLElement): number {
  const transform = getComputedStyle(element).transform;
  if (transform === "none" || transform === "") return 0;
  return new DOMMatrixReadOnly(transform).m42;
}
