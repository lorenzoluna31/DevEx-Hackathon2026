import { toMeshUtxo, TxBuildError, type TxBuilder, type UTxO } from "@meshsdk/core";
import { beforeAll, describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "@off-chain/blueprint.js";
import { isOneSignError } from "@off-chain/errors.js";
import { type AccountState, decodeAccountState } from "@off-chain/state.js";
import { type Actor, newActor, offlineBuilder, payerOf, settle, T0 } from "@off-chain/testing/offline.js";
import { pullWindow } from "@off-chain/time.js";
import { buildUnsigned, paymentKeyHash, type UnsignedTx } from "@off-chain/tx/common.js";
import { permissionOf } from "@off-chain/tx/owner.js";
import { pullParts } from "@off-chain/tx/pull.js";
import { buildMintTusdm, ONE_TUSDM, type Tusdm, tusdm } from "@off-chain/tx/tusdm.js";

import { CHEATS } from "@/config/attacks";
import type { AccountRecord, PendingAccount } from "@/types";

import {
  applyPending,
  charge,
  CheatNotReadyError,
  cheatParts,
  createAccount,
  deposit,
  keyAddress,
  minPullWindowMs,
  NEW_ACCOUNT,
  otherAddressThan,
  overchargeOf,
  pay,
  type PlanTerms,
  revoke,
  subscribe,
} from "./actions";
import { planStart, type RevokeStage, type SubscribeStage } from "./flows";
import { type Chain, instanceOf } from "./onesign";
import type { TxPhase, TxSession } from "./tx";

// The operations of the browser, run against a chain that exists in memory
// (the off-chain library's own test support): each builds its transactions
// with the real builders, and the builder runs the compiled Smart Wallet,
// Settings, `pull_permissions` and `owner_deposit` on them. What is replaced
// is the session: no wallet extension and no provider, only the bookkeeping
// of who holds which UTxO, and a clock that moves when it is told to.
//
// The same operations run in a browser against preprod, with real signatures,
// in e2e/preprod.mjs.

const MINUTE = 60_000;
const PERIOD_MS = MINUTE;
const PLAN_AMOUNT = 20n * ONE_TUSDM;

/** A block's worth of time: what the chain's clock moves by with each transaction. */
const BLOCK_MS = 20_000;

describe("small things the operations decide", () => {
  it("asks for a minute of a period to be left, or a quarter of a short one", () => {
    expect(minPullWindowMs(5 * MINUTE)).toBe(60_000);
    expect(minPullWindowMs(60 * MINUTE)).toBe(60_000);
    expect(minPullWindowMs(MINUTE)).toBe(15_000);
  });

  it("creates accounts with the parameters of the demo's", () => {
    expect(NEW_ACCOUNT).toEqual({ applyDelayMs: 60_000, minPeriodMs: 60_000, maxPermissions: 3 });
  });

  it("charges a quarter more than the permission to overcharge: 25 for 20", () => {
    expect(overchargeOf(20n * ONE_TUSDM)).toBe(25n * ONE_TUSDM);
    expect(overchargeOf(10n * ONE_TUSDM)).toBe(12_500_000n);
    // Never the amount itself, however small.
    expect(overchargeOf(3n)).toBe(4n);
  });

  it("redirects a charge to the first address at hand that is not the payee", () => {
    expect(otherAddressThan("payee", ["payee", "other", "third"])).toBe("other");
    expect(otherAddressThan("payee", ["mine", "payee"])).toBe("mine");
    expect(otherAddressThan("payee", ["payee"])).toBeNull();
  });

  it("makes the address of a key alone, on a test network", () => {
    const address = keyAddress("ab".repeat(28));
    expect(address.startsWith("addr_test1v")).toBe(true);
    expect(paymentKeyHash(address)).toBe("ab".repeat(28));
  });
});

describe.runIf(hasBundledBlueprint())("the operations, on a chain in memory", () => {
  let builder: TxBuilder;
  let chain: Chain;
  let owner: Actor;
  let merchant: Actor;
  let team: Actor;
  let thirdParty: Actor;
  let token: Tusdm;
  let record: AccountRecord;
  let plan: PlanTerms;

  // The chain, as far as the account goes: its two UTxOs and the time.
  let walletUtxo: UTxO | undefined;
  let settingsUtxo: UTxO | undefined;
  let now = T0;
  /** Every transaction that was confirmed, in order. */
  const confirmed: UnsignedTx[] = [];

  const state = (): AccountState => {
    if (walletUtxo === undefined || settingsUtxo === undefined) throw new Error("No account yet");
    return decodeAccountState(instanceOf(record.params), { walletUtxo, settingsUtxo, now }, builder);
  };
  const held = (): bigint => state().tokens[token.unit] ?? 0n;

  /** Put a transaction on the chain: who holds what afterwards, and a block later. */
  function land(tx: UnsignedTx): void {
    settle(tx, owner, merchant, team, thirdParty);
    for (const output of tx.built.outputs) {
      if (output.label === "wallet") walletUtxo = toMeshUtxo(output);
      if (output.label === "settings") settingsUtxo = toMeshUtxo(output);
    }
    confirmed.push(tx);
    now += BLOCK_MS;
  }

  /**
   * A session for `actor`: its key signs for real, and what it sends lands at
   * once.
   *
   * @param failSubmit Refuse the submission of the n-th transaction: what a
   *   page that is closed, or a node that refuses, leaves behind.
   * @param closeAtWait Stop at the first wait for the chain, the clock unmoved.
   */
  function sessionOf(actor: Actor, options: { failSubmit?: number; closeAtWait?: boolean } = {}) {
    const phases: TxPhase[] = [];
    let submitted = 0;
    const keyHash = paymentKeyHash(actor.address);
    const session: TxSession = {
      chain,
      keyHash,
      keyHashes: [keyHash],
      address: actor.address,
      signal: new AbortController().signal,
      progress: ({ phase }) => void phases.push(phase),
      payer: async () => payerOf(actor),
      state: async (_record, chargeOptions) => {
        if (walletUtxo === undefined || settingsUtxo === undefined) throw new Error("No account yet");
        return decodeAccountState(
          instanceOf(record.params),
          { walletUtxo, settingsUtxo, now },
          builder,
          chargeOptions,
        );
      },
      untilChain: async (time) => {
        phases.push("waitingChain");
        if (options.closeAtWait) throw new Error("the page was closed");
        now = Math.max(now, time);
      },
      sign: async (tx) => {
        await tx.built.sign({ signers: actor.wallet, partial: false });
      },
      submit: async () => {
        submitted += 1;
        if (submitted === options.failSubmit) throw new Error("the page was closed");
      },
      confirm: async (tx) => land(tx),
      send: async (tx) => {
        await session.sign(tx);
        await session.submit(tx);
        await session.confirm(tx);
        return tx.txHash;
      },
    };
    return { session, phases };
  }

  beforeAll(async () => {
    builder = offlineBuilder();
    // Nothing is read through a provider here: a read would be a mistake.
    chain = { builder, reader: {} as Chain["reader"] };
    [owner, merchant, team, thirdParty] = await Promise.all([
      newActor(),
      newActor(),
      newActor(),
      newActor([]),
    ]);
    token = tusdm(paymentKeyHash(team.address));
    plan = {
      puller: paymentKeyHash(merchant.address),
      payee: merchant.address,
      amount: PLAN_AMOUNT,
      periodMs: PERIOD_MS,
    };
  });

  it("creates an account with two transactions, the second built after the first landed", async () => {
    const kept: (PendingAccount | null)[] = [];
    let launchedBeforeMint = false;
    const { session } = sessionOf(owner);
    const params = await createAccount(session, null, {
      onLaunching: (pending) => void kept.push(pending),
      onLaunched: () => {
        // The Settings is on the chain when the wallet's turn comes.
        launchedBeforeMint = settingsUtxo !== undefined && walletUtxo === undefined;
      },
    });
    const instance = instanceOf(params);
    record = { address: instance.wallet.address, params, tusdm: token };

    expect(launchedBeforeMint).toBe(true);
    expect(confirmed).toHaveLength(2);
    expect(params).toMatchObject({ owner: paymentKeyHash(owner.address), ...NEW_ACCOUNT });
    // What was kept between the two is what the second one was made from.
    expect(kept).toEqual([
      {
        owner: params.owner,
        settingsSeed: params.settingsSeed,
        ...NEW_ACCOUNT,
        launchTxHash: confirmed[0]!.txHash,
      },
    ]);
    // The mint spent another seed than the launch.
    expect(params.walletSeed).not.toEqual(params.settingsSeed);
    expect(state().members).toEqual([params.owner]);
    expect(state().permissions).toEqual([]);
  }, 20_000); // It builds and evaluates the creation transactions: slow on a loaded machine.

  it("forgets what it kept when the node refuses the first transaction", async () => {
    const kept: (PendingAccount | null)[] = [];
    const stranger = await newActor();
    const before = confirmed.length;
    const { session } = sessionOf(stranger, { failSubmit: 1 });
    await expect(
      createAccount(session, null, { onLaunching: (pending) => void kept.push(pending) }),
    ).rejects.toThrow("the page was closed");
    expect(kept).toHaveLength(2);
    expect(kept[1]).toBeNull();
    expect(confirmed).toHaveLength(before);
  });

  it("deposits tUSDM with the ADA a full list of permissions needs", async () => {
    const minted = await buildMintTusdm(builder, {
      payer: payerOf(team),
      recipients: [{ address: owner.address, quantity: 500n * ONE_TUSDM }],
    });
    settle(minted, owner, team);

    const lovelaceBefore = state().lovelace;
    await deposit(sessionOf(owner).session, record, { tusdm: 100n * ONE_TUSDM, lovelace: null });
    expect(held()).toBe(100n * ONE_TUSDM);
    // Left to the operation, the ADA is topped up for the permissions to come.
    expect(state().lovelace).toBeGreaterThan(lovelaceBefore);

    // An amount of ADA that is given is deposited as it is.
    const lovelace = state().lovelace;
    await deposit(sessionOf(owner).session, record, { tusdm: 0n, lovelace: 2_000_000n });
    expect(state().lovelace).toBe(lovelace + 2_000_000n);
    expect(held()).toBe(100n * ONE_TUSDM);

    await expect(
      deposit(sessionOf(owner).session, record, { tusdm: 0n, lovelace: 0n }),
    ).rejects.toSatisfy((error) => isOneSignError(error, "INVALID_ARGUMENT"));
  });

  it("refuses a deposit that someone else signs", async () => {
    // The merchant's wallet builds it; the owner's key is still what it needs.
    await expect(
      deposit(sessionOf(merchant).session, record, { tusdm: 0n, lovelace: 2_000_000n }),
    ).rejects.toMatchObject({ code: "MISSING_SIGNATURES" });
  });

  it("subscribes in three transactions and a wait, and starts the plan when it can be charged", async () => {
    const stages: SubscribeStage[] = [];
    const startedAt = now;
    const { session, phases } = sessionOf(owner);
    const sent = confirmed.length;
    await subscribe(session, record, plan, () => now, { onStage: (stage) => void stages.push(stage) });

    expect(stages).toEqual(["addPermission", "propose", "wait", "apply", "done"]);
    expect(confirmed.length - sent).toBe(3);
    expect(phases).toContain("waitingChain");

    const permission = permissionOf(state(), plan.puller);
    expect(permission.pullerIsMember).toBe(true);
    expect(permission).toMatchObject({ amount: PLAN_AMOUNT, periodMs: PERIOD_MS, lastPeriod: -1 });
    // Period 0 starts on an edge, after the delay and the three minutes.
    expect(permission.start).toBe(planStart(startedAt, NEW_ACCOUNT.applyDelayMs, PERIOD_MS));
    expect(permission.start % PERIOD_MS).toBe(0);
    // By the time the merchant is a member, period 0 has not gone by.
    expect(now).toBeLessThan(permission.start + PERIOD_MS);
    expect(state().pendingMembers).toBeNull();
  });

  it("does nothing more when the subscription is already whole", async () => {
    const stages: SubscribeStage[] = [];
    const sent = confirmed.length;
    await subscribe(sessionOf(owner).session, record, plan, () => now, {
      onStage: (stage) => void stages.push(stage),
    });
    expect(stages).toEqual(["done"]);
    expect(confirmed).toHaveLength(sent);
  });

  it("waits for the chain to open a period that the screen already shows", async () => {
    const permission = permissionOf(state(), plan.puller);
    // The latest block is three seconds before the start; the screen is past it.
    now = permission.start - 3_000;
    const { session, phases } = sessionOf(merchant);
    const result = await charge(session, record, () => permission.start + 2_000);

    expect(phases).toContain("waitingChain");
    expect(result).toMatchObject({ period: 0, amount: PLAN_AMOUNT });
    expect(held()).toBe(80n * ONE_TUSDM);
    expect(permissionOf(state(), plan.puller).lastPeriod).toBe(0);
  });

  it("refuses a second charge of the period before building anything", async () => {
    const sent = confirmed.length;
    await expect(charge(sessionOf(merchant).session, record, () => now)).rejects.toSatisfy(
      (error) => isOneSignError(error, "PERIOD_ALREADY_CHARGED"),
    );
    expect(confirmed).toHaveLength(sent);
    expect(held()).toBe(80n * ONE_TUSDM);
  });

  it("charges the permission chosen, not the first one of the wallet's keys", async () => {
    // A key with no permission on the account: the chosen one is looked for, not another.
    await expect(
      charge(sessionOf(merchant).session, record, () => now, "ab".repeat(28)),
    ).rejects.toSatisfy((error) => isOneSignError(error, "NO_PERMISSION"));
  });

  it("refuses a charge by a wallet that holds no permission", async () => {
    await expect(charge(sessionOf(thirdParty).session, record, () => now)).rejects.toSatisfy(
      (error) => isOneSignError(error, "NO_PERMISSION"),
    );
  });

  describe("the three attacks of the security view", () => {
    /** The script the builder's own evaluator blames for refusing `parts`. */
    async function refusedBy(parts: Parameters<typeof buildUnsigned>[1]): Promise<string> {
      try {
        await buildUnsigned(builder, parts, payerOf(merchant));
      } catch (error) {
        if (!TxBuildError.is(error, "EVALUATION_FAILED")) throw error;
        return /script: ([0-9a-f]{56})/.exec(error.message)?.[1] ?? "?";
      }
      return "accepted";
    }
    const others = () => [merchant.address, keyAddress(plan.puller)];
    /** The range a charge of the current period would carry, charged or not. */
    const windowNow = (current: AccountState) => {
      const window = pullWindow(
        { ...permissionOf(current, plan.puller), lastPeriod: -1 },
        current.now,
        builder,
      );
      if (!window.chargeable) throw new Error(`No window: ${window.reason}`);
      return window;
    };

    it("are refused by pull_permissions, each for the one thing it changes", async () => {
      // Period 0 was charged: the second charge is the attack itself.
      const charged = state();
      const pull = instanceOf(record.params).pullPermissions.scriptHash;
      const twice = cheatParts(
        charged,
        permissionOf(charged, plan.puller),
        windowNow(charged),
        "chargeTwice",
        others(),
      );
      expect(twice.tried).toEqual({ amount: PLAN_AMOUNT, payee: plan.payee, period: 0, limit: PLAN_AMOUNT });
      expect(await refusedBy(twice.parts)).toBe(pull);

      // The next period is open: an honest charge of it builds, and each of
      // the other two attacks departs from it in one thing.
      now = permissionOf(charged, plan.puller).start + PERIOD_MS + 5_000;
      const open = state();
      const permission = permissionOf(open, plan.puller);
      const window = windowNow(open);
      expect(window.period).toBe(1);
      const honest = pullParts(open, { index: permission.index, ...window });
      expect(await refusedBy(honest)).toBe("accepted");

      const more = cheatParts(open, permission, window, "charge25", others());
      expect(more.tried).toMatchObject({ amount: 25n * ONE_TUSDM, limit: PLAN_AMOUNT, payee: plan.payee });
      expect(await refusedBy(more.parts)).toBe(pull);

      const elsewhere = cheatParts(open, permission, window, "chargeElsewhere", others());
      // The plan pays the merchant's own address: the other one is its key's.
      expect(elsewhere.tried).toMatchObject({ amount: PLAN_AMOUNT, payee: keyAddress(plan.puller) });
      expect(elsewhere.tried.payee).not.toBe(plan.payee);
      expect(await refusedBy(elsewhere.parts)).toBe(pull);

      // Nothing of this moved the wallet.
      expect(held()).toBe(80n * ONE_TUSDM);
    });

    it("say so when there is nothing to try", () => {
      const open = state();
      const permission = permissionOf(open, plan.puller);
      const window = windowNow(open);
      const blockerOf = (attempt: () => unknown) => {
        try {
          attempt();
        } catch (error) {
          if (error instanceof CheatNotReadyError) return error.blocker;
          throw error;
        }
        return null;
      };
      // Period 1 was not charged: there is no charge to repeat.
      expect(blockerOf(() => cheatParts(open, permission, window, "chargeTwice", others()))).toBe(
        "notChargedYet",
      );
      expect(
        blockerOf(() => cheatParts(open, permission, window, "chargeElsewhere", [plan.payee])),
      ).toBe("noOtherAddress");
      // A wallet that holds exactly one charge has nothing more to take.
      const lean = { ...open, tokens: { [token.unit]: PLAN_AMOUNT } };
      expect(blockerOf(() => cheatParts(lean, permission, window, "charge25", others()))).toBe(
        "nothingMoreToTake",
      );
    });

    it("are the three of the security view", () => {
      expect(CHEATS.map((each) => each.id)).toEqual(["chargeTwice", "charge25", "chargeElsewhere"]);
    });
  });

  it("charges the period the screen is in, not one the chain has yet to leave", async () => {
    const permission = permissionOf(state(), plan.puller);
    // The latest block is 20 seconds into period 1, which nobody charged: by
    // the chain's clock alone it can be charged for 40 seconds more. But that
    // block is old, and the screen is already in period 2: no block to come
    // will be in period 1.
    now = permission.start + PERIOD_MS + 20_000;
    const screen = permission.start + 2 * PERIOD_MS + 4_000;
    const { session, phases } = sessionOf(merchant);
    const result = await charge(session, record, () => screen);

    // It waited for the chain to open period 2, and charged that one.
    expect(phases).toContain("waitingChain");
    expect(result.period).toBe(2);
    expect(permissionOf(state(), plan.puller).lastPeriod).toBe(2);
    // Period 1 went by uncharged: it is lost, not collected later.
    expect(held()).toBe(60n * ONE_TUSDM);
  });

  it("refuses a charge when the screen's clock leaves too little of the period", async () => {
    const permission = permissionOf(state(), plan.puller);
    // The latest block is 5 seconds into period 3; the screen is 50 seconds
    // into it: a charge sent now would not reach a block in time.
    now = permission.start + 3 * PERIOD_MS + 5_000;
    const screen = permission.start + 3 * PERIOD_MS + 50_000;
    const sent = confirmed.length;
    await expect(charge(sessionOf(merchant).session, record, () => screen)).rejects.toSatisfy(
      (error) =>
        isOneSignError(error, "PERIOD_ENDING") &&
        error.details.chargeableFrom === permission.start + 4 * PERIOD_MS,
    );
    expect(confirmed).toHaveLength(sent);
  });

  it("goes on with a revocation from the step the chain is at", async () => {
    // The page is closed right after `Revoke` is confirmed: the proposal that
    // follows is never sent.
    const first: RevokeStage[] = [];
    let revokedAt: string | null = null;
    const interrupted = sessionOf(owner, { failSubmit: 2 });
    await expect(
      revoke(interrupted.session, record, plan.puller, {
        onStage: (stage) => void first.push(stage),
        onRevoked: (txHash) => {
          revokedAt = txHash;
        },
      }),
    ).rejects.toThrow("the page was closed");
    expect(first).toEqual(["revoke", "propose"]);
    expect(revokedAt).toBe(confirmed.at(-1)!.txHash);

    // The permission is gone at once, and the merchant cannot charge...
    expect(state().permissions).toEqual([]);
    expect(state().members).toContain(plan.puller);
    await expect(charge(sessionOf(merchant).session, record, () => now)).rejects.toSatisfy(
      (error) => isOneSignError(error, "NO_PERMISSION"),
    );

    // ...and what is left is picked up from there: no second `Revoke`.
    const second: RevokeStage[] = [];
    const sent = confirmed.length;
    await revoke(sessionOf(owner).session, record, plan.puller, {
      onStage: (stage) => void second.push(stage),
    });
    expect(second).toEqual(["propose", "wait", "apply", "done"]);
    expect(confirmed.length - sent).toBe(2);
    expect(state().members).toEqual([record.params.owner]);
    expect(state().pendingMembers).toBeNull();
    expect(held()).toBe(60n * ONE_TUSDM);
  });

  it("goes on with a subscription from the step the chain is at", async () => {
    // The page is closed after `AddPermission`: the permission is on chain,
    // and nothing was proposed.
    const first: SubscribeStage[] = [];
    await expect(
      subscribe(sessionOf(owner, { failSubmit: 2 }).session, record, plan, () => now, {
        onStage: (stage) => void first.push(stage),
      }),
    ).rejects.toThrow("the page was closed");
    expect(first).toEqual(["addPermission", "propose"]);
    const added = permissionOf(state(), plan.puller);
    expect(added.pullerIsMember).toBe(false);

    // Back again: it goes on with the proposal, and keeps the permission.
    const second: SubscribeStage[] = [];
    await subscribe(sessionOf(owner).session, record, plan, () => now, {
      onStage: (stage) => void second.push(stage),
    });
    expect(second).toEqual(["propose", "wait", "apply", "done"]);
    const after = permissionOf(state(), plan.puller);
    expect(after.pullerIsMember).toBe(true);
    // The same permission: its start is the one it was given the first time.
    expect(after.start).toBe(added.start);
    expect(state().permissions).toHaveLength(1);
  });

  it("applies a pending change by itself, waiting for the chain to pass its delay", async () => {
    // Left after the proposal this time: the change is pending.
    await expect(
      revoke(sessionOf(owner, { closeAtWait: true }).session, record, plan.puller),
    ).rejects.toThrow("the page was closed");
    const pending = state().pendingMembers;
    expect(pending?.members).toEqual([record.params.owner]);
    expect(now).toBeLessThan(pending!.applyAfter);

    const { session, phases } = sessionOf(owner);
    await applyPending(session, record);
    expect(phases).toContain("waitingChain");
    expect(now).toBeGreaterThanOrEqual(pending!.applyAfter);
    expect(state().members).toEqual([record.params.owner]);
    expect(state().pendingMembers).toBeNull();
  });

  it("pays a third party from the account, with the owner's signature", async () => {
    const before = held();
    await pay(sessionOf(owner).session, record, thirdParty.address, 10n * ONE_TUSDM);
    expect(held()).toBe(before - 10n * ONE_TUSDM);
    const received = thirdParty.utxos.reduce((sum, utxo) => sum + (utxo.value[token.unit] ?? 0n), 0n);
    expect(received).toBe(10n * ONE_TUSDM);
  });
});
