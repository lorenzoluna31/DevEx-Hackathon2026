import { ArrowDownToLine, Send } from "lucide-react";
import { useState } from "react";

import { paysToScript } from "@off-chain/tx/owner.js";

import { useFormat } from "@/hooks/useFormat";
import { useTx } from "@/hooks/useTx";
import { useWallet } from "@/hooks/useWallet";
import { useT } from "@/i18n";
import { deposit, pay } from "@/lib/actions";
import { parseAmount } from "@/lib/format";
import { looksLikeAddress, TADA, tusdmToken } from "@/lib/onesign";
import type { AccountRecord, AccountView } from "@/types";
import { Button } from "@/ui/Button";
import { Field } from "@/ui/Field";
import { Notice, Reason } from "@/ui/Notice";
import { PROSE } from "@/ui/tokens";

import { Modal } from "./Modal";
import { TxProgress } from "./TxProgress";

// The two ways the owner moves money: into the account, and out of it to
// someone. Each is a dialog with a form, and one transaction.

/** What an amount field says about what was typed in it. */
function amountError(
  text: string,
  decimals: number,
  notAnAmount: string,
  locale?: string,
): string | null {
  return text.trim() === "" || parseAmount(text, decimals, locale) !== null ? null : notAnAmount;
}

type DialogProps = {
  open: boolean;
  onClose(): void;
  account: AccountView;
  record: AccountRecord | null;
};

/**
 * Deposit tUSDM, and ADA, into the account: `buildDeposit`, which only the
 * owner can sign. Left empty, the ADA is what the account needs to hold a
 * full list of permissions once the deposit is in, as the CLI works it out.
 */
