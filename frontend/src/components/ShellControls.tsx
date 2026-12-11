import { Moon, Sun } from "lucide-react";
import { type KeyboardEvent, useRef } from "react";

import { type ChainStatus, useChain } from "@/hooks/useChain";
import { useFormat } from "@/hooks/useFormat";
import { setTheme, useTheme } from "@/hooks/useTheme";
import { LOCALES, useI18n, useT } from "@/i18n";
import { IconButton } from "@/ui/Button";
import { Status, type Tone } from "@/ui/Status";
import { FOCUS } from "@/ui/tokens";

// What the shell shows about the app itself, wherever there is room for it:
// in the sidebar of a wide screen, under the title of a narrow one.

const NETWORK_TONE: Record<ChainStatus, Tone> = {
  live: "ok",
  connecting: "neutral",
  unconfigured: "neutral",
  // Not reaching the chain is a real failure.
  offline: "bad",
};

/**
 * Whether preprod answers: "Preprod · Live" when it does, with the height of
 * the latest block the provider served, which moves as the chain does.
 */
export function NetworkStatus({ withBlock = false }: { withBlock?: boolean }) {
  const t = useT();
  const format = useFormat();
  const { status, tip } = useChain();
  const block = tip === null ? null : t.header.block(format.integer(tip.height));
  return (
    <div role="status" title={withBlock ? undefined : (block ?? undefined)} className="min-w-0">
      <Status tone={NETWORK_TONE[status]} live={status === "live"}>
        {t.header.network[status]}
      </Status>
      {withBlock && block !== null && (
        <p className="mt-0.5 pl-4 text-caption tabular-nums text-ink-3">{block}</p>
      )}
    </div>
  );
}

/** Light or dark: one button that says what it changes to. */
export function ThemeToggle() {
  const t = useT();
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <IconButton label={t.header.theme[next]} onClick={() => setTheme(next)}>
      {theme === "dark" ? <Sun /> : <Moon />}
    </IconButton>
  );
}

/** Spanish or English: two options, of which one is taken. */
export function LanguageToggle() {
  const { locale, setLocale, t } = useI18n();
  const group = useRef<HTMLDivElement>(null);

  // A radio group is one stop for the Tab key: the arrows move inside it.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    const next = LOCALES[(LOCALES.indexOf(locale) + step + LOCALES.length) % LOCALES.length];
    if (next === undefined) return;
    setLocale(next);
    group.current?.querySelector<HTMLButtonElement>(`[data-locale="${next}"]`)?.focus();
  };

  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={t.header.language}
      onKeyDown={onKeyDown}
      className="inline-flex shrink-0 rounded-control border border-line bg-sunken p-0.5"
    >
      {LOCALES.map((option) => {
        const chosen = option === locale;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={chosen}
            tabIndex={chosen ? 0 : -1}
            data-locale={option}
            lang={option}
            onClick={() => setLocale(option)}
            className={`h-8 min-w-10 cursor-pointer rounded-[0.5rem] px-2.5 text-small font-semibold uppercase transition-colors duration-[120ms] pointer-coarse:h-10 pointer-coarse:min-w-11 ${
              chosen ? "bg-surface text-ink shadow-card" : "text-ink-3 hover:text-ink"
            } ${FOCUS}`}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}
