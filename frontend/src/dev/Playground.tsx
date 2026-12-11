import { Ban, FlaskConical, HandCoins, Plus } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";

import { OneSignError, type OneSignErrorCode } from "@off-chain/errors.js";

import { AccountCard } from "@/components/AccountCard";
import { BalanceCard } from "@/components/BalanceCard";
import { ChargesChart } from "@/components/ChargesChart";
import { HistoryList } from "@/components/HistoryList";
import { ChargePanel } from "@/components/MerchantView";
import { Modal } from "@/components/Modal";
import { NoAccountCard } from "@/components/NoAccountCard";
import { PermissionRow } from "@/components/PermissionRow";
import { PermissionsCard } from "@/components/PermissionsCard";
import { PlansCard } from "@/components/PlanCard";
import { type Step, Stepper } from "@/components/Stepper";
import { useToasts } from "@/components/Toasts";
import { SetupCard } from "@/components/WalletView";
import { useNow } from "@/hooks/useNow";
import { useT } from "@/i18n";
import { humanizeError } from "@/lib/errors";
import type { HistoryEntry } from "@/types";
import { Badge, LiveDot } from "@/ui/Badge";
import { Button, type ButtonVariant } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { Notice } from "@/ui/Notice";
import { CARD_TITLE, GLASS_INSET, META, MONO } from "@/ui/tokens";

import {
  emptyAccount,
  MERCHANT_B,
  MERCHANT_C,
  MERCHANT_X,
  sampleAccount,
  sampleHistory,
  sampleWallet,
} from "./fixtures";

// The playground: every component of the app, in every state, with the sample
// data of `fixtures.ts`. It exists to design and to review; it is part of the
// development build only (`App.tsx`), and nothing on it comes from the chain.

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className={`px-1 ${CARD_TITLE}`}>{title}</h2>
      {children}
    </section>
  );
}

const VARIANTS: ButtonVariant[] = ["blue", "pink", "dark", "glass", "revoke"];

const STEPS: Step[] = [
  { title: "Give the permission", body: "A step that was done.", state: "done" },
  { title: "Propose the merchant as a member", body: "The step to do now.", state: "current" },
  { title: "Wait 1 min", body: "A step whose turn has not come.", state: "upcoming" },
  { title: "Apply the change", body: "A step that was tried and refused.", state: "failed" },
];

/** The codes the off-chain library refuses with, each with what a refusal carries. */
function sampleErrors(now: number): OneSignError[] {
  const soon = { nextPeriod: 4, chargeableFrom: now + 272_000 };
  const plain: OneSignErrorCode[] = [
    "ACCOUNT_NOT_FOUND",
    "NOT_A_MEMBER",
    "NO_PERMISSION",
    "PERMISSION_ENDED",
    "INSUFFICIENT_WALLET_FUNDS",
    "UNEXPECTED_DATUM",
    "BLUEPRINT_MISSING",
  ];
  return [
    new OneSignError("PERIOD_ALREADY_CHARGED", "", soon),
    new OneSignError("PERIOD_ENDING", "", soon),
    new OneSignError("PERMISSION_NOT_STARTED", "", soon),
    new OneSignError("TOO_EARLY_TO_APPLY", "", { applyAfter: now + 45_000 }),
    new OneSignError("INSUFFICIENT_WALLET_ADA", "", { missing: 2_791_234n }),
    ...plain.map((code) => new OneSignError(code, "")),
  ];
}

