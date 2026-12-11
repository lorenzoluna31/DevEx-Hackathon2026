import { Ban, Check, Hourglass, UserMinus } from "lucide-react";
import { useState } from "react";

import { useFormat } from "@/hooks/useFormat";
import { useNow } from "@/hooks/useNow";
import { useTx } from "@/hooks/useTx";
import { useT } from "@/i18n";
import { applyPending, revoke } from "@/lib/actions";
import { leftoverMembers, REVOKE_STEPS, revokeStage, stepState } from "@/lib/flows";
import { formatCountdown } from "@/lib/format";
import type { AccountRecord, AccountView, PendingMembersView, PermissionView } from "@/types";
import { Badge } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { Card, Empty } from "@/ui/Card";
import { Notice, Soon } from "@/ui/Notice";
import { GLASS_INSET } from "@/ui/tokens";

import { Modal } from "./Modal";
import { PermissionRow } from "./PermissionRow";
import { SubscribeDialog, type SubscribeTerms } from "./PlanCard";
import { type Step, Stepper } from "./Stepper";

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
    <div className={`mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 p-4 ${GLASS_INSET}`}>
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#0033AD]/10 text-[#0033AD]"
      >
        {ready ? <Check className="size-5" /> : <Hourglass className="size-5" />}
      </span>
      <div className="min-w-0 flex-1 basis-52 text-sm leading-6 text-slate-600">
        <p className="font-semibold text-[#0F172A]">{words.title}</p>
        {pending.adds.map((member) => (
          <p key={member}>{words.adds(format.merchant(member))}</p>
        ))}
        {pending.removes.map((member) => (
          <p key={member}>{words.removes(format.merchant(member))}</p>
        ))}
      </div>
      <div className="flex max-w-56 flex-col items-end gap-1.5 text-right">
        <p className="text-sm font-bold tabular-nums text-[#0F172A]" role="timer">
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
        {reason !== null && !applying && <Soon>{reason}</Soon>}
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
  const steps: Step[] = REVOKE_STEPS.map((step) => ({
    ...text[step],
    state: stepState(REVOKE_STEPS, step, stage),
    aside:
      step === "wait" && stage === "wait" && pending !== null ? (
        <p className="text-sm font-bold tabular-nums text-[#0F172A]" role="timer">
          {t.permissions.pending.appliesIn(formatCountdown(pending.applyAfter - now))}
        </p>
      ) : undefined,
  }));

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
          {reason !== null && !running && stage !== "done" && <Soon>{reason}</Soon>}
          <Button variant="glass" onClick={close}>
            {stage === "done" ? t.common.close : t.common.cancel}
          </Button>
          {stage === "revoke" ? (
            <Button
              variant="revoke"
              disabled={reason !== null}
              loading={running}
              icon={<Ban className="text-[#DC2626]" strokeWidth={2.5} />}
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
          <p className="text-sm leading-6 text-slate-600">{t.revoke.body(name)}</p>
        ) : (
          // The permission is gone: whatever is left, the merchant cannot charge.
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="alert">{t.permissions.badges.revoked}</Badge>
            <p className="font-semibold text-[#0F172A]">{t.revoke.revoked}</p>
          </div>
        )}
        <Stepper steps={steps} />
        {failure !== null && <Notice kind="error">{failure}</Notice>}
      </div>
    </Modal>
  );
}

/** Who can charge the account: one row per merchant, and what is pending. */
export function PermissionsCard({
  account,
  record,
  order,
  className,
}: OwnerProps & {
  order?: number;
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
      order={order}
      className={className}
      aside={<Badge>{t.balance.permissionsOf(permissions.length, maxPermissions)}</Badge>}
    >
      {pendingMembers !== null && (
        <PendingMembers pending={pendingMembers} account={account} record={record} />
      )}
      {leftover.map((member) => (
        <div key={member} className="mb-4">
          <Notice
            title={t.permissions.leftover.title(format.merchant(member))}
            action={
              <Button
                variant="glass"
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
        <Empty>{t.permissions.empty}</Empty>
      ) : (
        <ul className="flex flex-col gap-3">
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
