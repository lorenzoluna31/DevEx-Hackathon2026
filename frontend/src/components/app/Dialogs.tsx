import { Download, FileUp, Trash2, TriangleAlert } from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { Modal } from "@/components/Modal";
import { useToasts } from "@/components/Toasts";
import { WalletDialog } from "@/components/WalletDialog";
import { explorerAddressUrl } from "@/config/network";
import { useChain } from "@/hooks/useChain";
import { backToMine, seeDemo, showAsMine, useMyAccount } from "@/hooks/useMyAccount";
import { useSavedAccounts } from "@/hooks/useSavedAccounts";
import { useTx } from "@/hooks/useTx";
import { useT } from "@/i18n";
import { accountsStore } from "@/lib/accounts";
import { closeAccount } from "@/lib/actions";
import { downloadBackup, readBackup } from "@/lib/backup";
import { demoAccount } from "@/lib/demo";
import { humanizeError } from "@/lib/errors";
import { codeFrom, decodePlan } from "@/lib/planLink";
import { navigate } from "@/lib/router";
import type { AccountRecord } from "@/types";
import { Button } from "@/ui/Button";
import { Detail } from "@/ui/Detail";
import { Disclosure } from "@/ui/Disclosure";
import { Field } from "@/ui/Field";
import { Notice, Reason } from "@/ui/Notice";
import { CAPTION, INPUT, LABEL, PROSE } from "@/ui/tokens";

import { SendDialog, TopUpDialog } from "./MoneyDialogs";

// The dialogs any page can open: one of each, rendered once by the shell.

type DialogName = "wallet" | "topUp" | "send" | "paste" | "account" | "import";

type DialogsApi = {
  open(name: DialogName, options?: { suggested?: string; onDone?(): void }): void;
  close(): void;
};

const Context = createContext<DialogsApi>({ open: () => {}, close: () => {} });

export function useDialogs(): DialogsApi {
  return useContext(Context);
}

export function DialogsProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<DialogName | null>(null);
  const [options, setOptions] = useState<{ suggested?: string; onDone?(): void }>({});
  const open = useCallback((name: DialogName, next: { suggested?: string; onDone?(): void } = {}) => {
    setOptions(next);
    setCurrent(name);
  }, []);
  const close = useCallback(() => setCurrent(null), []);
  const api = useMemo(() => ({ open, close }), [open, close]);
  // The buttons of an error ("Cargar saldo", "Conectar wallet") open their dialog.
  const { setActionHandler } = useTx();
  useEffect(() => {
    setActionHandler((action) => open(action === "topUp" ? "topUp" : "wallet"));
    return () => setActionHandler(null);
  }, [setActionHandler, open]);
  return (
    <Context.Provider value={api}>
      {children}
      <WalletDialog open={current === "wallet"} onClose={close} />
      <TopUpDialog
        open={current === "topUp"}
        onClose={close}
        suggested={options.suggested}
        onDone={options.onDone}
      />
      <SendDialog open={current === "send"} onClose={close} />
      <PasteLinkDialog open={current === "paste"} onClose={close} />
      <AccountDialog open={current === "account"} onClose={close} onImport={() => open("import")} />
      <ImportDialog open={current === "import"} onClose={close} />
    </Context.Provider>
  );
}

/** "Pegá el link de un comercio": a plan's link, opened as its page. */
function PasteLinkDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useT();
  const [text, setText] = useState("");
  const code = codeFrom(text, "plan");
  const plan = code === null ? null : decodePlan(code);
  const problem = text.trim() !== "" && plan === null ? t.paste.invalid : null;
  const submit = () => {
    if (code === null || plan === null) return;
    setText("");
    onClose();
    navigate("subscribe", { plan: code });
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.paste.title}
      footer={
        <Button variant="primary" size="lg" block disabled={plan === null} onClick={submit}>
          {t.paste.open}
        </Button>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field label={t.paste.label} value={text} onChange={setText} placeholder={t.paste.placeholder} first error={problem} />
      </form>
    </Modal>
  );
}

/** Ask before something that cannot be taken back. */
function Confirm({
  open,
  onClose,
  title,
  body,
  confirm,
  onConfirm,
  danger = false,
}: {
  open: boolean;
  onClose(): void;
  title: string;
  body: string;
  confirm: string;
  onConfirm(): void;
  danger?: boolean;
}) {
  const t = useT();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm}>
            {confirm}
          </Button>
        </div>
      }
    >
      <p className={PROSE}>{body}</p>
    </Modal>
  );
}

