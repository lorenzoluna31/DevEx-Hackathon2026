import { Ban, CircleCheck, Hourglass, KeyRound, UserMinus } from "lucide-react";
import { useState } from "react";

import { useFormat } from "@/hooks/useFormat";
import { useNow } from "@/hooks/useNow";
import { useTx } from "@/hooks/useTx";
import { useT } from "@/i18n";
import { applyPending, revoke } from "@/lib/actions";
import { leftoverMembers, REVOKE_STEPS, revokeStage, stepState } from "@/lib/flows";
import { formatCountdown } from "@/lib/format";
import type { AccountRecord, AccountView, PendingMembersView, PermissionView } from "@/types";
import { Button } from "@/ui/Button";
import { Card, Empty } from "@/ui/Card";
import { Notice, Reason } from "@/ui/Notice";
import { Tag } from "@/ui/Status";
import { PROSE } from "@/ui/tokens";

import { Modal } from "./Modal";
import { PermissionRow } from "./PermissionRow";
import { MembersPreview, SubscribeDialog, type SubscribeTerms } from "./PlanCard";
import { type Step, Stepper } from "./Stepper";
import { TxProgress } from "./TxProgress";

/** What every piece of this card needs to send a transaction of the owner. */
type OwnerProps = {
  account: AccountView;
  /** The account's parameters. Without them the card only shows: sample data. */
  record: AccountRecord | null;
};

/**
 * A change of the wallet's members that waits for its delay: whom it adds or
 * removes, how long until it can be applied, and the button that applies it.
 */
export function PendingMembers({
  pending,
  account,
  record,
}: OwnerProps & { pending: PendingMembersView }) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const tx = useTx();
  const ready = now >= pending.applyAfter;
  const words = t.permissions.pending;
  const applying = tx.activity?.key === "apply";
  // Why the button cannot be pressed, when it cannot.
  const reason =
    record === null ? t.merchant.reasons.sample : ready ? tx.gate({ owner: account.owner }) : null;

  const apply = () => {
    if (record === null) return;
    void tx.run({ key: "apply", title: words.applying, success: words.applied, record }, (session) =>
      applyPending(session, record),
    );
  };

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-control border border-warn-line bg-warn-soft px-4 py-3.5">
      <Hourglass aria-hidden className="size-5 shrink-0 self-start text-warn" />
      <div className="min-w-0 flex-1 basis-52 text-small text-ink-2">
        <p className="font-semibold text-ink">{words.title}</p>
        {pending.adds.map((member) => (
          <p key={member}>{words.adds(format.merchant(member))}</p>
        ))}
        {pending.removes.map((member) => (
          <p key={member}>{words.removes(format.merchant(member))}</p>
        ))}
      </div>
      <div className="flex max-w-60 flex-col items-end gap-2 text-right">
        <p className="text-heading tabular-nums text-ink" role="timer">
          {ready ? words.ready : words.appliesIn(formatCountdown(pending.applyAfter - now))}
        </p>
        <Button
          size="sm"
          disabled={!ready || (reason !== null && !applying)}
          loading={applying}
          onClick={apply}
        >
          {words.apply}
        </Button>
        {reason !== null && !applying && <Reason>{reason}</Reason>}
      </div>
    </div>
  );
}

/**
 * Revoking, step by step: the revocation, which holds at once, then the
 * proposal that takes the merchant out of the members, the delay and the
 * apply. Where it stands is read from the account, so the dialog opens at the
 * step that is left whenever it is opened, and for a merchant whose
 * permission is already gone.
 */
