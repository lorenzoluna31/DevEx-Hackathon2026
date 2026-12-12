import { referenceInput, type PartEntry, type TxBuilder, type UTxO } from "@meshsdk/core";
import { walletCloseParts, walletUpdatePermissionsParts } from "@contracts-library/meshjs";
import { beforeAll, describe, expect, it } from "vitest";

import {
  type AccountInstance,
  type AccountState,
  buildAddPermission,
  buildApplyMembers,
  buildCloseSettings,
  buildCloseWallet,
  buildCreateAccount,
  buildDeposit,
  buildMintTusdm,
  buildProposeMembers,
  buildRevoke,
  buildUnsigned,
  decodeAccountState,
  hasBundledBlueprint,
  lovelaceToDeposit,
  membersWith,
  membersWithout,
  ONE_TUSDM,
  paymentKeyHash,
  type Tusdm,
  tusdm,
  WALLET_TOKEN_NAME,
} from "./index.js";
import {
  type Actor,
  madeUtxo,
  newActor,
  offlineBuilder,
  payerOf,
  settle,
  T0,
} from "./testing/offline.js";

// Security audit: leaving an account (docs/design.md, limitation L1 and
// deviation D4; docs/audit.md, scope A.5, A.6 and A.8).
//
// `pull_permissions` is what stands between a merchant in `members` and the
// whole wallet. The owner can take it out of the wallet in two ways, an
// `UpdatePermissions` or a `Close`, and neither runs its `withdraw` handler:
// the only say it has is on its own deregistration certificate, which the
// wallet core demands in both. These tests build those two transactions with
// ContractsLibrary's own parts and run them through the compiled Smart Wallet,
// `pull_permissions` and `owner_deposit`, with no network.
//
// Each refusal is a regression test: it passes while the protection works.
// The controls show that the same transactions build once the owner is the
// only member, so a refusal is the rule and not a transaction that could
// never have been built.

const PERIOD_MS = 60_000;

