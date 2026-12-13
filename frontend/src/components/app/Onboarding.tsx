import { Check, Copy, Download, ExternalLink, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { useToasts } from "@/components/Toasts";
import { TxProgress } from "@/components/TxProgress";
import { WalletChooser, WrongNetwork } from "@/components/WalletDialog";
import { ADA_FAUCET_URL, FAUCET_ENABLED } from "@/config/network";
import { useFormat } from "@/hooks/useFormat";
import { showAsMine, useMyAccount } from "@/hooks/useMyAccount";
import { useTx } from "@/hooks/useTx";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { pendingAccount } from "@/lib/accounts";
import { createAccount, deposit, faucet } from "@/lib/actions";
import { downloadBackup, useBackedUp } from "@/lib/backup";
import { parseAmount } from "@/lib/format";
import { needsTestAda } from "@/lib/myAccount";
import { instanceOf, tokenOf, TTEST_TOKEN, tusdmToken } from "@/lib/onesign";
import type { PendingAccount } from "@/types";
import { Button } from "@/ui/Button";
import { Field } from "@/ui/Field";
import { Notice, Reason } from "@/ui/Notice";
import { FOCUS, SURFACE } from "@/ui/tokens";

export type OnboardingStep = "connect" | "ada" | "create" | "backup" | "fund" | "done";

/** Where a person stands on the way to an account with money in it. */
export function useOnboardingStep(need: { unit: string; amount: bigint } | null): OnboardingStep {
  const walletState = useWallet();
  const { owned, record, account } = useMyAccount();
  const backedUp = useBackedUp(record?.address ?? null);
  if (walletState.status !== "connected" || walletState.wrongNetwork) return "connect";
  if (!owned || record === null) {
    // A new wallet holds no ADA and cannot pay for an account: test ADA
    // first, unless an account was left half made, which goes on as it is.
    const resuming = walletState.wallet.keyHashes.includes(pendingAccount.get()?.owner ?? "");
    return needsTestAda(walletState.wallet.lovelace) && !resuming ? "ada" : "create";
  }
  if (!backedUp) return "backup";
  if (account === null) return "fund";
  const unit = need?.unit ?? null;
  const held = (account.tokens ?? [])
    .filter(({ token }) => (unit === null ? token.kind === "usdm" || token.kind === "test" : token.unit === unit))
    .reduce((sum, { quantity }) => sum + quantity, 0n);
  return held >= (need?.amount ?? 1n) ? "done" : "fund";
}

const NUMBER: Record<Exclude<OnboardingStep, "done">, number> = { connect: 1, ada: 2, create: 2, backup: 2, fund: 3 };

/**
 * The three steps to an account: connect the wallet, create the account (and
 * keep its copy), put money in it. Each step has one main button. `need` is
 * what a plan's first charge needs, when onboarding was opened from one.
 */
export function Onboarding({
  need,
  onSkipFund,
}: {
  need: { unit: string; amount: bigint } | null;
  onSkipFund?(): void;
}) {
  const t = useT();
  const step = useOnboardingStep(need);
  if (step === "done") return null;
  const number = NUMBER[step];
  return (
    <section className={`flex flex-col gap-5 p-5 sm:p-6 ${SURFACE}`} aria-labelledby="onboarding-title">
      <div>
        <p id="onboarding-title" className="text-small font-semibold text-ink-3">
          {t.onboarding.progress(number, 3)}
        </p>
        <div
          role="progressbar"
          aria-label={t.onboarding.title}
          aria-valuemin={0}
          aria-valuemax={3}
          aria-valuenow={number - 1}
          className="mt-2 grid grid-cols-3 gap-1.5"
        >
          {[1, 2, 3].map((n) => (
            <span
              key={n}
              className={`h-1.5 rounded-full transition-colors duration-200 ${n < number ? "bg-brand-ink" : n === number ? "brand-gradient" : "bg-sunken"}`}
            />
          ))}
        </div>
      </div>
      {step === "connect" && <ConnectStep />}
      {step === "ada" && <AdaStep />}
      {step === "create" && <CreateStep />}
      {step === "backup" && <BackupStep />}
      {step === "fund" && <FundStep need={need} onSkip={onSkipFund} />}
    </section>
  );
}

function StepHeading({ title, body }: { title: string; body: string }) {
  return (
    <div>
      <h2 className="text-title text-ink">{title}</h2>
      <p className="mt-1 text-body text-ink-2">{body}</p>
    </div>
  );
}

function ConnectStep() {
  const t = useT();
  const wallet = useWallet();
  return (
    <div className="flex flex-col gap-4">
      <StepHeading title={t.onboarding.steps.connect.title} body={t.onboarding.steps.connect.body} />
      {wallet.status === "connected" && wallet.wrongNetwork ? <WrongNetwork /> : <WalletChooser />}
    </div>
  );
}

/** How often the wallet is read again while it waits for test ADA, in ms. */
const ADA_POLL_MS = 8_000;

/**
 * Before the account: a wallet with no test ADA gets some from Cardano's
 * faucet. The wallet is read again every few seconds, so the step gives way
 * to "Create your account" by itself once the ADA is there.
 */
function AdaStep() {
  const t = useT();
  const toasts = useToasts();
  const walletState = useWallet();
  const { refresh } = walletState;
  const words = t.onboarding.steps.ada;
  const address = walletState.status === "connected" ? walletState.wallet.address : "";

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void refresh();
    }, ADA_POLL_MS);
    // Back from the faucet's tab, look at once.
    const now = () => void refresh();
    window.addEventListener("focus", now);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", now);
    };
  }, [refresh]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      toasts.push({ kind: "success", title: t.common.copied });
    } catch {
      toasts.push({ kind: "error", title: t.wallet.copyFailed });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <StepHeading title={words.title} body={words.body} />
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-body text-ink-2">
        {words.steps.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
      <p className="break-all rounded-control border border-line bg-sunken px-3 py-2 font-mono text-small text-ink-2">
        {address}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="primary" size="lg" block icon={<Copy />} onClick={copy}>
          {words.copy}
        </Button>
        <a
          href={ADA_FAUCET_URL}
          target="_blank"
          rel="noreferrer"
          className={`flex h-12 items-center justify-center gap-2 rounded-control border border-line-strong bg-surface text-body font-semibold text-ink transition-colors duration-150 hover:border-brand-ink hover:bg-brand-soft ${FOCUS}`}
        >
          {words.open}
          <ExternalLink aria-hidden className="size-4 text-ink-3" />
        </a>
      </div>
      <p role="status" className="flex items-center gap-2 text-small text-ink-3">
        <LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
        {words.waiting}
      </p>
    </div>
  );
}

