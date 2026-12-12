import { FileJson } from "lucide-react";
import { type FormEvent, useId, useState } from "react";

import { useChain } from "@/hooks/useChain";
import { useT } from "@/i18n";
import { type AccountRole, accountsStore, replacesAnother } from "@/lib/accounts";
import { humanizeError } from "@/lib/errors";
import { looksLikeAddress, parseAccountRecord } from "@/lib/onesign";
import { Button } from "@/ui/Button";
import { Notice } from "@/ui/Notice";
import { INPUT, LABEL, MONO } from "@/ui/tokens";

import { useToasts } from "./Toasts";

type AccountDataFormProps = {
  /** The view the account is loaded for. */
  role: AccountRole;
  /**
   * Whether a bare address is accepted too, for an account that was loaded
   * before. An address alone does not say how to read a new account: that
   * takes its parameters.
   */
  acceptAddress?: boolean;
  label: string;
  placeholder: string;
  help: string;
  rows?: number;
};

/**
 * Where a person pastes the public data of an account: the parameters the
 * off-chain CLI keeps in `account.json`, or the whole deployment record of
 * `deployments/preprod.json`. The account is derived again from them and kept
 * in this browser.
 */
export function AccountDataForm({
  role,
  acceptAddress = false,
  label,
  placeholder,
  help,
  rows = 5,
}: AccountDataFormProps) {
  const t = useT();
  const toasts = useToasts();
  const { skew } = useChain();
  const id = useId();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const pasted = text.trim();
    if (pasted === "") return;

    if (acceptAddress && looksLikeAddress(pasted)) {
      const known = accountsStore.get().accounts.some((account) => account.address === pasted);
      if (!known) {
        setProblem(t.merchant.customer.unknownAddress);
        return;
      }
      accountsStore.select(role, pasted);
    } else {
      try {
        const record = parseAccountRecord(pasted);
        if (replacesAnother(accountsStore.get(), record) && !window.confirm(t.account.confirmReplace)) {
          return;
        }
        accountsStore.save(record, role);
      } catch (error) {
        setProblem(humanizeError(error, t, Date.now() + skew).message);
        return;
      }
    }
    setProblem(null);
    setText("");
    toasts.push({ kind: "success", title: t.accountForm.saved });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <textarea
        id={id}
        value={text}
        rows={rows}
        onChange={(event) => {
          setText(event.target.value);
          setProblem(null);
        }}
        spellCheck={false}
        autoComplete="off"
        placeholder={placeholder}
        aria-invalid={problem !== null || undefined}
        aria-describedby={`${id}-help`}
        className={`resize-y py-2.5 ${INPUT} ${MONO}`}
      />
      <p id={`${id}-help`} className="text-small text-ink-3">
        {help}
      </p>
      {problem !== null && <Notice kind="error">{problem}</Notice>}
      <div>
        <Button type="submit" variant="secondary" icon={<FileJson />} disabled={text.trim() === ""}>
          {t.accountForm.submit}
        </Button>
      </div>
    </form>
  );
}
