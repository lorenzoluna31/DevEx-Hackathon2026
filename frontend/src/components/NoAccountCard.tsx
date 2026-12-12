import { ChevronDown, Plus } from "lucide-react";
import { useId, useState } from "react";

import { useSavedAccounts } from "@/hooks/useSavedAccounts";
import { useTx } from "@/hooks/useTx";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { accountsStore, downloadAccount, pendingAccount } from "@/lib/accounts";
import { createAccount } from "@/lib/actions";
import { demoAccount } from "@/lib/demo";
import { shorten } from "@/lib/format";
import { instanceOf } from "@/lib/onesign";
import type { PendingAccount } from "@/types";
import { Button } from "@/ui/Button";
import { Notice, Reason } from "@/ui/Notice";
import { BTN_BASE, BTN_SECONDARY, BTN_SIZE, CAPTION, MONO, PROSE, SURFACE } from "@/ui/tokens";

import { useToasts } from "./Toasts";

import { AccountDataForm } from "./AccountDataForm";
import { Modal } from "./Modal";
import { type Step, Stepper } from "./Stepper";
import { TxProgress } from "./TxProgress";

/**
 * Creating an account: two transactions, both the owner's. The Settings is
 * launched and waited for; only then is the wallet minted, since some wallets
 * do not sign a transaction that spends an output they have not seen in a
 * block. An account left between the two is picked up where it was: what the
 * second transaction needs is kept in this browser.
 */
export function CreateAccountDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useT();
  const tx = useTx();
  const toasts = useToasts();
  const wallet = useWallet();
  const words = t.createAccount;
  const [failure, setFailure] = useState<string | null>(null);
  // What was kept of an account left halfway, for the wallet that is connected.
  const [kept, setKept] = useState<PendingAccount | null>(() => pendingAccount.get());
  const keyHash = wallet.status === "connected" ? wallet.wallet.keyHash : null;
  const resume = kept !== null && kept.owner === keyHash ? kept : null;

  const running = tx.activity?.key === "create";
  // The second step begins once the first transaction is confirmed.
  const [launched, setLaunched] = useState(false);
  const second = resume !== null || launched;
  const steps: Step[] = [
    { ...words.steps.settings, state: second ? "done" : "current" },
    { ...words.steps.wallet, state: second ? "current" : "upcoming" },
  ];
  const reason = tx.gate();

  const close = () => {
    setFailure(null);
    onClose();
  };
  const keep = (pending: PendingAccount | null) => {
    pendingAccount.set(pending);
    setKept(pending);
  };
  const submit = async () => {
    setFailure(null);
    setLaunched(false);
    const result = await tx.run({ key: "create", title: words.running, success: words.done }, (session) =>
      createAccount(session, resume, {
        onLaunching: keep,
        onLaunched: () => setLaunched(true),
        onSeedRetry: () => toasts.push({ kind: "info", title: words.seedRetry }),
      }),
    );
    setLaunched(false);
    if (result.ok) {
      keep(null);
      const instance = instanceOf(result.value);
      const record = { address: instance.wallet.address, params: result.value, tusdm: null };
      accountsStore.save(record, "wallet");
      // Its parameters are kept in this browser alone: hand them over at once (audit OS-04).
      downloadAccount(record);
      toasts.push({ kind: "info", title: t.account.keepFile });
      onClose();
    } else {
      // A signature the person declined before anything was sent leaves no
      // Settings behind: `createAccount` checks the chain when it resumes.
      if (!result.error.quiet) setFailure(result.error.message);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={words.title}
      size="wide"
      footer={
        <>
          {reason !== null && !running && <Reason>{reason}</Reason>}
          <Button variant="secondary" onClick={close}>
            {t.common.cancel}
          </Button>
          <Button disabled={reason !== null} loading={running} icon={<Plus />} onClick={submit}>
            {resume === null ? words.submit : t.common.continue}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <p className={PROSE}>{words.intro}</p>
        {resume !== null && !running && <Notice kind="warning">{words.resume}</Notice>}
        <Stepper steps={steps} />
        {running && tx.activity !== null && <TxProgress activity={tx.activity} />}
        <p className="text-small text-ink-2">{words.after}</p>
        {failure !== null && <Notice kind="error">{failure}</Notice>}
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
  // The account deployed for the demo, when this build can derive it.
  const demo = demoAccount();

  return (
    <section className={`px-5 py-6 sm:px-8 sm:py-8 ${SURFACE}`}>
      <div className="max-w-[40rem]">
        <h2 className="text-title text-ink">{t.noAccount.title}</h2>
        <p className={`mt-2 ${PROSE}`}>{t.noAccount.pitch}</p>
      </div>

      {/* What an account gives, in the product's own three facts. */}
      <ul className="mt-6 grid gap-x-8 gap-y-4 border-y border-line py-5 sm:grid-cols-3">
        {t.noAccount.facts.map((fact) => (
          <li key={fact.title}>
            <p className="text-body font-semibold text-ink">{fact.title}</p>
            <p className="mt-0.5 text-small text-ink-3">{fact.body}</p>
          </li>
        ))}
      </ul>

      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-4">
        <Button size="lg" icon={<Plus />} onClick={() => setCreating(true)}>
          {t.noAccount.create}
        </Button>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
          <span className={CAPTION}>{t.noAccount.haveOne}</span>
          {demo !== null && (
            <Button variant="secondary" size="sm" onClick={() => accountsStore.save(demo, "wallet")}>
              {t.noAccount.demo}
            </Button>
          )}
          <button
            type="button"
            aria-expanded={pasting}
            aria-controls={formId}
            onClick={() => setPasting((shown) => !shown)}
            className={`${BTN_BASE} ${BTN_SIZE.sm} ${BTN_SECONDARY}`}
          >
            {t.noAccount.paste}
            <ChevronDown
              aria-hidden
              className={`size-4 transition-transform duration-[120ms] motion-reduce:transition-none ${pasting ? "rotate-180" : ""}`}
            />
          </button>
        </div>
      </div>

      <div id={formId} hidden={!pasting} className="mt-5 max-w-[40rem]">
        <AccountDataForm
          role="wallet"
          label={t.accountForm.label}
          placeholder={t.accountForm.placeholder}
          help={t.accountForm.help}
        />
      </div>

      {saved.accounts.length > 0 && (
        <div className="mt-6">
          <p className={CAPTION}>{t.noAccount.saved}</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {saved.accounts.map((account) => (
              <li key={account.address}>
                <button
                  type="button"
                  title={account.address}
                  onClick={() => accountsStore.select("wallet", account.address)}
                  className={`${BTN_BASE} ${BTN_SIZE.sm} ${BTN_SECONDARY} font-normal! ${MONO}`}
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
