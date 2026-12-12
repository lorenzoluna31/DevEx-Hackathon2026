import { Ban, FlaskConical, HandCoins, Plus } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";

import { OneSignError, type OneSignErrorCode } from "@off-chain/errors.js";

import { AccountPanel } from "@/components/AccountPanel";
import { CheatOutcome } from "@/components/CheatCard";
import { HistoryList } from "@/components/HistoryList";
import { ChargePanel, NoPermissionPanel } from "@/components/MerchantView";
import { Modal } from "@/components/Modal";
import { NoAccountCard } from "@/components/NoAccountCard";
import { PeriodsCard } from "@/components/PeriodsCard";
import { PermissionRow } from "@/components/PermissionRow";
import { PermissionsCard } from "@/components/PermissionsCard";
import { PlansCard } from "@/components/PlanCard";
import { type Step, Stepper } from "@/components/Stepper";
import { useToasts } from "@/components/Toasts";
import { TxProgress } from "@/components/TxProgress";
import { SetupCard } from "@/components/WalletView";
import { TUSDM } from "@/config/network";
import { useNow } from "@/hooks/useNow";
import type { TxActivity } from "@/hooks/useTx";
import { useT } from "@/i18n";
import type { CheatResult } from "@/lib/actions";
import { humanizeError } from "@/lib/errors";
import type { TxPhase } from "@/lib/tx";
import type { HistoryEntry } from "@/types";
import { Button, type ButtonVariant } from "@/ui/Button";
import { Card, SkeletonRows } from "@/ui/Card";
import { Notice } from "@/ui/Notice";
import { Status, Tag } from "@/ui/Status";
import { ACCOUNT_PANEL, CAPTION, HEADING, MONO, SURFACE } from "@/ui/tokens";

import {
  emptyAccount,
  MERCHANT_B,
  MERCHANT_C,
  MERCHANT_X,
  MERCHANT_X_ADDRESS,
  sampleAccount,
  sampleHistory,
  sampleWallet,
} from "./fixtures";

// The playground: every component of the app, in every state, with the sample
// data of `fixtures.ts`. It exists to design and to review; it is part of the
// development build only (`App.tsx`), reached by its address, and nothing on
// it comes from the chain.

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className={HEADING}>{title}</h2>
      {children}
    </section>
  );
}

const VARIANTS: ButtonVariant[] = ["primary", "secondary", "ghost", "danger", "dangerQuiet"];
const ON_BRAND: ButtonVariant[] = ["inverse", "inverseQuiet"];

const STEPS: Step[] = [
  { title: "Give the permission", body: "A step that was done.", state: "done" },
  { title: "Propose the merchant as a member", body: "The step to do now.", state: "current" },
  { title: "Wait 1 min", body: "A step whose turn has not come.", state: "upcoming" },
  { title: "Apply the change", body: "A step that was tried and refused.", state: "failed" },
];

const SAMPLE_TX = "b4228e51cbdfd4b33ba158ee964ef5d8d4a3f6cefa59c279f1cf26096b60af3a";
const PHASES: TxPhase[] = ["preparing", "waitingChain", "signing", "submitting", "confirming"];

/** A transaction on its way, at one of its moments. */
const activityAt = (phase: TxPhase): TxActivity => ({
  key: "sample",
  phase,
  txHash: phase === "preparing" || phase === "waitingChain" ? null : SAMPLE_TX,
});

/** What the node answers to an attack, shortened as the app shortens it. */
const NODE_WORDS =
  'TxSubmitFail (TxValidationErrorInCardanoMode (ShelleyTxValidationError ShelleyBasedEraConway (ApplyTxError (ConwayUtxowFailure (UtxoFailure (UtxosFailure (ValidationTagMismatch (IsValid True) (FailedUnexpectedly (PlutusFailure "The script hash is 3499b4a74f0452539c44d766e000b909ba749460bd3f592435063950"…';

/** The three attacks as the node refuses them, and one it would have taken. */
function sampleCheats(): CheatResult[] {
  const refused = {
    verdict: "refused" as const,
    txHash: SAMPLE_TX,
    refusal: { by: "scripts" as const, scripts: ["pullPermissions" as const], unknown: [] },
    technical: NODE_WORDS,
    before: 60_000_000n,
    after: 60_000_000n,
    untouched: true,
    unit: TUSDM.unit,
  };
  const tried = { amount: 20_000_000n, payee: MERCHANT_X_ADDRESS, period: 36, limit: 20_000_000n };
  return [
    { ...refused, id: "chargeTwice", tried },
    { ...refused, id: "charge25", tried: { ...tried, amount: 25_000_000n } },
    { ...refused, id: "chargeElsewhere", tried },
    {
      ...refused,
      id: "charge25",
      verdict: "accepted",
      refusal: null,
      technical: "",
      after: 35_000_000n,
      untouched: false,
      tried: { ...tried, amount: 25_000_000n },
    },
  ];
}

