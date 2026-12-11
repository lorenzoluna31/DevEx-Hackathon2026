import { Check, FlaskConical, Layers, Scale, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

import { type Attack, ATTACKS, CHEATS, type Refuser } from "@/config/attacks";
import { useT } from "@/i18n";
import { Badge } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { Soon } from "@/ui/Notice";
import { CARD_TITLE, GLASS_CARD, GLASS_INSET, META, MONO } from "@/ui/tokens";

// Who refuses, as a chip. Ours are blue; the library's and the ledger's are
// neutral: they are not this project's.
const REFUSER_CHIP: Record<Refuser, string> = {
  pullPermissions: "border-[#0033AD]/20 bg-[#0033AD]/8 text-[#0033AD]",
  ownerDeposit: "border-[#0033AD]/20 bg-[#0033AD]/8 text-[#0033AD]",
  smartWallet: "border-white/80 bg-slate-100/80 text-slate-700",
  ledger: "border-white/80 bg-slate-900/8 text-[#0F172A]",
};

function Layer({ icon, name, owner, children }: { icon: ReactNode; name: string; owner: string; children: ReactNode }) {
  return (
    <li className={`flex flex-col gap-2 p-4 ${GLASS_INSET}`}>
      <span aria-hidden className="flex size-10 items-center justify-center rounded-xl bg-[#0033AD]/10 text-[#0033AD] [&>svg]:size-5">
        {icon}
      </span>
      <p className="font-bold leading-5 text-[#0F172A]">{name}</p>
      <p className={META}>{owner}</p>
      <p className="text-sm leading-6 text-slate-600">{children}</p>
    </li>
  );
}

/** One attack: what was tried, the rule that closes it, and who refused it. */
function AttackCard({ attack, order }: { attack: Attack; order: number }) {
  const t = useT();
  const words = t.security.attacks[attack.id];
  return (
    <li
      style={{ animationDelay: `${Math.min(order, 8) * 45}ms` }}
      className={`flex flex-col gap-4 p-5 motion-safe:animate-rise ${GLASS_CARD}`}
    >
      <div className="flex items-center justify-between gap-3">
        {/* The number is the attack's own, as docs/security.md lists it. */}
        <span className="text-sm font-bold tabular-nums text-slate-500">
          {t.security.attackLabel} {attack.number}
        </span>
        <Badge tone="alert">{t.security.rejected}</Badge>
      </div>

      <p className="text-[1.0625rem] font-bold leading-6 text-[#0F172A]">{words.attack}</p>

      <div>
        <p className={META}>{t.security.ruleLabel}</p>
        <p className="mt-0.5 text-sm leading-6 text-slate-600">{words.rule}</p>
      </div>

      <div className="mt-auto">
        <p className={META}>{t.security.refusedLabel}</p>
        <ul className="mt-1.5 flex flex-wrap gap-1.5">
          {attack.refusedBy.map((refuser) => (
            <li
              key={refuser}
              className={`inline-flex h-7 items-center rounded-lg border px-2.5 text-[0.8125rem] font-semibold ${REFUSER_CHIP[refuser]} ${
                refuser === "pullPermissions" || refuser === "ownerDeposit" ? MONO : ""
              }`}
            >
              {t.security.refusers[refuser]}
            </li>
          ))}
        </ul>
        {attack.ledgerRule !== undefined && (
          <p className={`mt-2 break-all text-slate-500 ${MONO}`}>{attack.ledgerRule}</p>
        )}
      </div>
    </li>
  );
}

/**
 * "Security": what a merchant, a stranger or a thief with a merchant's key
 * can try against a wallet, the rule that stops each attempt and who refuses
 * it (docs/security.md), and the place where a person will try it themselves.
 */
export function SecurityView() {
  const t = useT();
  const words = t.security;
  return (
    <div className="flex flex-col gap-5">
      <Card title={words.intro.title}>
        <p className="max-w-[70ch] text-[0.9375rem] leading-7 text-slate-600">{words.intro.body}</p>
        <ul className="mt-5 grid gap-3 @2xl:grid-cols-3">
          <Layer icon={<ShieldCheck />} name={words.layers.ours.name} owner={words.layers.ours.owner}>
            {words.layers.ours.body}
          </Layer>
          <Layer icon={<Layers />} name={words.layers.library.name} owner={words.layers.library.owner}>
            {words.layers.library.body}
          </Layer>
          <Layer icon={<Scale />} name={words.layers.ledger.name} owner={words.layers.ledger.owner}>
            {words.layers.ledger.body}
          </Layer>
        </ul>
      </Card>

      <section aria-labelledby="attacks-title" className="flex flex-col gap-4">
        <header className="px-1">
          <h2 id="attacks-title" className={CARD_TITLE}>
            {words.attacksTitle}
          </h2>
          <p className="mt-1 max-w-[70ch] text-sm leading-6 text-slate-600">
            {words.attacksNote} {words.intro.cast}
          </p>
        </header>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {ATTACKS.map((attack, index) => (
            <AttackCard key={attack.id} attack={attack} order={index} />
          ))}
          {/* What the battery shows is allowed: it is not an attack. */}
          <li className={`flex flex-col gap-4 p-5 ${GLASS_CARD}`}>
            <div className="flex justify-end">
              <Badge tone="pink">
                <Check aria-hidden className="size-3.5" strokeWidth={3} />
                {words.allowed.badge}
              </Badge>
            </div>
            <p className="text-[1.0625rem] font-bold leading-6 text-[#0F172A]">{words.allowed.title}</p>
            <p className="text-sm leading-6 text-slate-600">{words.allowed.body}</p>
          </li>
        </ul>
      </section>

      <Card title={words.cheat.title}>
        <p className="max-w-[70ch] text-[0.9375rem] leading-7 text-slate-600">{words.cheat.body}</p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {CHEATS.map((cheat) => (
            // Each sends a real transaction that must be refused: that takes
            // the signing of the next phase.
            <Button key={cheat.id} variant="dark" icon={<FlaskConical />} disabled>
              {words.cheat.buttons[cheat.id]}
            </Button>
          ))}
          <Soon>{t.common.availableIn6b}</Soon>
        </div>
      </Card>
    </div>
  );
}