function CreateStep() {
  const t = useT();
  const tx = useTx();
  const toasts = useToasts();
  const wallet = useWallet();
  const words = t.onboarding.steps.create;
  const [kept, setKept] = useState<PendingAccount | null>(() => pendingAccount.get());
  const [failure, setFailure] = useState<string | null>(null);
  const keyHashes = wallet.status === "connected" ? wallet.wallet.keyHashes : [];
  const resume = kept !== null && keyHashes.includes(kept.owner) ? kept : null;
  const running = tx.activity?.key === "create";
  const gate = tx.gate();
  // An extension asks once for each of the two transactions; the test wallet
  // asks once for the operation (lib/consent.ts).
  const confirmations = wallet.testWalletConnected ? 1 : 2;

  const keep = (pending: PendingAccount | null) => {
    pendingAccount.set(pending);
    setKept(pending);
  };
  const submit = async () => {
    setFailure(null);
    const result = await tx.run({ key: "create", title: words.running, success: words.done }, (session) =>
      createAccount(session, resume, {
        onLaunching: keep,
        onSeedRetry: () => toasts.push({ kind: "info", title: words.retrying }),
      }),
    );
    if (result.ok) {
      keep(null);
      const instance = instanceOf(result.value);
      showAsMine({ address: instance.wallet.address, params: result.value, tusdm: null });
    } else if (!result.error.quiet) {
      setFailure(result.error.message);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <StepHeading title={words.title} body={words.body} />
      {resume !== null && !running && <Notice kind="info">{words.resume}</Notice>}
      <p className="text-small font-medium text-ink-2">{t.onboarding.confirmations(confirmations)}</p>
      {running && tx.activity !== null && <TxProgress activity={tx.activity} />}
      {failure !== null && <Notice kind="error">{failure}</Notice>}
      <div className="flex flex-col gap-2">
        <Button variant="primary" size="lg" block loading={running} disabled={gate !== null} onClick={submit}>
          {resume === null ? words.button : t.common.continue}
        </Button>
        {gate !== null && !running && <Reason>{gate}</Reason>}
      </div>
    </div>
  );
}

function BackupStep() {
  const t = useT();
  const { record } = useMyAccount();
  const words = t.onboarding.steps.backup;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 text-small font-semibold text-ok">
        <Check aria-hidden className="size-4" />
        {t.onboarding.steps.create.done}
      </div>
      <StepHeading title={words.title} body={words.body} />
      <Button
        variant="primary"
        size="lg"
        block
        icon={<Download />}
        disabled={record === null}
        onClick={() => record !== null && downloadBackup(record)}
      >
        {words.button}
      </Button>
    </div>
  );
}

