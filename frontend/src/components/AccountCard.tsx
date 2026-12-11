import { explorerAddressUrl } from "@/config/network";
import { useFormat } from "@/hooks/useFormat";
import { useT } from "@/i18n";
import { shorten } from "@/lib/format";
import type { AccountView } from "@/types";
import { LiveDot } from "@/ui/Badge";
import { CopyButton } from "@/ui/CopyButton";
import { MONO } from "@/ui/tokens";

/**
 * The account, as the one object of the page that is not glass on white: a
 * pane of blue glass that turns pink, lit from above, with a reflection across
 * it. It shows what the Smart Wallet holds and where it is.
 *
 * It is not a payment card: it has no chip, no brand and no number to keep
 * secret. The address on it is public.
 */
export function AccountCard({ account }: { account: AccountView }) {
  const t = useT();
  const format = useFormat();
  return (
    <article
      className="relative isolate flex min-h-[15rem] flex-col overflow-hidden rounded-[1.75rem] border border-white/20 bg-linear-to-br from-[#0033AD] via-[#3B3CE0] to-[#EC4899] p-6 text-white shadow-[0_26px_50px_-22px_rgba(0,51,173,0.6),0_14px_30px_-18px_rgba(236,72,153,0.45),inset_0_1.5px_1px_rgba(255,255,255,0.45),inset_0_-2px_3px_rgba(0,38,133,0.35)] motion-safe:animate-rise sm:p-7"
    >
      {/* The light on the glass: a line along the top edge, a reflection
          across it, a glow from inside, and two bubbles out of focus. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-x-8 top-0 h-px bg-linear-to-r from-transparent via-white/90 to-transparent" />
        <div className="absolute -left-1/4 -top-1/2 h-[200%] w-1/2 rotate-[24deg] bg-linear-to-r from-white/0 via-white/12 to-white/0" />
        <div className="absolute -bottom-24 -right-16 size-64 rounded-full bg-[#F9A8D4]/35 blur-3xl" />
        <div className="absolute right-12 top-10 size-20 rounded-full bg-[#F472B6]/45 blur-xl" />
        <div className="absolute -bottom-10 left-1/3 size-28 rounded-full bg-[#22D3EE]/30 blur-2xl" />
      </div>

      <header className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-white/85">{t.account.label}</p>
        <span className="inline-flex h-7 items-center gap-2 rounded-full border border-white/30 bg-white/15 px-3 text-xs font-semibold backdrop-blur-md">
          <LiveDot />
          {t.account.active}
        </span>
      </header>

      <div className="mt-auto pt-8">
        <p className="flex flex-wrap items-baseline gap-x-2.5 text-[2.75rem] font-extrabold leading-none tracking-[-0.03em] tabular-nums sm:text-[3.25rem]">
          {format.balance(account.tusdm, 6)}
          <span className="text-xl font-semibold tracking-normal text-white/85">tUSDM</span>
        </p>
        <p className="mt-2 text-[0.9375rem] font-medium tabular-nums text-white/85">
          {format.ada(account.lovelace)}
        </p>
      </div>

      <footer className="mt-5 flex items-center gap-1.5">
        <div className="min-w-0">
          <p className="text-xs font-medium text-white/75">{t.account.address}</p>
          <a
            href={explorerAddressUrl(account.address)}
            target="_blank"
            rel="noreferrer"
            title={account.address}
            className={`block truncate text-white underline decoration-white/30 underline-offset-2 hover:decoration-white focus-visible:outline-white ${MONO}`}
          >
            {shorten(account.address, 16, 8)}
          </a>
        </div>
        <CopyButton text={account.address} label={t.account.copyAddress} onDark />
      </footer>
    </article>
  );
}
