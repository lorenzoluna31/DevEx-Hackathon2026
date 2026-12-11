import { CircleCheck, ExternalLink, FlaskConical, ShieldX } from "lucide-react";
import { useId, useState } from "react";

import { type CheatId, CHEATS } from "@/config/attacks";
import { explorerTxUrl, NETWORK_ID } from "@/config/network";
import { useAccount } from "@/hooks/useAccount";
import { useChain } from "@/hooks/useChain";
import { useFormat } from "@/hooks/useFormat";
import { useNow } from "@/hooks/useNow";
import { useSavedAccounts } from "@/hooks/useSavedAccounts";
import { useTx } from "@/hooks/useTx";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { cheat, CHEAT_MIN_WINDOW_MS, type CheatResult, overchargeOf } from "@/lib/actions";
import { describeRefusal } from "@/lib/errors";
import { formatCountdown, shorten } from "@/lib/format";
import { chargeStatus, tokenOf } from "@/lib/onesign";
import type { AccountView, ConnectedWallet, PermissionView } from "@/types";
import { Button } from "@/ui/Button";
import { Disclosure } from "@/ui/Disclosure";
import { Notice, Reason } from "@/ui/Notice";
import { LINK, MONO, PROSE, SURFACE } from "@/ui/tokens";

import { useToasts } from "./Toasts";
import { TxProgress } from "./TxProgress";

/**
 * Why an attack cannot be tried right now, in words, or null when it can.
 * The same conditions `cheat` checks on the chain's own clock before it
 * builds anything (`lib/actions.ts`).
 */
function cheatBlocker(
  id: CheatId,
  permission: PermissionView,
  account: AccountView,
  now: number,
  t: ReturnType<typeof useT>,
): string | null {
  if (!permission.pullerIsMember) return t.merchant.reasons.notMember;
  // The range of the attack is the one a charge of the current period would
  // carry: asked as if the period had not been charged.
  const current = chargeStatus({ ...permission, lastPeriod: -1 }, now, undefined, {
    minWindowMs: CHEAT_MIN_WINDOW_MS,
  });
  if (current.status === "ended") return t.errors.PERMISSION_ENDED;
  if (current.status === "waiting") {
    const countdown = formatCountdown(current.opensAt - now);
    return current.reason === "notStarted"
      ? t.errors.PERMISSION_NOT_STARTED(countdown)
      : t.errors.PERIOD_ENDING(countdown);
  }
  const words = t.security.cheat.blockers;
  if (id === "chargeTwice" && permission.lastPeriod !== current.period) return words.notChargedYet;
  if (id === "charge25") {
    const held =
      account.tokens.find((each) => each.token.unit === permission.token.unit)?.quantity ?? 0n;
    if (held <= permission.amount) return words.nothingMoreToTake;
  }
  return null;
}

/**
 * What an attack came to, said so that someone who never heard of Cardano
 * reads it in one look: the node refused it, who refused, and the balance of
 * the account before and after, which is the same.
 */
