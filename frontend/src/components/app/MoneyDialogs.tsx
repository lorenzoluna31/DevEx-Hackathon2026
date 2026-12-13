import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Modal } from "@/components/Modal";
import { TxProgress } from "@/components/TxProgress";
import { useFormat } from "@/hooks/useFormat";
import { useMyAccount } from "@/hooks/useMyAccount";
import { useTx } from "@/hooks/useTx";
import { useT } from "@/i18n";
import { useSavedAccounts } from "@/hooks/useSavedAccounts";
import { deposit, pay } from "@/lib/actions";
import { parseAmount, separators } from "@/lib/format";
import { pressKey } from "@/lib/keypad";
import { DOLLARS, looksLikeAddress, TADA } from "@/lib/onesign";
import { recentRecipients } from "@/lib/recipients";
import { paymentKeyHashOf } from "@/lib/wallet";
import type { TokenInfo } from "@/types";
import { Button } from "@/ui/Button";
import { Field } from "@/ui/Field";
import { Notice, Reason } from "@/ui/Notice";
import { type ConfirmPoint, SlideToConfirm } from "@/ui/SlideToConfirm";
import { type Success, SuccessOverlay } from "@/ui/SuccessOverlay";
import { CAPTION, FOCUS, PROSE } from "@/ui/tokens";

import { BigAmount, Keypad, RecentRecipients, RecipientChip, shortAddress, usePhone } from "./SendParts";