export default function Playground() {
  const t = useT();
  const now = useNow();
  const toasts = useToasts();
  const [modal, setModal] = useState(false);
  const [loading, setLoading] = useState(false);

  // The sample data is made once, around the moment the page opened: from
  // there on its countdowns run against the real clock.
  const sample = useMemo(() => {
    const base = Math.floor(Date.now() / 1000) * 1000;
    const account = sampleAccount(base);
    const history = sampleHistory(base);
    const [apiPro] = account.permissions;
    const revoked: HistoryEntry = {
      txHash: "0d".repeat(32),
      time: base - 30_000,
      kind: "permissionRevoked",
      deltas: [],
      puller: MERCHANT_X,
      counterparty: null,
      period: null,
    };
    return {
      base,
      account,
      history,
      revoked,
      empty: emptyAccount(base),
      ended: apiPro === undefined ? null : { ...apiPro, end: base - 60_000 },
      errors: sampleErrors(base),
    };
  }, []);

  return (
    <div className="flex flex-col gap-10">
      <Notice title="Sample data">
        Nothing on this page is read from the chain: every amount, permission and transaction here
        comes from <code>src/dev/fixtures.ts</code>. The page exists in development builds only.
      </Notice>

      <Section title="Buttons: enabled, disabled, working">
        <Card>
          <div className="grid gap-4">
            {VARIANTS.map((variant) => (
              <div key={variant} className="flex flex-wrap items-center gap-3">
                <span className={`w-16 ${META}`}>{variant}</span>
                <Button variant={variant} size="lg" icon={<Plus />}>
                  Large
                </Button>
                {variant !== "pink" && (
                  <>
                    <Button variant={variant} icon={<HandCoins />}>
                      Regular
                    </Button>
                    <Button variant={variant} size="sm">
                      Small
                    </Button>
                  </>
                )}
                <Button variant={variant} size={variant === "pink" ? "lg" : "md"} disabled>
                  Disabled
                </Button>
                <Button variant={variant} size={variant === "pink" ? "lg" : "md"} loading>
                  Signing
                </Button>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3">
              <span className={`w-16 ${META}`}>try it</span>
              <Button
                loading={loading}
                onClick={() => {
                  setLoading(true);
                  window.setTimeout(() => setLoading(false), 2_000);
                }}
              >
                Press to sign
              </Button>
            </div>
          </div>
        </Card>
      </Section>

      <Section title="Badges: what each colour means">
        <Card>
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="pink" dot>
              {t.permissions.badges.active}
            </Badge>
            <Badge tone="pink" dot>
              {t.permissions.badges.charged}
            </Badge>
            <Badge tone="pink" dot pulse>
              {t.merchant.permission.chargeableNow}
            </Badge>
            <Badge>{t.permissions.badges.pending}</Badge>
            <Badge>{t.permissions.badges.ended}</Badge>
            <Badge tone="blue">{t.plans.merchant}</Badge>
            <Badge tone="alert">{t.permissions.badges.revoked}</Badge>
            <Badge tone="alert">{t.security.rejected}</Badge>
            <span className="inline-flex items-center gap-2 text-sm text-slate-600">
              <LiveDot pulse /> live
            </span>
          </div>
        </Card>
      </Section>

      <Section title="The account">
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <AccountCard account={sample.account} />
          </div>
          <BalanceCard
            account={sample.account}
            record={null}
            fetchedAt={sample.base}
            refreshing={false}
            stale={false}
            onRefresh={() => toasts.push({ kind: "info", title: "Refresh asked for" })}
            className="lg:col-span-7"
          />
        </div>
      </Section>

      <Section title="Permissions: open, charged, not started, ended; and a pending change of members">
        <div className="grid gap-5 lg:grid-cols-12">
          <PermissionsCard account={sample.account} record={null} className="lg:col-span-7" />
          <ChargesChart
            permissions={sample.account.permissions}
            history={sample.history}
            complete
            className="lg:col-span-5"
          />
          {sample.ended !== null && (
            <Card title="A permission that ended" className="lg:col-span-7">
              <ul>
                <PermissionRow permission={sample.ended} />
              </ul>
            </Card>
          )}
          {/* The same card, for an account that was just created. */}
          <PermissionsCard account={sample.empty} record={null} className="lg:col-span-5" />
        </div>
      </Section>

      <Section title="Plans and history">
        <div className="grid gap-5 lg:grid-cols-12">
          <PlansCard account={sample.account} record={null} className="lg:col-span-5" />
          <Card title={t.history.title} className="lg:col-span-7">
            <HistoryList entries={[sample.revoked, ...sample.history]} />
          </Card>
        </div>
      </Section>

      <Section title="The merchant's side: chargeable, waiting, not a member yet, not connected">
        <Card>
          <ul className="grid gap-3 @4xl:grid-cols-2">
            {sample.account.permissions.map((permission) => (
              <ChargePanel
                key={permission.puller}
                permission={permission}
                account={sample.account}
                wallet={sampleWallet(permission.puller)}
              />
            ))}
            {sample.account.permissions.slice(0, 1).map((permission) => (
              <ChargePanel
                key="not-connected"
                permission={permission}
                account={sample.account}
                wallet={null}
              />
            ))}
          </ul>
          <p className={`mt-3 ${META}`}>
            Wallets, in order: {[MERCHANT_B, MERCHANT_C, MERCHANT_X].map((key) => key.slice(0, 6)).join(", ")},
            none.
          </p>
        </Card>
      </Section>

      <Section title="Stepper: done, current, upcoming, failed">
        <Card>
          <div className="max-w-xl">
            <Stepper steps={STEPS} />
          </div>
        </Card>
      </Section>

      <Section title="Toasts and modal">
        <Card>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="glass"
              onClick={() => toasts.push({ kind: "success", title: t.wallet.addressCopied })}
            >
              Success toast
            </Button>
            <Button
              variant="glass"
              onClick={() =>
                toasts.push({
                  kind: "success",
                  title: t.history.kinds.charge("Demo API Pro"),
                  detail: "20 tUSDM",
                  txHash: "b4228e51cbdfd4b33ba158ee964ef5d8d4a3f6cefa59c279f1cf26096b60af3a",
                })
              }
            >
              Toast with a transaction
            </Button>
            <Button
              variant="glass"
              onClick={() =>
                toasts.push({
                  kind: "error",
                  title: t.security.rejected,
                  detail: humanizeError(sample.errors[0], t, now).message,
                })
              }
            >
              Error toast
            </Button>
            <Button variant="glass" onClick={() => toasts.push({ kind: "info", title: t.wallet.disconnected })}>
              Info toast
            </Button>
            <Button icon={<FlaskConical />} onClick={() => setModal(true)}>
              Open a modal
            </Button>
          </div>
          <Modal
            open={modal}
            onClose={() => setModal(false)}
            title="A modal"
            footer={
              <>
                <Button variant="glass" onClick={() => setModal(false)}>
                  {t.common.cancel}
                </Button>
                <Button variant="revoke" icon={<Ban className="text-[#DC2626]" strokeWidth={2.5} />}>
                  {t.permissions.revoke}
                </Button>
              </>
            }
          >
            <p className="text-sm leading-6 text-slate-600">
              It closes with Escape, with a click outside it and with its close button. The focus
              stays inside while it is open.
            </p>
          </Modal>
        </Card>
      </Section>

      <Section title="Errors, for people">
        <Card>
          <ul className="flex flex-col gap-2.5">
            {sample.errors.map((error) => (
              <li key={error.code} className={`flex flex-wrap items-baseline gap-x-4 gap-y-1 p-3.5 ${GLASS_INSET}`}>
                <code className={`w-64 shrink-0 text-slate-500 ${MONO}`}>{error.code}</code>
                <span className="min-w-0 flex-1 basis-64 text-sm leading-6 text-[#0F172A]">
                  {humanizeError(error, t, now).message}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </Section>

      <Section title="Before there is anything to show">
        <NoAccountCard />
        <SetupCard problem={{ problem: "missingKey", kind: "demeter" }} hasBlueprint={false} />
      </Section>
    </div>
  );
}