/** "Tu cuenta": the copy, the address and its warning, and the way out. */
function AccountDialog({ open, onClose, onImport }: { open: boolean; onClose(): void; onImport(): void }) {
  const t = useT();
  const tx = useTx();
  const toasts = useToasts();
  const { record, account, owned, isDemo, wallet, peekingDemo, query } = useMyAccount();
  const [confirm, setConfirm] = useState<"remove" | "close" | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  // An account the chain no longer has may have been closed halfway: its
  // Settings, and the ADA it holds, can still be closed.
  const canClose =
    query.status === "missing" ||
    (account !== null &&
      account.permissions.length === 0 &&
      account.members.length === 1 &&
      account.members[0] === account.owner &&
      account.pendingMembers === null);
  const closeReason =
    record === null || !owned
      ? t.tx.gate.notOwner
      : (tx.gate({ owner: record.params.owner }) ?? (canClose ? null : t.account.close.blocked));

  const remove = () => {
    if (record === null) return;
    accountsStore.remove(record.address);
    setConfirm(null);
    onClose();
  };

  const close = async () => {
    if (record === null) return;
    setConfirm(null);
    setFailure(null);
    const result = await tx.run(
      { key: "close-account", title: t.account.close.running, success: t.account.close.done, record },
      (session) => closeAccount(session, record),
    );
    if (result.ok) {
      accountsStore.remove(record.address);
      onClose();
    } else if (!result.error.quiet) {
      setFailure(result.error.message);
    }
  };

  return (
    <>
      <Modal open={open && confirm === null} onClose={onClose} title={t.account.title}>
        <div className="flex flex-col gap-5">
          {record !== null && (
            <section className="flex flex-col gap-2">
              <Button
                variant="primary"
                block
                icon={<Download />}
                onClick={() => {
                  downloadBackup(record);
                  toasts.push({ kind: "success", title: t.account.backupDone });
                }}
              >
                {t.account.backup}
              </Button>
              <p className={CAPTION}>{t.account.backupHint}</p>
            </section>
          )}
          <section className="flex flex-col gap-2">
            <Button variant="secondary" block icon={<FileUp />} onClick={onImport}>
              {t.account.import}
            </Button>
            {!isDemo && demoAccount() !== null && (
              <Button
                variant="ghost"
                block
                onClick={() => {
                  seeDemo(wallet?.address ?? null);
                  onClose();
                }}
              >
                {t.account.useDemo}
              </Button>
            )}
            {peekingDemo && (
              <Button
                variant="ghost"
                block
                onClick={() => {
                  backToMine();
                  onClose();
                }}
              >
                {t.home.backToMine}
              </Button>
            )}
          </section>
          {record !== null && (
            <Notice kind="warning">
              <span className="flex items-start gap-2">
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                {t.account.addressWarning}
              </span>
            </Notice>
          )}
          {record !== null && (
            <Disclosure summary={t.technical.summary}>
              <div className="flex flex-col gap-3 pt-2">
                <Detail
                  label={t.technical.account}
                  value={record.address}
                  copyLabel={t.technical.copy(t.technical.account)}
                  href={explorerAddressUrl(record.address)}
                  linkLabel={t.technical.open(t.technical.account)}
                />
                <Detail
                  label={t.technical.owner}
                  value={record.params.owner}
                  copyLabel={t.technical.copy(t.technical.owner)}
                />
                {account !== null && (
                  <Detail
                    label={t.technical.settings}
                    value={account.settingsAddress}
                    copyLabel={t.technical.copy(t.technical.settings)}
                  />
                )}
              </div>
            </Disclosure>
          )}
          {record !== null && (
            <section className="flex flex-col gap-2 border-t border-line pt-4">
              <Button variant="dangerQuiet" block icon={<Trash2 />} onClick={() => setConfirm("remove")}>
                {t.account.remove}
              </Button>
              {owned && (
                <>
                  <Button
                    variant="dangerQuiet"
                    block
                    disabled={closeReason !== null}
                    loading={tx.activity?.key === "close-account"}
                    onClick={() => setConfirm("close")}
                  >
                    {t.account.close.button}
                  </Button>
                  {closeReason !== null && <Reason>{closeReason}</Reason>}
                </>
              )}
              {failure !== null && <Notice kind="error">{failure}</Notice>}
            </section>
          )}
        </div>
      </Modal>
      <Confirm
        open={open && confirm === "remove"}
        onClose={() => setConfirm(null)}
        title={t.account.remove}
        body={t.account.removeConfirm}
        confirm={t.account.remove}
        onConfirm={remove}
        danger
      />
      <Confirm
        open={open && confirm === "close"}
        onClose={() => setConfirm(null)}
        title={t.account.close.title}
        body={t.account.close.body}
        confirm={t.account.close.submit}
        onConfirm={close}
        danger
      />
    </>
  );
}

/** "Importar tu cuenta": a copy, from a file or pasted. */
function ImportDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  const t = useT();
  const toasts = useToasts();
  const saved = useSavedAccounts();
  const { skew } = useChain();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<AccountRecord | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const finish = (record: AccountRecord) => {
    showAsMine(record);
    toasts.push({ kind: "success", title: t.account.importDone });
    setText("");
    setReplacing(null);
    onClose();
  };

  const submit = () => {
    setProblem(null);
    try {
      const record = readBackup(text);
      // OS-04: an account this browser knows is not overwritten unasked.
      if (saved.accounts.some((known) => known.address === record.address)) {
        setReplacing(record);
        return;
      }
      finish(record);
    } catch (error) {
      setProblem(humanizeError(error, t, Date.now() + skew).message);
    }
  };

  return (
    <>
      <Modal
        open={open && replacing === null}
        onClose={onClose}
        title={t.account.importTitle}
        footer={
          <Button variant="primary" size="lg" block disabled={text.trim() === ""} onClick={submit}>
            {t.account.importSubmit}
          </Button>
        }
      >
        <div className="flex flex-col gap-3">
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={async (event) => {
              const chosen = event.target.files?.[0];
              if (chosen !== undefined && chosen.size < 64_000) setText(await chosen.text());
              event.target.value = "";
            }}
          />
          <Button variant="secondary" icon={<FileUp />} onClick={() => file.current?.click()}>
            {t.account.importFile}
          </Button>
          <label className={LABEL} htmlFor="import-text">
            {t.account.importLabel}
          </label>
          <textarea
            id="import-text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={6}
            spellCheck={false}
            placeholder={t.account.importPlaceholder}
            className={`py-2.5 font-mono text-small ${INPUT}`}
          />
          {problem !== null && <Notice kind="error">{problem}</Notice>}
        </div>
      </Modal>
      <Confirm
        open={open && replacing !== null}
        onClose={() => setReplacing(null)}
        title={t.account.importTitle}
        body={t.account.replaceConfirm}
        confirm={t.account.importSubmit}
        onConfirm={() => replacing !== null && finish(replacing)}
      />
    </>
  );
}
