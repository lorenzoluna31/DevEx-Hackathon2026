import { ArrowDownToLine, Download, ExternalLink, RefreshCw, Send, Trash2 } from "lucide-react";
import { useState } from "react";

import { explorerAddressUrl } from "@/config/network";
import { useFormat } from "@/hooks/useFormat";
import { useTick } from "@/hooks/useNow";
import { useTx } from "@/hooks/useTx";
import { useT } from "@/i18n";
import { accountsStore, downloadAccount } from "@/lib/accounts";
import { closeAccount } from "@/lib/actions";
import { shorten } from "@/lib/format";
import type { AccountRecord, AccountView } from "@/types";
import { Button, IconButton } from "@/ui/Button";
import { CopyButton } from "@/ui/CopyButton";
import { Notice, Reason } from "@/ui/Notice";
import { Status } from "@/ui/Status";
import { ACCOUNT_PANEL, BTN_ICON_ON_DARK, DISPLAY, FOCUS_ON_DARK, MONO, PROSE } from "@/ui/tokens";

import { Modal } from "./Modal";
import { DepositDialog, PayDialog } from "./TransferDialogs";
import { TxProgress } from "./TxProgress";

type AccountPanelProps = {
  account: AccountView;
  /** The account's parameters. Without them the panel only shows: sample data. */
  record: AccountRecord | null;
  /** When the account was read, on the local clock (POSIX ms). */
  fetchedAt: number;
  refreshing: boolean;
  onRefresh(): void;
  /** Asked for by "Use another account". Without it the panel has no such button. */
  onForget?(): void;
};

/**
 * The account, said once: what the Smart Wallet holds, the two ways to move
 * money, and under them what else it has and where it is. It is the one
 * surface of the app with a colour of its own.
 *
 * It is not a payment card: it has no chip, no brand and no number to keep
 * secret. The address on it is public.
 */