function RevokeDialog({
  puller,
  account,
  record,
  onClose,
}: OwnerProps & {
  /** Whose permission: the merchant's key hash. Null closes the dialog. */
  puller: string | null;
  onClose(): void;
}) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const tx = useTx();
  const [failure, setFailure] = useState<string | null>(null);

  const name = puller === null ? "" : format.merchant(puller);
  const stage = puller === null ? "revoke" : revokeStage(account, puller, now);
  const running = puller !== null && tx.activity?.key === `revoke:${puller}`;
  const pending = account.pendingMembers;
  const words = t.revoke.steps;
  const text = {
    revoke: words.revoke,
    propose: words.propose,
    wait: words.wait(format.duration(account.applyDelayMs)),
    apply: words.apply,
  };
  const steps: Step[] = REVOKE_STEPS.map((step) => {
    return {
      ...text[step],
      state: stepState(REVOKE_STEPS, step, stage),
      aside:
        step === "wait" && stage === "wait" && pending !== null ? (
          <p className="text-heading tabular-nums text-ink" role="timer">
            {t.permissions.pending.appliesIn(formatCountdown(pending.applyAfter - now))}
          </p>
        ) : undefined,
    };
  });

  const reason = record === null ? t.merchant.reasons.sample : tx.gate({ owner: account.owner });
  const start = async () => {
    if (record === null || puller === null) return;
    setFailure(null);
    const result = await tx.run(
      { key: `revoke:${puller}`, title: t.revoke.running(name), success: t.revoke.done(name), record },
      (session) => revoke(session, record, puller),
    );
    if (!result.ok && !result.error.quiet) setFailure(result.error.message);
  };
  const close = () => {
    setFailure(null);
    onClose();
  };

  return (
    <Modal
      open={puller !== null}
      onClose={close}
      title={t.revoke.title(name)}
      size="wide"
      footer={
        <>
          {reason !== null && !running && stage !== "done" && <Reason>{reason}</Reason>}
          <Button variant="secondary" onClick={close}>
            {stage === "done" ? t.common.close : t.common.cancel}
          </Button>
          {stage === "revoke" ? (
            <Button
              variant="danger"
              disabled={reason !== null}
              loading={running}
              icon={<Ban />}
              onClick={start}
            >
              {t.revoke.submit}
            </Button>
          ) : (
            stage !== "done" && (
              <Button disabled={reason !== null} loading={running} onClick={start}>
                {t.common.continue}
              </Button>
            )
          )}
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {stage === "revoke" ? (
          <p className={PROSE}>{t.revoke.body(name)}</p>
        ) : (
          // The permission is gone: whatever is left, the merchant cannot charge.
          <div
            role="status"
            className="flex items-start gap-3 rounded-control border border-ok-line bg-ok-soft px-4 py-3.5"
          >
            <CircleCheck aria-hidden className="mt-0.5 size-6 shrink-0 text-ok" />
            <div className="min-w-0">
              <p className="text-[1.0625rem] font-semibold leading-6 text-ink">{t.revoke.revoked}</p>
              <p className="mt-0.5 text-small text-ink-2">
                {stage === "done" ? t.revoke.done(name) : t.revoke.rest}
              </p>
            </div>
          </div>
        )}
        <Stepper steps={steps} />
        {stage === "propose" && puller !== null && (
          <MembersPreview
            account={account}
            proposed={(account.pendingMembers !== null
              ? [
                  ...account.members.filter((m) => !account.pendingMembers!.removes.includes(m)),
                  ...account.pendingMembers.adds,
                ]
              : account.members
            ).filter((m) => m !== puller)}
          />
        )}
        {/* The transaction on its way, under the steps: the account is read
            again between two of them, so it belongs to the flow, not to one. */}
        {running && tx.activity !== null && <TxProgress activity={tx.activity} />}
        {failure !== null && <Notice kind="error">{failure}</Notice>}
      </div>
    </Modal>
  );
}

/** Who can charge the account: one row per merchant, and what is pending. */
export function PermissionsCard({
  account,
  record,
  className,
}: OwnerProps & {
  className?: string;
}) {
  const t = useT();
  const format = useFormat();
  const [revoking, setRevoking] = useState<string | null>(null);
  const [finishing, setFinishing] = useState<SubscribeTerms | null>(null);
  const { permissions, pendingMembers, maxPermissions } = account;
  const leftover = leftoverMembers(account);

  return (
    <Card
      title={t.permissions.title}
      className={className}
      aside={<Tag>{t.balance.permissionsOf(permissions.length, maxPermissions)}</Tag>}
    >
      {pendingMembers !== null && (
        <PendingMembers pending={pendingMembers} account={account} record={record} />
      )}
      {leftover.map((member) => (
        <div key={member} className="mb-4">
          <Notice
            kind="warning"
            title={t.permissions.leftover.title(format.merchant(member))}
            action={
              <Button
                variant="secondary"
                size="sm"
                icon={<UserMinus />}
                onClick={() => setRevoking(member)}
              >
                {t.permissions.leftover.action}
              </Button>
            }
          >
            {t.permissions.leftover.body}
          </Notice>
        </div>
      ))}
      {permissions.length === 0 ? (
        <Empty icon={<KeyRound />}>{t.permissions.empty}</Empty>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {permissions.map((permission) => (
            <PermissionRow
              key={permission.puller}
              permission={permission}
              onRevoke={(each: PermissionView) => setRevoking(each.puller)}
              onFinish={(each: PermissionView) =>
                setFinishing({
                  name: format.merchant(each.puller),
                  puller: each.puller,
                  payee: each.payee,
                  amount: each.amount,
                  periodMs: each.periodMs,
                  token: each.token,
                })
              }
            />
          ))}
        </ul>
      )}
      <RevokeDialog
        puller={revoking}
        account={account}
        record={record}
        onClose={() => setRevoking(null)}
      />
      <SubscribeDialog
        terms={finishing}
        account={account}
        record={record}
        onClose={() => setFinishing(null)}
      />
    </Card>
  );
}
