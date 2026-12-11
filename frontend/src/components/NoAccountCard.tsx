import { ChevronDown, Plus } from "lucide-react";
import { useId, useState } from "react";

import { useSavedAccounts } from "@/hooks/useSavedAccounts";
import { useT } from "@/i18n";
import { accountsStore } from "@/lib/accounts";
import { shorten } from "@/lib/format";
import { Button } from "@/ui/Button";
import { Soon } from "@/ui/Notice";
import { BTN_GLASS, DOT_PINK, GLASS_CARD, META, MONO } from "@/ui/tokens";

import { AccountDataForm } from "./AccountDataForm";
import { Modal } from "./Modal";
import { type Step, Stepper } from "./Stepper";

/** Creating an account, spelled out: two transactions, both the owner's. */
export function CreateAccountDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useT();
  const words = t.createAccount;
  const steps: Step[] = [
    { ...words.steps.settings, state: "current" },
    { ...words.steps.wallet, state: "upcoming" },
  ];
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={words.title}
      size="wide"
      footer={
        <>
          <Soon>{t.common.availableIn6b}</Soon>
          <Button variant="glass" onClick={onClose}>
            {t.common.cancel}
          </Button>
          {/* Creating an account is two transactions: this phase only reads. */}
          <Button disabled icon={<Plus />}>
            {words.submit}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="text-sm leading-6 text-slate-600">{words.intro}</p>
        <Stepper steps={steps} />
        <p className="text-sm leading-6 text-slate-600">{words.after}</p>
      </div>
    </Modal>
  );
}

/**
 * What "My wallet" shows to someone without an account: what OneSign is, in
 * one line, the way to create an account, and the field where the data of an
 * account that already exists is pasted.
 */
export function NoAccountCard() {
  const t = useT();
  const saved = useSavedAccounts();
  const [creating, setCreating] = useState(false);
  const [pasting, setPasting] = useState(false);
  const formId = useId();

  return (
    <section
      className={`relative isolate overflow-hidden p-6 motion-safe:animate-rise sm:p-9 ${GLASS_CARD}`}
    >
      {/* Rings around a pink dot: a permission that is not there yet. */}
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 -z-10 hidden sm:block">
        <div className="relative size-80 rounded-full border border-[#0033AD]/10">
          <div className="absolute inset-10 rounded-full border border-[#0033AD]/12" />
          <div className="absolute inset-20 rounded-full border border-[#EC4899]/25" />
          <div className={`absolute left-1/2 top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 ${DOT_PINK}`} />
        </div>
      </div>

      <h2 className="max-w-xl text-2xl font-extrabold leading-tight tracking-[-0.02em] text-[#0F172A] sm:text-[2rem]">
        {t.noAccount.title}
      </h2>
      <p className="mt-3 max-w-xl text-base leading-7 text-slate-600">{t.noAccount.pitch}</p>

      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button size="lg" icon={<Plus />} onClick={() => setCreating(true)}>
          {t.noAccount.create}
        </Button>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <span className={META}>{t.noAccount.haveOne}</span>
          <button
            type="button"
            aria-expanded={pasting}
            aria-controls={formId}
            onClick={() => setPasting((shown) => !shown)}
            className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-[0.8125rem] font-semibold ${BTN_GLASS}`}
          >
            {t.noAccount.paste}
            <ChevronDown
              aria-hidden
              className={`size-4 transition-transform motion-reduce:transition-none ${pasting ? "rotate-180" : ""}`}
            />
          </button>
        </div>
      </div>

      <div id={formId} hidden={!pasting} className="mt-6 max-w-2xl">
        <AccountDataForm
          role="wallet"
          label={t.accountForm.label}
          placeholder={t.accountForm.placeholder}
          help={t.accountForm.help}
        />
      </div>

      {saved.accounts.length > 0 && (
        <div className="mt-6">
          <p className={META}>{t.noAccount.saved}</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {saved.accounts.map((account) => (
              <li key={account.address}>
                <button
                  type="button"
                  title={account.address}
                  onClick={() => accountsStore.select("wallet", account.address)}
                  className={`inline-flex h-9 cursor-pointer items-center rounded-xl border px-3 text-[#0F172A] ${BTN_GLASS} ${MONO}`}
                >
                  {shorten(account.address, 14, 6)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <CreateAccountDialog open={creating} onClose={() => setCreating(false)} />
    </section>
  );
}