export function AccountPanel({
  account,
  record,
  fetchedAt,
  refreshing,
  onRefresh,
  onForget,
}: AccountPanelProps) {
  const t = useT();
  const format = useFormat();
  const tick = useTick();
  const tx = useTx();
  const [dialog, setDialog] = useState<"deposit" | "pay" | "close" | null>(null);
  const [closeFailure, setCloseFailure] = useState<string | null>(null);
  const canClose =
    account.members.length === 1 &&
    account.members[0] === account.owner &&
    account.pendingMembers === null;
  const closeReason =
    record === null
      ? t.merchant.reasons.sample
      : tx.gate({ owner: account.owner }) ?? (!canClose ? t.account.close.needSoleMember : null);
  const closing = tx.activity?.key === "close-account";

  const submitClose = async () => {
    if (record === null) return;
    setCloseFailure(null);
    const result = await tx.run(
      { key: "close-account", title: t.account.close.running, success: t.account.close.done, record },
      (session) => closeAccount(session, record),
    );
    if (result.ok) {
      setDialog(null);
      // The account is gone from the chain: nothing is left to open.
      accountsStore.remove(record.address);
    } else if (!result.error.quiet) {
      setCloseFailure(result.error.message);
    }
  };

  return (
    <article className={`px-5 py-5 sm:px-7 sm:py-6 lg:px-8 lg:py-7 ${ACCOUNT_PANEL}`}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <h2 className="text-body font-medium text-white/85">{t.account.label}</h2>
        <Status onDark>{t.account.active}</Status>
        <p className="ml-auto flex items-center gap-1 text-small tabular-nums text-white/80">
          {t.balance.updated(format.ago(Math.max(0, tick - fetchedAt)))}
          <IconButton label={t.common.refresh} onDark onClick={onRefresh} disabled={refreshing}>
            <RefreshCw className={refreshing ? "animate-spin motion-reduce:animate-none" : ""} />
          </IconButton>
        </p>
      </header>

      <div className="mt-3 flex flex-wrap items-end gap-x-10 gap-y-5">
        {/* The balance: the one figure the view is about. */}
        <p className="mr-auto flex flex-wrap items-baseline gap-x-2.5">
          <span className={`${DISPLAY} max-sm:text-[2.5rem]`}>{format.balance(account.tusdm, 6)}</span>
          <span className="text-[1.25rem] font-medium text-white/85">tUSDM</span>
        </p>
        <div className="flex w-full flex-wrap gap-2.5 sm:w-auto">
          <Button
            variant="inverse"
            size="lg"
            icon={<ArrowDownToLine />}
            className="flex-1 sm:flex-none"
            onClick={() => setDialog("deposit")}
          >
            {t.balance.deposit}
          </Button>
          <Button
            variant="inverseQuiet"
            size="lg"
            icon={<Send />}
            className="flex-1 sm:flex-none"
            onClick={() => setDialog("pay")}
          >
            {t.balance.pay}
          </Button>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-end justify-between gap-x-10 gap-y-2 border-t border-white/16 pt-4">
        <dl className="flex min-w-0 flex-wrap items-end gap-x-10 gap-y-4">
          <div>
            <dt className="text-small text-white/80">{t.balance.ada}</dt>
            <dd className="mt-0.5 text-heading tabular-nums">{format.ada(account.lovelace)}</dd>
          </div>
          <div>
            <dt className="text-small text-white/80">{t.balance.permissions}</dt>
            <dd className="mt-0.5 text-heading tabular-nums">
              {t.balance.permissionsOf(account.permissions.length, account.maxPermissions)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-small text-white/80">{t.account.address}</dt>
            <dd className="-my-1.5 flex items-center gap-0.5">
              <span className={`truncate text-white ${MONO}`} title={account.address}>
                {shorten(account.address, 14, 8)}
              </span>
              <CopyButton text={account.address} label={t.account.copyAddress} onDark />
              <a
                href={explorerAddressUrl(account.address)}
                target="_blank"
                rel="noreferrer"
                aria-label={t.account.openAddress}
                title={t.account.openAddress}
                className={`${BTN_ICON_ON_DARK} cursor-pointer hover:bg-white/14 hover:text-white`}
              >
                <ExternalLink aria-hidden className="size-[1.125rem]" />
              </a>
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-center gap-2">
          {record !== null && (
            <button
              type="button"
              onClick={() => downloadAccount(record)}
              title={t.account.downloadHint}
              className={`-mx-1 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-control px-3 text-small font-semibold text-white/90 transition-colors duration-[120ms] hover:bg-white/14 hover:text-white pointer-coarse:h-11 ${FOCUS_ON_DARK}`}
            >
              <Download aria-hidden className="size-4" />
              {t.account.download}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setCloseFailure(null);
              setDialog("close");
            }}
            className={`-mx-1 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-control px-3 text-small font-semibold text-white/90 transition-colors duration-[120ms] hover:bg-white/14 hover:text-white pointer-coarse:h-11 ${FOCUS_ON_DARK}`}
          >
            <Trash2 aria-hidden className="size-4" />
            {t.account.close.button}
          </button>
          {onForget !== undefined && (
            <button
              type="button"
              onClick={onForget}
              className={`-mx-1 inline-flex h-9 cursor-pointer items-center rounded-control px-3 text-small font-semibold text-white/90 transition-colors duration-[120ms] hover:bg-white/14 hover:text-white pointer-coarse:h-11 ${FOCUS_ON_DARK}`}
            >
              {t.account.forget}
            </button>
          )}
        </div>
      </div>

      <DepositDialog
        open={dialog === "deposit"}
        onClose={() => setDialog(null)}
        account={account}
        record={record}
      />
      <PayDialog
        open={dialog === "pay"}
        onClose={() => setDialog(null)}
        account={account}
        record={record}
      />
      <Modal
        open={dialog === "close"}
        onClose={() => {
          setCloseFailure(null);
          setDialog(null);
        }}
        title={t.account.close.title}
        footer={
          <>
            {closeReason !== null && !closing && <Reason>{closeReason}</Reason>}
            <Button
              variant="secondary"
              onClick={() => {
                setCloseFailure(null);
                setDialog(null);
              }}
            >
              {t.common.cancel}
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 />}
              loading={closing}
              disabled={closeReason !== null}
              onClick={submitClose}
            >
              {t.account.close.submit}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className={PROSE}>{t.account.close.body}</p>
          {!canClose && <Notice kind="warning">{t.account.close.needSoleMember}</Notice>}
          {closing && tx.activity !== null && <TxProgress activity={tx.activity} />}
          {closeFailure !== null && <Notice kind="error">{closeFailure}</Notice>}
        </div>
      </Modal>
    </article>
  );
}
