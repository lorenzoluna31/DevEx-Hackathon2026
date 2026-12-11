import { CircleCheck, ShieldX } from "lucide-react";

import { type Attack, ATTACKS, type Refuser } from "@/config/attacks";
import { useChain } from "@/hooks/useChain";
import { useT } from "@/i18n";
import { Card } from "@/ui/Card";
import { Tag } from "@/ui/Status";
import { CAPTION, FIGURE, MONO, PROSE, SURFACE } from "@/ui/tokens";

import { CheatCard } from "./CheatCard";

// Who refuses. Ours are this project's scripts, shown as code and in the
// brand's colour; the library's and the ledger's are neutral: they are not
// this project's.
const REFUSERS: readonly Refuser[] = ["pullPermissions", "ownerDeposit", "smartWallet", "ledger"];
const OURS: ReadonlySet<Refuser> = new Set(["pullPermissions", "ownerDeposit"]);

/** One attack of the battery: what was tried, the rule that closes it, and who refused it. */
function AttackRow({ attack }: { attack: Attack }) {
  const t = useT();
  const words = t.security.attacks[attack.id];
  return (
    <li className="grid gap-x-6 gap-y-2 border-t border-line px-5 py-4 sm:px-6 md:grid-cols-[2rem_minmax(0,1fr)_minmax(0,1.1fr)_15rem] md:py-3.5">
      {/* The number is the attack's own, as docs/security.md lists it. */}
      <p className="text-small font-semibold tabular-nums text-ink-3">
        <span className="md:sr-only">{t.security.attackLabel} </span>
        {attack.number}
      </p>
      <p className="text-body font-medium text-ink">{words.attack}</p>
      <p className="text-small text-ink-2">
        <span className="font-medium text-ink-3 md:sr-only">{t.security.ruleLabel}: </span>
        {words.rule}
      </p>
      <div>
        <p className="mb-1.5 text-small font-medium text-ink-3 md:sr-only">
          {t.security.refusedLabel}
        </p>
        <ul className="flex flex-wrap items-center gap-1.5">
          <li className="flex" title={t.security.rejected}>
            <ShieldX aria-hidden className="size-4 text-bad" />
            <span className="sr-only">{t.security.rejected}</span>
          </li>
          {attack.refusedBy.map((refuser) => (
            <li key={refuser} className="flex">
              <Tag tone={OURS.has(refuser) ? "brand" : "neutral"} code={OURS.has(refuser)}>
                {t.security.refusers[refuser]}
              </Tag>
            </li>
          ))}
        </ul>
        {attack.ledgerRule !== undefined && (
          <p className={`mt-1.5 break-all text-ink-3 ${MONO}`}>{attack.ledgerRule}</p>
        )}
      </div>
    </li>
  );
}

/**
 * "Security": what a merchant, a stranger or a thief with a merchant's key
 * can try against a wallet, the rule that stops each attempt and who refuses
 * it (docs/security.md), and the place where a person tries three of them
 * themselves, against preprod.
 *
 * The view leads with the fact, then with the place to try it: the battery
 * and the layers that refuse are the record behind both.
 */
export function SecurityView() {
  const t = useT();
  const words = t.security;
  const { chain, hasBlueprint } = useChain();
  // The figures of the headline are counted from the battery itself.
  const refused = ATTACKS.filter((attack) => attack.refusedBy.length > 0).length;
  const by = (refuser: Refuser) =>
    ATTACKS.filter((attack) => attack.refusedBy.includes(refuser)).length;

  return (
    <div className="flex flex-col gap-5">
      <section
        aria-labelledby="security-fact"
        className={`grid gap-x-12 gap-y-5 px-5 py-6 sm:px-8 sm:py-7 xl:grid-cols-[minmax(0,1fr)_17rem] ${SURFACE}`}
      >
        <div>
          <h2
            id="security-fact"
            className="text-[1.75rem] font-semibold leading-[1.15] tracking-[-0.02em] text-ink sm:text-[2.25rem]"
          >
            <span className="block tabular-nums">{words.hero.tested(ATTACKS.length)}</span>
            <span className="block tabular-nums">{words.hero.refused(refused)}</span>
          </h2>
          <p className={`mt-3 max-w-[70ch] ${PROSE}`}>{words.intro.body}</p>
        </div>
        <div className="border-t border-line pt-4 xl:border-l xl:border-t-0 xl:pl-8 xl:pt-0">
          <p className={CAPTION}>{words.hero.refusedBy}</p>
          <dl className="mt-2 flex flex-wrap gap-x-10 gap-y-2 xl:flex-col">
            {REFUSERS.map((refuser) => (
              // The figure leads; the name of who refused follows it.
              <div key={refuser} className="flex flex-row-reverse items-baseline justify-end gap-2.5">
                <dt
                  className={`text-small text-ink-2 ${OURS.has(refuser) ? "font-mono tracking-tight" : ""}`}
                >
                  {words.refusers[refuser]}
                </dt>
                <dd className={`${FIGURE} text-ink`}>{by(refuser)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-small text-ink-3">{words.hero.overlap}</p>
        </div>
      </section>

      {/* The attacks a person sends need the chain and the validators; the
          record of the battery below needs neither. */}
      {chain !== null && hasBlueprint && <CheatCard />}

      <Card
        title={words.attacksTitle}
        hint={
          <span className="block max-w-[84ch]">
            {words.attacksNote} {words.intro.cast}
          </span>
        }
        flush
      >
        <div
          aria-hidden
          className={`hidden gap-x-6 px-6 pb-2 pt-1 md:grid md:grid-cols-[2rem_minmax(0,1fr)_minmax(0,1.1fr)_15rem] ${CAPTION}`}
        >
          <span>#</span>
          <span>{words.attackLabel}</span>
          <span>{words.ruleLabel}</span>
          <span>{words.refusedLabel}</span>
        </div>
        <ol>
          {ATTACKS.map((attack) => (
            <AttackRow key={attack.id} attack={attack} />
          ))}
        </ol>
        {/* What the battery shows is allowed: it is not an attack. */}
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2 rounded-b-card border-t border-line bg-sunken px-5 py-4 sm:px-6">
          <Tag tone="ok">
            <CircleCheck aria-hidden className="size-3.5" />
            {words.allowed.badge}
          </Tag>
          <p className="min-w-0 flex-1 basis-64 text-small text-ink-2">
            <span className="font-semibold text-ink">{words.allowed.title}.</span>{" "}
            {words.allowed.body}
          </p>
        </div>
      </Card>

      <Card title={words.layers.title}>
        <ul className="grid gap-x-8 gap-y-5 @2xl:grid-cols-3">
          {(["ours", "library", "ledger"] as const).map((layer, index) => (
            <li key={layer} className="flex gap-3">
              <span
                aria-hidden
                className="flex size-6 shrink-0 items-center justify-center rounded-full border border-line-strong text-caption font-semibold tabular-nums text-ink-2"
              >
                {index + 1}
              </span>
              <div className="min-w-0">
                <p className="text-body font-semibold text-ink">{words.layers[layer].name}</p>
                <p className={CAPTION}>{words.layers[layer].owner}</p>
                <p className="mt-1 text-small text-ink-2">{words.layers[layer].body}</p>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