export function CheatOutcome({ result }: { result: CheatResult }) {
  const t = useT();
  const format = useFormat();
  const words = t.security.cheat.result;
  const token = tokenOf(result.unit);
  const amount = (quantity: bigint) => format.token({ token, quantity });
  const what = {
    chargeTwice: words.what.chargeTwice(result.tried.period),
    charge25: words.what.charge25(amount(result.tried.amount), amount(result.tried.limit)),
    chargeElsewhere: words.what.chargeElsewhere(shorten(result.tried.payee, 14, 6)),
  }[result.id];
  const refused = result.verdict === "refused";
  const untouched = result.untouched && result.before === result.after;

  return (
    <li
      data-cheat={result.id}
      data-verdict={result.verdict}
      className={`flex flex-col gap-2.5 rounded-control border bg-surface px-4 py-3.5 ${
        refused ? "border-line-strong" : "border-bad bg-bad-soft"
      }`}
    >
      <p className="flex items-center gap-2 text-[1.0625rem] font-semibold leading-6 text-ink">
        <ShieldX aria-hidden className="size-5 shrink-0 text-bad" />
        {refused ? words.refused : words.accepted}
      </p>
      <p className="text-small text-ink-2">
        {what} {refused ? describeRefusal(result.refusal, t) : words.acceptedBody}
      </p>
      {/* The proof that nothing was taken: the balance, read again from the chain. */}
      <p
        className={`flex items-start gap-2 border-t border-line pt-2.5 text-small font-medium ${
          untouched ? "text-ok" : "text-bad"
        }`}
      >
        {untouched && <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0" />}
        {untouched
          ? words.unchanged(amount(result.after))
          : words.changed(amount(result.before), amount(result.after))}
      </p>
      {!refused && (
        <a
          href={explorerTxUrl(result.txHash)}
          target="_blank"
          rel="noreferrer"
          className={`inline-flex items-center gap-1.5 self-start ${LINK} ${MONO}`}
        >
          {shorten(result.txHash, 10, 8)}
          <ExternalLink aria-hidden className="size-3.5" />
        </a>
      )}
      {result.technical !== "" && (
        <Disclosure summary={t.toasts.technical}>
          <p className={`max-h-48 overflow-y-auto break-all text-ink-2 ${MONO}`}>{result.technical}</p>
        </Disclosure>
      )}
    </li>
  );
}

/** The amount "charge more" would try to take, with its symbol. */
function overchargeLabel(permission: PermissionView, format: ReturnType<typeof useFormat>): string {
  return format.amount(overchargeOf(permission.amount), permission.token.decimals);
}

/**
 * "Try to cheat": three attacks a person sends themselves, with the merchant's
 * wallet connected, against the account picked in the merchant view. Each is a
 * real transaction, signed and submitted to preprod, that the node must
 * refuse. What comes back is shown in a toast and kept in the card: who
 * refused it, the node's own words, and the wallet's balance, unchanged.
 */
export function CheatCard() {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const tx = useTx();
  const toasts = useToasts();
  const wallet = useWallet();
  const { skew } = useChain();
  const saved = useSavedAccounts();
  const record =
    saved.accounts.find((account) => account.address === saved.selected.merchant) ?? null;
  const query = useAccount(record);
  const [results, setResults] = useState<CheatResult[]>([]);
  const words = t.security.cheat;
  const titleId = useId();
  const gateId = useId();

  const connected: ConnectedWallet | null = wallet.status === "connected" ? wallet.wallet : null;
  const account = query.status === "ready" ? query.account : null;
  const permission =
    account?.permissions.find((each) => each.puller === connected?.keyHash) ?? null;

  // What stands in the way of every attack, before each one's own reasons.
  const gate =
    record === null
      ? words.noAccount
      : connected === null
        ? t.merchant.reasons.connect
        : connected.networkId !== NETWORK_ID
          ? t.tx.gate.wrongNetwork
          : account === null
            ? query.status === "missing" || query.status === "error"
              ? t.account.errorTitle
              : t.common.loading
            : permission === null
              ? words.noPermission
              : tx.gate();

  const attempt = async (id: CheatId) => {
    if (record === null) return;
    const result = await tx.run({ key: `cheat:${id}`, title: words.running[id], record }, (session) =>
      cheat(session, record, id, () => Date.now() + skew),
    );
    if (!result.ok) return;
    const outcome = result.value;
    setResults((earlier) => [outcome, ...earlier].slice(0, 6));
    const token = tokenOf(outcome.unit);
    const held = (quantity: bigint) => format.token({ token, quantity });
    const balance =
      outcome.untouched && outcome.before === outcome.after
        ? words.result.unchanged(held(outcome.after))
        : words.result.changed(held(outcome.before), held(outcome.after));
    if (outcome.verdict === "refused") {
      toasts.push({
        kind: "refused",
        title: words.result.refused,
        detail: `${describeRefusal(outcome.refusal, t)} ${balance}`,
        technical: outcome.technical,
      });
    } else {
      toasts.push({
        kind: "error",
        title: words.result.accepted,
        detail: `${words.result.acceptedBody} ${balance}`,
        txHash: outcome.txHash,
      });
    }
  };

  return (
    <section aria-labelledby={titleId} className={`overflow-hidden ${SURFACE}`}>
      <div className="px-5 pt-6 sm:px-8 sm:pt-7">
        <h2 id={titleId} className="text-title text-ink">
          {words.title}
        </h2>
        <p className={`mt-2 max-w-[96ch] ${PROSE}`}>{words.body}</p>
        {record !== null && (
          <p className="mt-2 text-small text-ink-3">{words.account(shorten(record.address, 14, 6))}</p>
        )}
      </div>

      <div className="@container flex flex-col gap-4 px-5 pb-6 pt-5 sm:px-8 sm:pb-7">
        {/* What stands in the way of all three, said once. While one of them
            is on its way the others wait, and its own card says where it is. */}
        {gate !== null && gate !== t.tx.gate.busy && (
          <div id={gateId}>
            <Notice kind="warning">{gate}</Notice>
          </div>
        )}
        {query.status === "ready" && query.refreshError !== null && (
          <Notice kind="warning">{t.account.stale}</Notice>
        )}

        <ul className="grid gap-4 @3xl:grid-cols-3">
          {CHEATS.map((each) => {
            const own =
              gate !== null || permission === null || account === null
                ? null
                : cheatBlocker(each.id, permission, account, now, t);
            const blocked = gate !== null || own !== null;
            const running = tx.activity?.key === `cheat:${each.id}`;
            const label =
              each.id === "charge25" && permission !== null
                ? words.chargeMore(`${overchargeLabel(permission, format)} ${permission.token.symbol}`)
                : words.buttons[each.id];
            const outcome = results.find((result) => result.id === each.id);
            return (
              <li
                key={each.id}
                className="flex flex-col gap-3 rounded-control border border-line bg-sunken p-4"
              >
                {/* The question the attack asks; the node's answer comes under the button. */}
                <p className="text-body font-semibold text-ink">{words.questions[each.id]}</p>
                <Button
                  block
                  icon={<FlaskConical />}
                  disabled={blocked && !running}
                  loading={running}
                  onClick={() => attempt(each.id)}
                  data-cheat-button={each.id}
                  aria-describedby={
                    gate !== null ? gateId : own !== null ? `${gateId}-${each.id}` : undefined
                  }
                >
                  {label}
                </Button>
                {running && tx.activity !== null ? (
                  <TxProgress activity={tx.activity} />
                ) : (
                  own !== null && <Reason id={`${gateId}-${each.id}`}>{own}</Reason>
                )}
                {outcome !== undefined && (
                  <ul aria-live="polite" className="mt-auto flex flex-col">
                    <CheatOutcome result={outcome} />
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