function FundStep({ need, onSkip }: { need: { unit: string; amount: bigint } | null; onSkip?(): void }) {
  const t = useT();
  const tx = useTx();
  const format = useFormat();
  const walletState = useWallet();
  const { record } = useMyAccount();
  const words = t.onboarding.steps.fund;
  const wallet = walletState.status === "connected" ? walletState.wallet : null;
  // The dollars of the plan, or whichever the wallet holds; tTEST, which the
  // faucet gives, when it holds none.
  const usedToken =
    need !== null
      ? tokenOf(need.unit)
      : wallet !== null && wallet.tusdm > 0n && wallet.ttest === 0n
        ? tusdmToken()
        : TTEST_TOKEN;
  const dollars =
    wallet === null ? 0n : usedToken.kind === "test" ? wallet.ttest : usedToken.kind === "usdm" ? wallet.tusdm : 0n;
  const suggested = need === null ? 50n * 10n ** 6n : need.amount * 3n;
  const [text, setText] = useState(() => (Number(suggested) / 1e6).toString());
  useEffect(() => {
    setText((Number(suggested) / 1e6).toString());
  }, [suggested]);

  const quantity = parseAmount(text, usedToken.decimals, t.locale);
  const faucetFirst = FAUCET_ENABLED && usedToken.kind === "test" && quantity !== null && quantity > dollars;
  const short = quantity !== null && quantity > dollars && !faucetFirst;
  const problem = quantity === null || quantity === 0n ? t.topUp.notAnAmount : short ? t.topUp.tooMuch : null;
  const gate = record === null ? t.tx.gate.connect : tx.gate({ owner: record.params.owner });
  const running = tx.activity?.key === "deposit" || tx.activity?.key === "faucet";
  const shown = quantity === null ? "" : format.money(quantity, usedToken);
  const confirmations = faucetFirst ? 2 : 1;

  const submit = async () => {
    if (record === null || quantity === null || problem !== null) return;
    if (faucetFirst) {
      const minted = await tx.run(
        { key: "faucet", title: t.testnet.faucetRunning, success: t.testnet.faucetDone },
        async (session) => {
          const result = await faucet(session);
          await walletState.refresh();
          return result;
        },
      );
      if (!minted.ok) return;
    }
    await tx.run(
      { key: "deposit", title: t.topUp.running(shown), success: t.topUp.done(shown), record },
      (session) => deposit(session, record, { tusdm: quantity, lovelace: null, unit: usedToken.unit }),
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <StepHeading title={words.title} body={words.body} />
      <Field
        label={words.amountLabel}
        value={text}
        onChange={setText}
        inputMode="decimal"
        error={problem}
        hint={wallet === null ? undefined : t.topUp.inWallet(format.moneyWithTag(dollars, usedToken))}
      />
      {dollars === 0n && !faucetFirst && <Notice kind="info">{words.noDollars}</Notice>}
      <p className="text-small font-medium text-ink-2">{t.onboarding.confirmations(confirmations)}</p>
      {running && tx.activity !== null && <TxProgress activity={tx.activity} />}
      <div className="flex flex-col gap-2">
        <Button variant="primary" size="lg" block loading={running} disabled={gate !== null || problem !== null} onClick={submit}>
          {quantity === null ? t.topUp.submitEmpty : t.topUp.submit(shown)}
        </Button>
        {gate !== null && !running && <Reason>{gate}</Reason>}
        {onSkip !== undefined && (
          <Button variant="ghost" onClick={onSkip}>
            {t.common.skip}
          </Button>
        )}
      </div>
    </div>
  );
}
