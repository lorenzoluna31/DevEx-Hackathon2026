import { ArrowDownToLine, RefreshCw, Send } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { useFormat } from "@/hooks/useFormat";
import { useTick } from "@/hooks/useNow";
import { useT } from "@/i18n";
import { parseAmount } from "@/lib/format";
import { looksLikeAddress } from "@/lib/onesign";
import type { AccountView } from "@/types";
import { Button, IconButton } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { Notice, Soon } from "@/ui/Notice";
import { GLASS_INSET, INPUT, LABEL, META } from "@/ui/tokens";

import { Modal } from "./Modal";

type BalanceCardProps = {
  account: AccountView;
  /** When the account was read, on the local clock (POSIX ms). */
  fetchedAt: number;
  refreshing: boolean;
  /** Whether the latest refresh failed: what is shown is then older. */
  stale: boolean;
  onRefresh(): void;
  order?: number;
  className?: string;
};

/** What the account holds, how fresh that reading is, and the two ways to move money. */
export function BalanceCard({
  account,
  fetchedAt,
  refreshing,
  stale,
  onRefresh,
  order,
  className,
}: BalanceCardProps) {
  const t = useT();
  const format = useFormat();
  const tick = useTick();
  const [dialog, setDialog] = useState<"deposit" | "pay" | null>(null);

  return (
    <Card
      title={t.balance.title}
      order={order}
      className={className}
      aside={
        <span className="flex items-center gap-1">
          <span className={`${META} tabular-nums`}>
            {t.balance.updated(format.ago(Math.max(0, tick - fetchedAt)))}
          </span>
          <IconButton label={t.common.refresh} onClick={onRefresh} disabled={refreshing}>
            <RefreshCw className={refreshing ? "animate-spin" : ""} />
          </IconButton>
        </span>
      }
    >
      <p className="flex flex-wrap items-baseline gap-x-2.5 text-[2.5rem] font-extrabold leading-none tracking-[-0.03em] tabular-nums text-[#0F172A] sm:text-[3rem]">
        {format.balance(account.tusdm, 6)}
        <span className="text-xl font-semibold tracking-normal text-slate-500">tUSDM</span>
      </p>

      <dl className="mt-5 grid grid-cols-2 gap-3">
        <Figure label={t.balance.ada}>{format.ada(account.lovelace)}</Figure>
        <Figure label={t.balance.permissions}>
          {t.balance.permissionsOf(account.permissions.length, account.maxPermissions)}
        </Figure>
      </dl>

      {stale && (
        <div className="mt-4">
          <Notice kind="error">{t.account.stale}</Notice>
        </div>
      )}

      <div className="mt-5 grid gap-3 @md:grid-cols-2">
        <Button variant="pink" icon={<ArrowDownToLine />} onClick={() => setDialog("deposit")}>
          {t.balance.deposit}
        </Button>
        <Button variant="dark" size="lg" icon={<Send />} onClick={() => setDialog("pay")}>
          {t.balance.pay}
        </Button>
      </div>

      <DepositDialog open={dialog === "deposit"} onClose={() => setDialog(null)} />
      <PayDialog open={dialog === "pay"} onClose={() => setDialog(null)} account={account} />
    </Card>
  );
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={`px-4 py-3 ${GLASS_INSET}`}>
      <dt className={META}>{label}</dt>
      <dd className="mt-0.5 text-lg font-bold tabular-nums text-[#0F172A]">{children}</dd>
    </div>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChange(value: string): void;
  /** What is wrong with the value, when something is. */
  error?: string | null;
  hint?: string;
  placeholder?: string;
  inputMode?: "decimal" | "text";
  /** Take the focus when the dialog opens. */
  first?: boolean;
};

function Field({
  label,
  value,
  onChange,
  error = null,
  hint,
  placeholder,
  inputMode = "text",
  first = false,
}: FieldProps) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        inputMode={inputMode}
        autoFocus={first}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        aria-invalid={error !== null || undefined}
        aria-describedby={note === undefined ? undefined : `${id}-note`}
        className={`h-12 ${INPUT}`}
      />
      {note !== undefined && (
        <p
          id={`${id}-note`}
          className={`text-[0.8125rem] ${error !== null ? "font-semibold text-[#B91C1C]" : "text-slate-500"}`}
        >
          {note}
        </p>
      )}
    </div>
  );
}

/** What an amount field says about what was typed in it. */
function amountError(text: string, decimals: number, notAnAmount: string): string | null {
  return text.trim() === "" || parseAmount(text, decimals) !== null ? null : notAnAmount;
}

function DepositDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useT();
  const [amount, setAmount] = useState("");
  const [ada, setAda] = useState("");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.deposit.title}
      footer={
        <>
          <Soon>{t.common.availableIn6b}</Soon>
          <Button variant="glass" onClick={onClose}>
            {t.common.cancel}
          </Button>
          {/* Signing arrives with the transactions: this phase only reads. */}
          <Button disabled icon={<ArrowDownToLine />}>
            {t.deposit.submit}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm leading-6 text-slate-600">{t.deposit.help}</p>
        <Field
          first
          label={t.deposit.amount}
          value={amount}
          onChange={setAmount}
          inputMode="decimal"
          placeholder="100"
          error={amountError(amount, 6, t.pay.notAnAmount)}
        />
        <Field
          label={t.deposit.ada}
          value={ada}
          onChange={setAda}
          inputMode="decimal"
          placeholder="3"
          error={amountError(ada, 6, t.pay.notAnAmount)}
        />
      </div>
    </Modal>
  );
}

function PayDialog({ open, onClose, account }: { open: boolean; onClose(): void; account: AccountView }) {
  const t = useT();
  const format = useFormat();
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");

  const parsed = parseAmount(amount, 6);
  const amountProblem =
    amountError(amount, 6, t.pay.notAnAmount) ??
    (parsed !== null && parsed > account.tusdm ? t.pay.tooMuch : null);
  const recipientProblem =
    recipient.trim() === "" || looksLikeAddress(recipient) ? null : t.pay.notAnAddress;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.pay.title}
      footer={
        <>
          <Soon>{t.common.availableIn6b}</Soon>
          <Button variant="glass" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button disabled icon={<Send />}>
            {t.pay.submit}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm leading-6 text-slate-600">{t.pay.help}</p>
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
      </div>
    </Modal>
  );
}