/** The codes the off-chain library refuses with, each with what a refusal carries. */
function sampleErrors(now: number): OneSignError[] {
  const soon = { nextPeriod: 4, chargeableFrom: now + 272_000 };
  const plain: OneSignErrorCode[] = [
    "ACCOUNT_NOT_FOUND",
    "NOT_A_MEMBER",
    "NO_PERMISSION",
    "TERMS_MISMATCH",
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
      cheats: sampleCheats(),
    };
  }, []);
  const [firstPermission] = sample.account.permissions;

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
                <span className={`w-24 ${CAPTION}`}>{variant}</span>
                <Button variant={variant} size="lg" icon={<Plus />}>
                  Large
                </Button>
                <Button variant={variant} icon={<HandCoins />}>
                  Regular
                </Button>
                <Button variant={variant} size="sm">
                  Small
                </Button>
                <Button variant={variant} disabled>
                  Disabled
                </Button>
                <Button variant={variant} loading>
                  Signing
                </Button>
              </div>
            ))}
            <div className={`flex flex-wrap items-center gap-3 p-4 ${ACCOUNT_PANEL}`}>
              {ON_BRAND.map((variant) => (
                <span key={variant} className="flex flex-wrap items-center gap-3">
                  <Button variant={variant} size="lg" icon={<Plus />}>
                    {variant}
                  </Button>
                  <Button variant={variant} disabled>
                    Disabled
                  </Button>
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className={`w-24 ${CAPTION}`}>try it</span>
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

      <Section title="Statuses and tags: what each colour means">
        <Card>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Status>{t.permissions.badges.active}</Status>
            <Status>{t.permissions.badges.charged}</Status>
            <Status live>{t.merchant.permission.chargeableNow}</Status>
            <Status tone="warn">{t.permissions.badges.pending}</Status>
            <Status tone="neutral">{t.permissions.badges.ended}</Status>
            <Status tone="bad">{t.permissions.badges.revoked}</Status>
            <Tag>1 de 3</Tag>
            <Tag tone="brand" code>
              pull_permissions
            </Tag>
            <Tag tone="ok">{t.security.allowed.badge}</Tag>
            <Tag tone="warn">{t.plans.inProgress}</Tag>
            <Tag tone="bad">{t.security.rejected}</Tag>
          </div>
        </Card>
      </Section>

      <Section title="Notices: information, success, something to do, an error">
        <div className="grid gap-3 lg:grid-cols-2">
          <Notice title="Information">{t.merchant.permission.connect}</Notice>
          <Notice kind="success" title="Success">
            {t.revoke.revoked}
          </Notice>
          <Notice kind="warning" title={t.header.network.offline}>
            {t.errors.providerUnreachable}
          </Notice>
          <Notice
            kind="error"
            title={t.account.errorTitle}
            action={
              <Button variant="secondary" size="sm">
                {t.common.retry}
              </Button>
            }
          >
            {t.wallet.wrongNetwork}
          </Notice>
        </div>
      </Section>

      <Section title="The account">
        <AccountPanel
          account={sample.account}
          record={null}
          fetchedAt={sample.base}
          refreshing={false}
          onRefresh={() => toasts.push({ kind: "info", title: "Refresh asked for" })}
          onForget={() => toasts.push({ kind: "info", title: "Another account asked for" })}
        />
      </Section>

      <Section title="Permissions: open, charged, not started, ended; and a pending change of members">
        <div className="grid items-start gap-5 lg:grid-cols-12">
          <PermissionsCard account={sample.account} record={null} className="lg:col-span-7" />
          <PeriodsCard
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
        <div className="grid items-start gap-5 lg:grid-cols-12">
          <PlansCard account={sample.account} record={null} className="lg:col-span-5" />
          <Card title={t.history.title} className="lg:col-span-7">
            <HistoryList entries={[sample.revoked, ...sample.history]} />
          </Card>
          <Card title="A list that is being read" className="lg:col-span-5">
            <SkeletonRows rows={3} />
          </Card>
        </div>
      </Section>

      <Section title="The merchant's side: chargeable, waiting, not a member yet, not connected">
        <ul className="grid items-start gap-4 xl:grid-cols-2">
          {sample.account.permissions.map((permission) => (
            <ChargePanel
              key={permission.puller}
              permission={permission}
              account={sample.account}
              wallet={sampleWallet(permission.puller)}
            />
          ))}
          {firstPermission !== undefined && (
            <>
              <ChargePanel
                key="not-connected"
                permission={firstPermission}
                account={sample.account}
                wallet={null}
              />
              {/* A charge on its way: where it stands is said next to the button. */}
              <ChargePanel
                key="confirming"
                permission={firstPermission}
                account={sample.account}
                wallet={sampleWallet(firstPermission.puller)}
                onCharge={() => {}}
                activity={activityAt("confirming")}
              />
            </>
          )}
        </ul>
        <p className={CAPTION}>
          Wallets, in order: {[MERCHANT_B, MERCHANT_C, MERCHANT_X].map((key) => key.slice(0, 6)).join(", ")},
          none, {MERCHANT_B.slice(0, 6)} while its charge is being confirmed.
        </p>
        <div className="grid items-start gap-4 xl:grid-cols-2">
          <NoPermissionPanel revoked={sample.revoked} reason={t.merchant.permission.none} />
          <NoPermissionPanel revoked={null} reason={t.merchant.permission.noneAtAll} />
        </div>
      </Section>

      <Section title="A transaction on its way, at each of its moments">
        <div className="grid gap-3 lg:grid-cols-2">
          {PHASES.map((phase) => (
            <TxProgress key={phase} activity={activityAt(phase)} />
          ))}
        </div>
      </Section>

      <Section title="An attack, refused; and the one that must never be seen">
        <ul className="grid items-start gap-4 xl:grid-cols-2">
          {sample.cheats.map((result, index) => (
            <CheatOutcome key={index} result={result} />
          ))}
        </ul>
      </Section>

      <Section title="Stepper: done, current, upcoming, failed">
        <Card>
          <div className="max-w-xl">
            <Stepper
              steps={STEPS.map((step) =>
                step.state === "current"
                  ? { ...step, aside: <TxProgress activity={activityAt("signing")} /> }
                  : step,
              )}
            />
          </div>
        </Card>
      </Section>

      <Section title="Toasts and modal">
        <Card>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="secondary"
              onClick={() => toasts.push({ kind: "success", title: t.common.copied })}
            >
              Success toast
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                toasts.push({
                  kind: "pending",
                  title: t.merchant.permission.charging("20 tUSDM"),
                  detail: t.tx.phase.confirming,
                  txHash: SAMPLE_TX,
                  since: Date.now(),
                })
              }
            >
              Pending toast
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                toasts.push({
                  kind: "success",
                  title: t.merchant.permission.charged("20 tUSDM", 36),
                  txHash: SAMPLE_TX,
                })
              }
            >
              Toast with a transaction
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                toasts.push({
                  kind: "refused",
                  title: t.security.cheat.result.refused,
                  detail: `${t.errors.rejectedBy("pull_permissions")} ${t.security.cheat.result.unchanged("60 tUSDM")}`,
                  technical: NODE_WORDS,
                })
              }
            >
              Refused toast
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                toasts.push({
                  kind: "error",
                  title: humanizeError(sample.errors[0], t, now).message,
                })
              }
            >
              Error toast
            </Button>
            <Button
              variant="secondary"
              onClick={() => toasts.push({ kind: "info", title: t.errors.signDeclined })}
            >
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
                <Button variant="secondary" onClick={() => setModal(false)}>
                  {t.common.cancel}
                </Button>
                <Button variant="danger" icon={<Ban />}>
                  {t.permissions.revoke}
                </Button>
              </>
            }
          >
            <p className="text-body text-ink-2">
              It closes with Escape, with a click outside it and with its close button. The focus
              stays inside while it is open.
            </p>
          </Modal>
        </Card>
      </Section>

      <Section title="Errors, for people">
        <div className={`divide-y divide-line ${SURFACE}`}>
          {sample.errors.map((error) => (
            <div key={error.code} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-5 py-3">
              <code className={`w-64 shrink-0 text-ink-3 ${MONO}`}>{error.code}</code>
              <span className="min-w-0 flex-1 basis-64 text-body text-ink">
                {humanizeError(error, t, now).message}
              </span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Before there is anything to show">
        <NoAccountCard />
        <SetupCard problem={{ problem: "missingKey", kind: "demeter" }} hasBlueprint={false} />
      </Section>
    </div>
  );
}