/** The test dollars a person can pick from, the ones with a balance first. */
function DollarPicker({
  value,
  onChange,
  balances,
}: {
  value: TokenInfo;
  onChange(token: TokenInfo): void;
  balances: Record<string, bigint>;
}) {
  const t = useT();
  const format = useFormat();
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-small font-semibold text-ink">{t.topUp.which}</legend>
      <div className="grid grid-cols-2 gap-2">
        {DOLLARS.map((token) => {
          const selected = token.unit === value.unit;
          return (
            <button
              key={token.unit}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(token)}
              className={`flex flex-col items-start rounded-control border px-3 py-2.5 text-left transition-colors duration-150 ${FOCUS} ${
                selected ? "border-brand-ink bg-brand-soft" : "border-line bg-sunken hover:border-line-strong"
              }`}
            >
              <span className="text-small font-semibold text-ink">{format.tag(token)}</span>
              <span className="text-caption text-ink-3 tabular-nums">
                {format.money(balances[token.unit] ?? 0n, token)}
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** "Cargar saldo": test dollars from the wallet into the account. */
export function TopUpDialog({
  open,
  onClose,
  suggested,
  onDone,
}: {
  open: boolean;
  onClose(): void;
  /** An amount to start with, in whole dollars: what a plan needs. */
  suggested?: string;
  onDone?(): void;
}) {
  const t = useT();
  const format = useFormat();
  const tx = useTx();
  const { record, wallet } = useMyAccount();
  const walletBalances: Record<string, bigint> = useMemo(
    () => (wallet === null ? {} : { [DOLLARS[0]!.unit]: wallet.tusdm, [DOLLARS[1]!.unit]: wallet.ttest }),
    [wallet],
  );
  const richest = DOLLARS.find((token) => (walletBalances[token.unit] ?? 0n) > 0n) ?? DOLLARS[1]!;
  const [token, setToken] = useState<TokenInfo>(richest);
  const [text, setText] = useState(suggested ?? "");
  const [success, setSuccess] = useState<Success | null>(null);

  useEffect(() => {
    if (open) {
      setText(suggested ?? "");
      setToken(richest);
    }
    // Only when it opens: the person's choice is kept while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const held = walletBalances[token.unit] ?? 0n;
  const quantity = text.trim() === "" ? null : parseAmount(text, token.decimals, t.locale);
  const problem =
    text.trim() === ""
      ? null
      : quantity === null || quantity === 0n
        ? t.topUp.notAnAmount
        : quantity > held
          ? t.topUp.tooMuch
          : null;
  const gate = record === null ? t.tx.gate.connect : tx.gate({ owner: record.params.owner });
  const ready = record !== null && quantity !== null && quantity > 0n && problem === null && gate === null;
  const shown = quantity !== null && quantity > 0n ? format.money(quantity, token) : null;

  const submit = async (point: ConfirmPoint) => {
    if (!ready || record === null || quantity === null) return;
    const amount = shown ?? "";
    const result = await tx.run(
      {
        key: "deposit",
        title: t.topUp.running(shown ?? ""),
        success: t.topUp.done(shown ?? ""),
        record,
      },
      (session) => deposit(session, record, { tusdm: quantity, lovelace: null, unit: token.unit }),
    );
    if (result.ok) {
      onClose();
      onDone?.();
      setSuccess({ title: t.success.loaded(amount), body: t.success.loadedBody, tone: "ok", point });
    }
  };
  const running = tx.activity?.key === "deposit";

  return (
    <>
    <Modal
      open={open}
      onClose={onClose}
      title={t.topUp.title}
      footer={
        <div className="flex w-full flex-col gap-2">
          {gate !== null && !running && <Reason>{gate}</Reason>}
          {running && tx.activity !== null && <TxProgress activity={tx.activity} />}
          <Button
            variant="primary"
            size="lg"
            block
            disabled={!ready}
            loading={running}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              void submit({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
            }}
          >
            {shown === null ? t.topUp.submitEmpty : t.topUp.submit(shown)}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <DollarPicker value={token} onChange={setToken} balances={walletBalances} />
        {held === 0n && <Notice kind="info">{t.topUp.noDollars}</Notice>}
        <Field
          label={t.topUp.amount}
          value={text}
          onChange={setText}
          inputMode="decimal"
          placeholder="20"
          first
          error={problem}
          hint={wallet === null ? undefined : t.topUp.inWallet(format.money(held, token))}
        />
        <p className={CAPTION}>{t.topUp.feesNote}</p>
        {shown !== null && problem === null && <p className={PROSE}>{t.topUp.confirm(shown)}</p>}
      </div>
    </Modal>
    <SuccessOverlay success={success} onClose={() => setSuccess(null)} />
    </>
  );
}

/**
 * "Enviar": money from the account to someone's wallet, in two steps. First
 * whom: the people paid lately, a tap away, or an address. Then how much: the
 * amount large, written on a phone with a keypad of its own, and a slide that
 * sends it.
 */
export function SendDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useT();
  const format = useFormat();
  const tx = useTx();
  const saved = useSavedAccounts();
  const { record, account, history } = useMyAccount();
  const phone = usePhone();
  const balances: Record<string, bigint> = useMemo(() => {
    const all: Record<string, bigint> = {};
    for (const { token, quantity } of account?.tokens ?? []) all[token.unit] = quantity;
    return all;
  }, [account]);
  const richest = DOLLARS.find((token) => (balances[token.unit] ?? 0n) > 0n) ?? DOLLARS[0]!;
  const [step, setStep] = useState<"to" | "amount">("to");
  const [token, setToken] = useState<TokenInfo>(richest);
  const [to, setTo] = useState("");
  const [text, setText] = useState("");
  // A new slider for each try: one that failed comes back to its start.
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  const [success, setSuccess] = useState<Success | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const amountId = useId();

  useEffect(() => {
    if (open) {
      setStep("to");
      setTo("");
      setText("");
      setToken(richest);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // On the amount's step, the amount has the focus: the keyboard, or the
  // keypad, writes there.
  useEffect(() => {
    if (open && step === "amount") amountRef.current?.focus();
  }, [open, step]);

  // OS-01: an account of OneSign, or any address a script holds, is not a
  // wallet: what is sent there by a plain payment cannot be spent again.
  const problemOf = (address: string): string | null => {
    const knownAccount =
      address === account?.address ||
      address === account?.settingsAddress ||
      saved.accounts.some((known) => known.address === address);
    return address === ""
      ? null
      : !looksLikeAddress(address)
        ? t.send.notAnAddress
        : !address.startsWith("addr_test1")
          ? t.send.notTestnet
          : knownAccount
            ? t.send.isAccount
            : paymentKeyHashOf(address) === null
              ? t.send.isContract
              : null;
  };
  const recipient = to.trim();
  const recipientProblem = problemOf(recipient);
  const recipientReady = recipient !== "" && recipientProblem === null;
  const recents =
    history.status === "ready"
      ? recentRecipients(history.history.entries, (address) => problemOf(address) === null)
      : [];
  const held = balances[token.unit] ?? 0n;
  const quantity = text.trim() === "" ? null : parseAmount(text, token.decimals, t.locale);
  const amountProblem =
    text.trim() === ""
      ? null
      : quantity === null || quantity === 0n
        ? t.send.notAnAmount
        : quantity > held
          ? t.send.tooMuch
          : null;
  const gate = record === null ? t.tx.gate.connect : tx.gate({ owner: record.params.owner });
  const ready =
    record !== null &&
    recipientReady &&
    quantity !== null &&
    quantity > 0n &&
    amountProblem === null &&
    gate === null;
  const shown = quantity !== null && quantity > 0n ? format.money(quantity, token) : null;
  const separator = separators(t.locale).decimal === "," ? "," : ".";

  const running = tx.activity?.key === "pay";
  const submit = async (point: ConfirmPoint) => {
    if (!ready || record === null || quantity === null) {
      setAttempt((count) => count + 1);
      return;
    }
    const amount = shown ?? "";
    const where = shortAddress(recipient);
    setSending(true);
    const result = await tx.run(
      { key: "pay", title: t.send.running(amount), success: t.send.done(amount), record },
      (session) => pay(session, record, recipient, { tusdm: quantity, unit: token.unit }),
    );
    setSending(false);
    if (result.ok) {
      onClose();
      setSuccess({ title: t.success.sent(amount), body: t.success.sentTo(where), tone: "ok", point });
    } else {
      setAttempt((count) => count + 1);
    }
  };

  const pick = (address: string) => {
    setTo(address);
    setStep("amount");
  };

  const footer =
    step === "to" ? (
      <Button variant="primary" size="lg" block disabled={!recipientReady} onClick={() => setStep("amount")}>
        {t.common.continue}
      </Button>
    ) : (
      <div className="flex w-full flex-col gap-3">
        {gate !== null && !running && <Reason>{gate}</Reason>}
        {running && tx.activity !== null && <TxProgress activity={tx.activity} />}
        {(ready || running) && shown !== null ? (
          <SlideToConfirm
            key={attempt}
            action={t.send.submit(shown)}
            onConfirm={(point) => void submit(point)}
            busy={running}
            status={tx.activity === null ? undefined : t.tx.phase[tx.activity.phase]}
          />
        ) : (
          <Button variant="primary" size="lg" block disabled>
            {shown === null ? t.send.submitEmpty : t.send.submit(shown)}
          </Button>
        )}
      </div>
    );

  return (
    <>
      <Modal open={open} onClose={onClose} title={t.send.title} footer={footer}>
        {step === "to" ? (
          <div className="flex flex-col gap-4">
            <RecentRecipients addresses={recents} onPick={pick} />
            <Field
              label={t.send.recipient}
              value={to}
              onChange={setTo}
              placeholder="addr_test1…"
              first
              error={recipientProblem}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <RecipientChip address={recipient} onChange={() => !running && setStep("to")} />
            <DollarPicker value={token} onChange={setToken} balances={balances} />
            <div className="flex flex-col items-center gap-1">
              <label htmlFor={amountId} className="text-small font-semibold text-ink-2">
                {t.send.amount}
              </label>
              <BigAmount
                id={amountId}
                inputRef={amountRef}
                value={text}
                onChange={setText}
                keypad={phone}
                sending={sending}
                invalid={amountProblem !== null}
                describedBy={`${amountId}-note`}
              />
              <p
                id={`${amountId}-note`}
                className={`text-center text-small ${amountProblem !== null ? "font-medium text-bad" : "text-ink-3"}`}
              >
                {amountProblem ?? t.send.available(format.money(held, token))}
              </p>
            </div>
            {phone && <Keypad separator={separator} onKey={(key) => setText((value) => pressKey(value, key, separator))} />}
            {account !== null && !phone && (
              <p className={CAPTION}>{t.send.adaAvailable(format.money(account.lovelace, TADA))}</p>
            )}
          </div>
        )}
      </Modal>
      <SuccessOverlay success={success} onClose={() => setSuccess(null)} />
    </>
  );
}
