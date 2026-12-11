import { useMemo } from "react";

import { planOfMerchant } from "@/config/plans";
import { useT } from "@/i18n";
import {
  type AmountOptions,
  durationParts,
  formatAmount,
  formatClock,
  formatDateTime,
  formatSignedAmount,
  shorten,
} from "@/lib/format";
import { TADA } from "@/lib/onesign";
import type { TokenAmount } from "@/types";

/**
 * The formatters of `lib/format`, bound to the language of the interface, and
 * the names the app gives to things: a merchant, a period of time.
 */
export function useFormat() {
  const t = useT();
  return useMemo(() => {
    const locale = t.locale;
    const amount = (quantity: bigint, decimals: number, options?: AmountOptions) =>
      formatAmount(quantity, decimals, { locale, ...options });
    return {
      amount,
      /** A balance: always two decimals, cut off rather than rounded up. */
      balance: (quantity: bigint, decimals: number) =>
        amount(quantity, decimals, { minFractionDigits: 2, maxFractionDigits: 2 }),
      /** Test ADA, to the cent. */
      ada: (lovelace: bigint) =>
        `${amount(lovelace, TADA.decimals, { minFractionDigits: 2, maxFractionDigits: 2 })} ${TADA.symbol}`,
      /** An exact amount with its symbol: "20 tUSDM". */
      token: ({ quantity, token }: TokenAmount) =>
        `${amount(quantity, token.decimals)} ${token.symbol}`,
      /** What was gained or lost, with its sign: "+150 tUSDM", "−20 tUSDM". */
      signedToken: ({ quantity, token }: TokenAmount) =>
        `${formatSignedAmount(quantity, token.decimals, { locale })} ${token.symbol}`,
      /** "5 min", "1 h 30 min". */
      duration: (ms: number) => t.format.duration(durationParts(ms)),
      /** "cada 5 min" / "every 5 min". */
      every: (ms: number) => t.format.every(durationParts(ms)),
      /** How long ago, to the coarsest unit: "hace 12 s", "recién". */
      ago: (ms: number) =>
        ms < 5_000 ? t.format.justNow : t.format.ago(durationParts(ms).slice(0, 1)),
      dateTime: (ms: number) => formatDateTime(ms, locale),
      clock: (ms: number) => formatClock(ms, locale),
      /** A merchant by its plan's name, or by the start and end of its key. */
      merchant: (keyHash: string | null) =>
        keyHash === null
          ? t.common.merchant("")
          : (planOfMerchant(keyHash)?.name ?? t.common.merchant(shorten(keyHash, 6, 4))),
      /** A whole number, grouped as the language does. */
      integer: (value: number) => new Intl.NumberFormat(locale).format(value),
    };
  }, [t]);
}
