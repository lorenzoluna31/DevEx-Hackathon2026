import { Ban, Check, Hourglass } from "lucide-react";
import { useState } from "react";

import { useFormat } from "@/hooks/useFormat";
import { useNow } from "@/hooks/useNow";
import { useT } from "@/i18n";
import { formatCountdown } from "@/lib/format";
import type { AccountView, PendingMembersView, PermissionView } from "@/types";
import { Badge } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { Card, Empty } from "@/ui/Card";
import { Soon } from "@/ui/Notice";
import { GLASS_INSET } from "@/ui/tokens";

import { Modal } from "./Modal";
import { PermissionRow } from "./PermissionRow";
import { type Step, Stepper } from "./Stepper";

/**
 * A change of the wallet's members that waits for its delay: whom it adds or
 * removes, how long until it can be applied, and the button that applies it.
 */
export function PendingMembers({ pending }: { pending: PendingMembersView }) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const ready = now >= pending.applyAfter;
  const words = t.permissions.pending;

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
      <div className="flex flex-col items-end gap-1.5">
        <p className="text-sm font-bold tabular-nums text-[#0F172A]" role="timer">
          {ready ? words.ready : words.appliesIn(formatCountdown(pending.applyAfter - now))}
        </p>
        {/* Applying is a transaction: this phase only reads. */}
        <Button size="sm" disabled>
          {words.apply}
        </Button>
        <Soon>{t.common.availableIn6b}</Soon>
      </div>
    </div>
  );
}

/** Revoking, spelled out: what happens at once and what waits for the delay. */
function RevokeDialog({
  permission,
  applyDelayMs,
  onClose,
}: {
  permission: PermissionView | null;
  applyDelayMs: number;
  onClose(): void;
}) {
  const t = useT();
  const format = useFormat();
  const name = permission === null ? "" : format.merchant(permission.puller);
  const words = t.revoke.steps;
  const steps: Step[] = [
    { ...words.revoke, state: "current" },
    { ...words.propose, state: "upcoming" },
    { ...words.wait(format.duration(applyDelayMs)), state: "upcoming" },
    { ...words.apply, state: "upcoming" },
  ];
  return (
    <Modal
      open={permission !== null}
      onClose={onClose}
      title={t.revoke.title(name)}
      size="wide"
      footer={
        <>
          <Soon>{t.common.availableIn6b}</Soon>
          <Button variant="glass" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button variant="revoke" disabled icon={<Ban className="text-[#DC2626]" strokeWidth={2.5} />}>
            {t.revoke.submit}
          </Button>
        </>
      }
    >
      <p className="mb-5 text-sm leading-6 text-slate-600">{t.revoke.body(name)}</p>
      <Stepper steps={steps} />
    </Modal>
  );
}

/** Who can charge the account: one row per merchant, and what is pending. */
export function PermissionsCard({
  account,
  order,
  className,
}: {
  account: AccountView;
  order?: number;
  className?: string;
}) {
  const t = useT();
  const [revoking, setRevoking] = useState<PermissionView | null>(null);
  const { permissions, pendingMembers, maxPermissions } = account;
  return (
    <Card
      title={t.permissions.title}
      order={order}
      className={className}
      aside={<Badge>{t.balance.permissionsOf(permissions.length, maxPermissions)}</Badge>}
    >
      {pendingMembers !== null && <PendingMembers pending={pendingMembers} />}
      {permissions.length === 0 ? (
        <Empty>{t.permissions.empty}</Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {permissions.map((permission) => (
            <PermissionRow key={permission.puller} permission={permission} onRevoke={setRevoking} />
          ))}
        </ul>
      )}
      <RevokeDialog
        permission={revoking}
        applyDelayMs={account.applyDelayMs}
        onClose={() => setRevoking(null)}
      />
    </Card>
  );
}