export function DepositDialog({ open, onClose, account, record }: DialogProps) {
  const t = useT();
  const format = useFormat();
  const tx = useTx();
  const wallet = useWallet();
  const [amount, setAmount] = useState("");
  const [ada, setAda] = useState("");
  const [failure, setFailure] = useState<string | null>(null);

  const connected = wallet.status === "connected" ? wallet.wallet : null;
  const tusdm = parseAmount(amount, 6, t.locale);
  const lovelace = ada.trim() === "" ? null : parseAmount(ada, 6, t.locale);
  const amountProblem =
    amountError(amount, 6, t.pay.notAnAmount, t.locale) ??
    (tusdm !== null && connected !== null && tusdm > connected.tusdm ? t.deposit.tooMuch : null);
  const adaProblem = amountError(ada, 6, t.pay.notAnAmount, t.locale);
  // Something to deposit: tUSDM, or ADA alone.
  const something = (tusdm ?? 0n) > 0n || (lovelace ?? 0n) > 0n;
  const depositToken = tusdmToken(record?.tusdm ?? undefined);
  const previewParts = [
    tusdm !== null && tusdm > 0n ? format.token({ token: depositToken, quantity: tusdm }) : "",
    lovelace !== null && lovelace > 0n ? format.token({ token: TADA, quantity: lovelace }) : "",
  ].filter(Boolean);
  const running = tx.activity?.key === "deposit";
  const reason = record === null ? t.merchant.reasons.sample : tx.gate({ owner: account.owner });

  const close = () => {
    setFailure(null);
    onClose();
  };
  const submit = async () => {
    if (record === null) return;
    setFailure(null);
    const token = tusdmToken(record.tusdm ?? undefined);
    const quantity = tusdm ?? 0n;
    const what =
      quantity > 0n
        ? format.token({ token, quantity })
        : format.token({ token: TADA, quantity: lovelace ?? 0n });
    const result = await tx.run(
      { key: "deposit", title: t.deposit.running(what), success: t.deposit.done, record },
      (session) => deposit(session, record, { tusdm: quantity, lovelace }),
    );
    if (result.ok) {
      setAmount("");
      setAda("");
      onClose();
    } else if (!result.error.quiet) setFailure(result.error.message);
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={t.deposit.title}
      footer={
        <>
          {reason !== null && !running && <Reason>{reason}</Reason>}
          <Button variant="secondary" onClick={close}>
            {t.common.cancel}
          </Button>
          <Button
            icon={<ArrowDownToLine />}
            loading={running}
            disabled={reason !== null || !something || amountProblem !== null || adaProblem !== null}
            onClick={submit}
          >
            {t.deposit.submit}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className={PROSE}>{t.deposit.help}</p>
        <Field
          first
          label={t.deposit.amount}
          value={amount}
          onChange={setAmount}
          inputMode="decimal"
          placeholder="100"
          error={amountProblem}
          hint={connected === null ? undefined : t.deposit.inWallet(format.amount(connected.tusdm, 6))}
        />
        <Field
          label={t.deposit.ada}
          value={ada}
          onChange={setAda}
          inputMode="decimal"
          placeholder="3"
          error={adaProblem}
          hint={t.deposit.adaHint}
        />
        {previewParts.length > 0 && amountProblem === null && adaProblem === null && (
          <p className="text-small text-ink-2">{t.deposit.preview(previewParts.join(" + "))}</p>
        )}
        {running && tx.activity !== null && <TxProgress activity={tx.activity} />}
        {failure !== null && <Notice kind="error">{failure}</Notice>}
      </div>
    </Modal>
  );
}

/** Whether an address pays to a script; one that cannot be read is left to the other checks. */
function isScriptAddress(address: string): boolean {
  try {
    return paysToScript(address);
  } catch {
    return false;
  }
}

/** Pay tUSDM and/or ADA from the account to someone: `buildOwnerPay`, signed by the owner. */
export function PayDialog({ open, onClose, account, record }: DialogProps) {
  const t = useT();
  const format = useFormat();
  const tx = useTx();
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [ada, setAda] = useState("");
  const [failure, setFailure] = useState<string | null>(null);

  const parsed = amount.trim() === "" ? 0n : parseAmount(amount, 6, t.locale);
  const lovelace = ada.trim() === "" ? 0n : parseAmount(ada, 6, t.locale);
  const amountProblem =
    amountError(amount, 6, t.pay.notAnAmount, t.locale) ??
    (parsed !== null && parsed > account.tusdm ? t.pay.tooMuch : null);
  const adaProblem =
    amountError(ada, 6, t.pay.notAnAmount, t.locale) ??
    (lovelace !== null && lovelace > account.lovelace ? t.pay.tooMuch : null);
  const to = recipient.trim();
  const recipientProblem =
    to === ""
      ? null
      : !looksLikeAddress(to)
        ? t.pay.notAnAddress
        : !to.startsWith("addr_test1")
          ? t.pay.notTestnet
          : isScriptAddress(to)
            ? t.pay.scriptAddress
            : null;
  const something = (parsed ?? 0n) > 0n || (lovelace ?? 0n) > 0n;
  const complete = to !== "" && parsed !== null && lovelace !== null && something;
  const payToken = tusdmToken(record?.tusdm ?? undefined);
  const previewParts = [
    parsed !== null && parsed > 0n ? format.token({ token: payToken, quantity: parsed }) : "",
    lovelace !== null && lovelace > 0n ? format.token({ token: TADA, quantity: lovelace }) : "",
  ].filter(Boolean);
  const running = tx.activity?.key === "pay";
  const reason = record === null ? t.merchant.reasons.sample : tx.gate({ owner: account.owner });

  const close = () => {
    setFailure(null);
    onClose();
  };
  const submit = async () => {
    if (record === null || parsed === null || lovelace === null || !something) return;
    setFailure(null);
    const what = previewParts.join(" + ");
    const result = await tx.run(
      { key: "pay", title: t.pay.running(what), success: t.pay.done, record },
      (session) => pay(session, record, to, { tusdm: parsed, lovelace }),
    );
    if (result.ok) {
      setRecipient("");
      setAmount("");
      setAda("");
      onClose();
    } else if (!result.error.quiet) setFailure(result.error.message);
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={t.pay.title}
      footer={
        <>
          {reason !== null && !running && <Reason>{reason}</Reason>}
          <Button variant="secondary" onClick={close}>
            {t.common.cancel}
          </Button>
          <Button
            icon={<Send />}
            loading={running}
            disabled={
              reason !== null ||
              !complete ||
              amountProblem !== null ||
              adaProblem !== null ||
              recipientProblem !== null
            }
            onClick={submit}
          >
            {t.pay.submit}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className={PROSE}>{t.pay.help}</p>
        <Field
          first
          label={t.pay.recipient}
          value={recipient}
          onChange={setRecipient}
          placeholder="addr_test1…"
          error={recipientProblem}
        />
        <Field
          label={t.pay.amount}
          value={amount}
          onChange={setAmount}
          inputMode="decimal"
          placeholder="10"
          error={amountProblem}
          hint={t.pay.available(format.amount(account.tusdm, 6))}
        />
        <Field
          label={t.pay.ada}
          value={ada}
          onChange={setAda}
          inputMode="decimal"
          placeholder="2"
          error={adaProblem}
          hint={t.pay.adaAvailable(format.ada(account.lovelace))}
        />
        {previewParts.length > 0 && amountProblem === null && adaProblem === null && (
          <p className="text-small text-ink-2">{t.pay.preview(previewParts.join(" + "))}</p>
        )}
        {running && tx.activity !== null && <TxProgress activity={tx.activity} />}
        {failure !== null && <Notice kind="error">{failure}</Notice>}
      </div>
    </Modal>
  );
}