describe.runIf(hasBundledBlueprint())("audit: leaving the account (L1, D4)", () => {
  let builder: TxBuilder;
  let owner: Actor;
  let merchant: Actor;
  let team: Actor;
  let token: Tusdm;
  let instance: AccountInstance;
  let walletUtxo: UTxO;
  let settingsUtxo: UTxO;
  let now = T0;

  const state = (): AccountState =>
    decodeAccountState(instance, { walletUtxo, settingsUtxo, now }, builder);

  const admin = () => ({ kind: "key", hash: instance.params.owner }) as const;

  /** The owner removes `pull_permissions` and keeps `owner_deposit`. */
  const removal = (s: AccountState): PartEntry[] => [
    walletUpdatePermissionsParts({
      script: instance.wallet.script,
      walletUtxo: s.walletUtxo,
      newDatum: {
        spenders: [],
        depositors: [{ scriptHash: s.depositor.scriptHash, data: s.depositor.data }],
      },
      admin: admin(),
      deregisterScripts: [instance.pullPermissions.script],
    }),
    referenceInput({ utxo: s.settingsUtxo }),
  ];

  /** The owner closes the wallet: burns its NFT and deregisters both scripts. */
  const close = (s: AccountState): PartEntry[] => [
    walletCloseParts({
      script: instance.wallet.script,
      walletTokenName: WALLET_TOKEN_NAME,
      walletUtxo: s.walletUtxo,
      admin: admin(),
      deregisterScripts: [instance.pullPermissions.script, instance.ownerDeposit.script],
    }),
    referenceInput({ utxo: s.settingsUtxo }),
  ];

  // The evaluator names what failed: the purpose and index of the redeemer,
  // then the hash of the script. Here it has to be a certificate, and
  // `pull_permissions`: its `publish` handler, not the wallet and not
  // `owner_deposit`.
  const refusedByPullPermissions = () => ({
    code: "EVALUATION_FAILED",
    message: expect.stringMatching(
      new RegExp(`^certificate: [^]*script: ${instance.pullPermissions.scriptHash}`),
    ),
  });

  /** Propose `members` and apply them once the delay has passed. */
  const changeMembers = async (members: string[]) => {
    const proposed = await buildProposeMembers(builder, {
      state: state(),
      payer: payerOf(owner),
      members,
      ttlMs: 30_000,
    });
    settle(proposed, owner);
    settingsUtxo = madeUtxo(proposed, "settings");
    return proposed;
  };

  const apply = async () => {
    const applied = await buildApplyMembers(builder, { state: state(), payer: payerOf(owner) });
    settle(applied, owner);
    settingsUtxo = madeUtxo(applied, "settings");
  };

  beforeAll(async () => {
    builder = offlineBuilder();
    [owner, merchant, team] = await Promise.all([newActor(), newActor(), newActor()]);
    token = tusdm(paymentKeyHash(team.address));

    // An account with 100 tUSDM, subscribed to the merchant, who is a member.
    const created = await buildCreateAccount(builder, {
      payer: payerOf(owner),
      applyDelayMs: 60_000,
      minPeriodMs: PERIOD_MS,
      maxPermissions: 3,
    });
    instance = created.instance;
    settle(created.launch, owner);
    settle(created.mint, owner);
    settingsUtxo = madeUtxo(created.launch, "settings");
    walletUtxo = madeUtxo(created.mint, "wallet");

    const minted = await buildMintTusdm(builder, {
      payer: payerOf(team),
      recipients: [{ address: owner.address, quantity: 500n * ONE_TUSDM }],
    });
    settle(minted, team, owner);

    const tokens = { [token.unit]: 100n * ONE_TUSDM };
    const deposit = await buildDeposit(builder, {
      state: state(),
      payer: payerOf(owner),
      deposit: { lovelace: await lovelaceToDeposit(builder, state(), tokens), ...tokens },
    });
    settle(deposit, owner);
    walletUtxo = madeUtxo(deposit, "wallet");

    const added = await buildAddPermission(builder, {
      state: state(),
      payer: payerOf(owner),
      permission: {
        puller: paymentKeyHash(merchant.address),
        payee: merchant.address,
        asset: token,
        amount: 20n * ONE_TUSDM,
        periodMs: PERIOD_MS,
      },
    });
    settle(added, owner);
    walletUtxo = madeUtxo(added, "wallet");

    const proposed = await changeMembers(membersWith(state(), paymentKeyHash(merchant.address)));
    now = proposed.applyAfter;
    await apply();
  });

  it("starts from a wallet whose merchant is a member with a permission", () => {
    const s = state();
    expect(s.members).toEqual([instance.params.owner, paymentKeyHash(merchant.address)]);
    expect(s.pendingMembers).toBeNull();
    expect(s.permissions).toHaveLength(1);
  });

  it("refuses to take pull_permissions out while a merchant is a member", async () => {
    await expect(
      buildUnsigned(builder, removal(state()), payerOf(owner)),
    ).rejects.toMatchObject(refusedByPullPermissions());
  });

  it("refuses to close the wallet while a merchant is a member", async () => {
    await expect(
      buildUnsigned(builder, close(state()), payerOf(owner)),
    ).rejects.toMatchObject(refusedByPullPermissions());
  });

  it("refuses both when the permission is revoked but the merchant is still a member", async () => {
    const revoked = await buildRevoke(builder, {
      state: state(),
      payer: payerOf(owner),
      puller: paymentKeyHash(merchant.address),
    });
    settle(revoked, owner);
    walletUtxo = madeUtxo(revoked, "wallet");
    expect(state().permissions).toEqual([]);

    await expect(
      buildUnsigned(builder, removal(state()), payerOf(owner)),
    ).rejects.toMatchObject(refusedByPullPermissions());
    await expect(
      buildUnsigned(builder, close(state()), payerOf(owner)),
    ).rejects.toMatchObject(refusedByPullPermissions());
  });

  it("refuses both while the merchant's removal is proposed and not applied", async () => {
    const proposed = await changeMembers(
      membersWithout(state(), paymentKeyHash(merchant.address)),
    );
    const s = state();
    expect(s.pendingMembers?.members).toEqual([instance.params.owner]);

    await expect(
      buildUnsigned(builder, removal(s), payerOf(owner)),
    ).rejects.toMatchObject(refusedByPullPermissions());
    await expect(
      buildUnsigned(builder, close(s), payerOf(owner)),
    ).rejects.toMatchObject(refusedByPullPermissions());

    now = proposed.applyAfter;
    await apply();
  });

  it("control: the owner, sole member with nothing pending, can take the script out", async () => {
    const s = state();
    expect(s.members).toEqual([instance.params.owner]);
    expect(s.pendingMembers).toBeNull();

    const removed = await buildUnsigned(builder, removal(s), payerOf(owner));
    expect(removed.requiredSigners).toEqual([instance.params.owner]);
    expect(removed.size).toBeLessThan(16_384);
  });

  it("control: the owner, sole member with nothing pending, can close the wallet", async () => {
    const closed = await buildUnsigned(builder, close(state()), payerOf(owner));
    expect(closed.requiredSigners).toEqual([instance.params.owner]);
    // The three scripts travel in the transaction: it has to fit.
    expect(closed.size).toBeLessThan(16_384);
  });

  it("refuses a removal without the deregistration certificate: the wallet demands it", async () => {
    // What limitation L1 rests on. Without this rule of the wallet core, the
    // owner could drop the script from the datum and `pull_permissions` would
    // never be asked.
    const s = state();
    const silent = walletUpdatePermissionsParts({
      script: instance.wallet.script,
      walletUtxo: s.walletUtxo,
      newDatum: {
        spenders: [],
        depositors: [{ scriptHash: s.depositor.scriptHash, data: s.depositor.data }],
      },
      admin: admin(),
    });
    await expect(buildUnsigned(builder, silent, payerOf(owner))).rejects.toMatchObject({
      code: "EVALUATION_FAILED",
      message: expect.stringMatching(
        new RegExp(`^spend: [^]*script: ${instance.wallet.scriptHash}`),
      ),
    });
  });

  it("refuses a removal that leaves the Settings out of the transaction", async () => {
    const s = state();
    const withoutSettings = removal(s).slice(0, 1);
    await expect(
      buildUnsigned(builder, withoutSettings, payerOf(owner)),
    ).rejects.toMatchObject(refusedByPullPermissions());
  });

  it("buildCloseWallet and buildCloseSettings close the account cleanly and enforce ordering (OS-07)", async () => {
    const s = state();
    expect(s.members).toEqual([instance.params.owner]);
    expect(s.pendingMembers).toBeNull();

    // Closing Settings while the wallet still exists (or unconfirmed) is refused.
    await expect(
      buildCloseSettings(builder, {
        instance,
        settingsUtxo: s.settingsUtxo,
        payer: payerOf(owner),
      }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(
      buildCloseSettings(builder, {
        instance,
        settingsUtxo: s.settingsUtxo,
        payer: payerOf(owner),
        walletStillExists: true,
      }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });

    // Closing the wallet with another member or pending change is refused.
    await expect(
      buildCloseWallet(builder, {
        state: { ...s, members: [instance.params.owner, paymentKeyHash(merchant.address)] },
        payer: payerOf(owner),
      }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(
      buildCloseWallet(builder, {
        state: {
          ...s,
          pendingMembers: { members: [instance.params.owner], threshold: 1, applyAfter: now },
        },
        payer: payerOf(owner),
      }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });

    // Owner closes wallet, then closes Settings.
    const closedWallet = await buildCloseWallet(builder, { state: s, payer: payerOf(owner) });
    expect(closedWallet.requiredSigners).toEqual([instance.params.owner]);
    expect(closedWallet.size).toBeLessThan(16_384);

    const closedSettings = await buildCloseSettings(builder, {
      instance,
      settingsUtxo: s.settingsUtxo,
      payer: payerOf(owner),
      walletStillExists: false,
    });
    expect(closedSettings.requiredSigners).toEqual([instance.params.owner]);
    expect(closedSettings.size).toBeLessThan(16_384);
  });
});
