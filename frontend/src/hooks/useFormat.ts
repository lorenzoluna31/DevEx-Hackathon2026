import { useMemo } from "react";

import { useT } from "@/i18n";
import { merchantName, useBusiness } from "@/lib/business";
import {
  type AmountOptions,
  durationParts,
  formatAmount,
  formatClock,
  formatCountdown,
  formatDateTime,
} from "@/lib/format";
import { TADA, tokenOf } from "@/lib/onesign";
import type { TokenAmount, TokenInfo } from "@/types";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const PER: Record<number, "minute" | "day" | "week" | "month"> = {
  [MINUTE]: "minute",
  [DAY]: "day",
  [7 * DAY]: "week",
  [30 * DAY]: "month",
};

const startOfDay = (ms: number) => {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

/**
 * The formatters of `lib/format`, bound to the language of the interface, and
 * the names the app gives to things. Money is said as money: "$20,00", with
 * the kind of test dollars as a small tag beside it, never as a token symbol.
 */
export function useFormat() {
  const t = useT();
  const business = useBusiness();
  return useMemo(() => {
    const locale = t.locale;
    const amount = (quantity: bigint, decimals: number, options?: AmountOptions) =>
      formatAmount(quantity, decimals, { locale, ...options });
    const cents = (quantity: bigint, decimals: number) =>
      amount(quantity, decimals, { minFractionDigits: 2, maxFractionDigits: 2 });

    /** An amount of a token, as a person reads it. */
    const money = (quantity: bigint, token: TokenInfo, signed = false): string => {
      const negative = quantity < 0n;
      const size = negative ? -quantity : quantity;
      const sign = signed ? (negative ? "−" : "+") : negative ? "−" : "";
      switch (token.kind) {
        case "usdm":
        case "test":
          return `${sign}$${cents(size, token.decimals)}`;
        case "ada":
          return `${sign}${cents(size, token.decimals)} ADA`;
        default:
          return `${sign}${amount(size, 0)} ${t.money.unknownToken}`;
      }
    };

    /** The tag that says which test dollars an amount is in. */
    const tag = (token: TokenInfo): string | null =>
      token.kind === "usdm"
        ? t.money.testDollars
        : token.kind === "test"
          ? t.money.testFaucet
          : token.kind === "ada"
            ? t.money.ada
            : null;

    /** "por mes", or "cada 5 minutos" when the period has no word of its own. */
    const per = (periodMs: number) => {
      const word = PER[periodMs];
      return word === undefined ? t.format.every(durationParts(periodMs)) : t.format.per[word];
    };

    return {
      amount,
      /** A balance: always two decimals, cut off rather than rounded up. */
      balance: cents,
      money,
      tag,
      /** "$20,00 USDM de prueba", in one string, for a sentence. */
      moneyWithTag: (quantity: bigint, token: TokenInfo) => {
        const label = tag(token);
        return label === null ? money(quantity, token) : `${money(quantity, token)} ${label}`;
      },
      /** Test ADA, to the cent. */
      ada: (lovelace: bigint) => money(lovelace, TADA),
      /** An amount with its token. */
      token: ({ quantity, token }: TokenAmount) => money(quantity, token),
      /** What was gained or lost, with its sign: "+$150,00", "−$20,00". */
      signedToken: ({ quantity, token }: TokenAmount) => money(quantity, token, true),
      /** What a plan costs: "$20,00 por mes". */
      price: (quantity: bigint, unit: string, periodMs: number) =>
        `${money(quantity, tokenOf(unit))} ${per(periodMs)}`,
      per,
      /** "5 minutos", "1 hora y 30 minutos". */
      duration: (ms: number) => t.format.duration(durationParts(ms)),
      every: (ms: number) => t.format.every(durationParts(ms)),
      /** How long ago, to the coarsest unit. */
      ago: (ms: number) =>
        ms < 5_000 ? t.format.justNow : t.format.ago(durationParts(ms).slice(0, 1)),
      countdown: (ms: number) => formatCountdown(ms),
      /** A moment, said as people say it: "hoy 15:05", "mañana 15:05", or a date. */
      when: (ms: number, now: number) => {
        const clock = formatClock(ms, locale);
        const days = Math.round((startOfDay(ms) - startOfDay(now)) / DAY);
        if (days === 0) return t.format.today(clock);
        if (days === 1) return t.format.tomorrow(clock);
        if (days === -1) return t.format.yesterday(clock);
        return formatDateTime(ms, locale);
      },
      dateTime: (ms: number) => formatDateTime(ms, locale),
      clock: (ms: number) => formatClock(ms, locale),
      /** A merchant by the name it goes by here, or by the start of its key. */
      merchant: (keyHash: string | null) =>
        keyHash === null
          ? t.common.merchant("")
          : (merchantName(keyHash, business) ?? t.common.merchant(keyHash.slice(0, 4).toUpperCase())),
      /** A whole number, grouped as the language does. */
      integer: (value: number) => new Intl.NumberFormat(locale).format(value),
    };
  }, [t, business]);
}

export type Format = ReturnType<typeof useFormat>;
