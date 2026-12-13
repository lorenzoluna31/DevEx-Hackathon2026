import type { MeshWallet, TxBuilder } from "@meshsdk/core";
import { beforeAll, describe, expect, it } from "vitest";

import {
  type AccountInstance,
  type AccountState,
  buildAddPermission,
  buildApplyMembers,
  buildCreateAccount,
  buildDeposit,
  buildMintTusdm,
  buildProposeMembers,
  fetchAccountState,
  lovelaceToDeposit,
  membersWith,
  ONE_TUSDM,
  paymentKeyHash,
  periodStart,
  type PullTerms,
  signAndSubmit,
  type Tusdm,
  tusdm,
  type UnsignedTx,
} from "./index.js";
import { collect, type Collector, type CollectOutcome, exitCodeOf } from "./collect.js";
import { waitForTx, waitUntil } from "./node.js";
import {
  canRunOnDevnet,
  devnetBuilder,
  devnetProvider,
  freshWallet,
  missingForDevnet,
} from "./testing/devnet.js";

// The collector (`just collect`, src/collect.ts) on a real local devnet
// (Yaci DevKit), against an account of its own: merchant B subscribed to 20
// tUSDM every 20 seconds. One run charges the current period and a second run
// in the same period does nothing; two runs at once charge it once, and the
// one that loses sees that another transaction won, from the node's own
// refusal. It runs only when a devnet is up (see ./testing/devnet.ts).

if (missingForDevnet !== null) {
  describe("the collector on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error(missingForDevnet!);
    });
  });
}

const PERIOD_MS = 20_000;
const PLAN_AMOUNT = 20n * ONE_TUSDM;
/** How long a proposal stays valid: the apply waits for this window. */
const PROPOSE_TTL_MS = 8_000;
/** Period 0 starts this long after the sign-up, once B is a member. */
const START_IN_MS = 25_000;

(canRunOnDevnet ? describe : describe.skip)("the collector on a Yaci devnet", () => {
  const provider = devnetProvider();
  let builder: TxBuilder;
  let owner: MeshWallet;
  let merchant: MeshWallet;
  let ownerAddress: string;
  let merchantAddress: string;
  let token: Tusdm;
  let instance: AccountInstance;
  /** What each collector said, for a failure's message. */
  const said: string[] = [];

  const readState = (): Promise<AccountState> => fetchAccountState(provider, instance, builder);
  const balance = async (): Promise<bigint> => (await readState()).tokens[token.unit] ?? 0n;
  const sold = (): PullTerms => ({
    payee: merchantAddress,
    asset: token,
    amount: PLAN_AMOUNT,
    periodMs: PERIOD_MS,
  });

  async function submit(tx: UnsignedTx, signers: MeshWallet[], seenAt: string[]): Promise<void> {
    const txHash = await signAndSubmit(tx, signers);
    await waitForTx(provider, txHash, undefined, 120_000);
    for (const address of seenAt) await waitForTx(provider, txHash, address, 120_000);
  }

  /** A collector of merchant B's plan, as `just collect` makes one, on the devnet. */
  const collectorNamed = (name: string): Collector => ({
    builder,
    puller: paymentKeyHash(merchantAddress),
    terms: sold(),
    minWindowMs: 5_000,
    readState,
    payer: () => builder.readPayer(merchantAddress),
    submit: (tx) => signAndSubmit(tx, [merchant]),
    confirm: (txHash) =>
      waitForTx(
        provider,
        txHash,
        { address: instance.wallet.address, asset: instance.wallet.unit },
        120_000,
      ),
    untilChain: (time) => waitUntil(provider, time),
    settlePollMs: 1_000,
    log: (line) => said.push(`${name}: ${line}`),
  });

  /** Wait until a period is 1 s old, so that it has room for a charge. */
  async function untilFreshPeriod(): Promise<number> {
    const state = await readState();
    const permission = state.permissions[0]!;
    const period = Math.max(0, Math.floor((state.now - permission.start) / PERIOD_MS) + 1);
    await waitUntil(provider, periodStart(permission, period) + 1_000);
    return period;
  }

  beforeAll(async () => {
    builder = await devnetBuilder(provider);
    // One at a time: the faucet spends one UTxO of its own per top-up.
    owner = await freshWallet(provider, ["1000", "1000"]);
    merchant = await freshWallet(provider, ["1000", "1000"]);
    const team = await freshWallet(provider, ["1000"]);
    ownerAddress = await owner.getChangeAddress();
    merchantAddress = await merchant.getChangeAddress();
    const teamAddress = await team.getChangeAddress();
    token = tusdm(paymentKeyHash(teamAddress));

    // The account, with 100 tUSDM in it.
    const created = await buildCreateAccount(builder, {
      payer: await builder.readPayer(ownerAddress),
      applyDelayMs: 0,
      minPeriodMs: PERIOD_MS,
      maxPermissions: 3,
    });
    instance = created.instance;
    await signAndSubmit(created.launch, [owner]);
    await submit(created.mint, [owner], [instance.wallet.address, ownerAddress]);
    await waitForTx(provider, created.launch.txHash, instance.settings.address, 120_000);
    const minted = await buildMintTusdm(builder, {
      payer: await builder.readPayer(teamAddress),
      recipients: [{ address: ownerAddress, quantity: 500n * ONE_TUSDM }],
    });
    await submit(minted, [team], [ownerAddress]);
    const tokens = { [token.unit]: 100n * ONE_TUSDM };
    await submit(
      await buildDeposit(builder, {
        state: await readState(),
        payer: await builder.readPayer(ownerAddress),
        deposit: { lovelace: await lovelaceToDeposit(builder, await readState(), tokens), ...tokens },
      }),
      [owner],
      [instance.wallet.address, ownerAddress],
    );

    // Merchant B's plan, and B made a member.
    const puller = paymentKeyHash(merchantAddress);
    let state = await readState();
    await submit(
      await buildAddPermission(builder, {
        state,
        payer: await builder.readPayer(ownerAddress),
        permission: { ...sold(), puller, start: state.now + START_IN_MS },
      }),
      [owner],
      [instance.wallet.address, ownerAddress],
    );
    state = await readState();
    const proposed = await buildProposeMembers(builder, {
      state,
      payer: await builder.readPayer(ownerAddress),
      members: membersWith(state, puller),
      ttlMs: PROPOSE_TTL_MS,
    });
    await submit(proposed, [owner], [instance.settings.address, ownerAddress]);
    await waitUntil(provider, proposed.applyAfter);
    await submit(
      await buildApplyMembers(builder, {
        state: await readState(),
        payer: await builder.readPayer(ownerAddress),
      }),
      [owner],
      [instance.settings.address, ownerAddress],
    );
    expect((await readState()).permissions[0]!.pullerIsMember).toBe(true);
  }, 300_000);

  it("charges the current period once; a second run in the same period does nothing", async () => {
    const period = await untilFreshPeriod();
    const before = await balance();

    const first = await collect(collectorNamed("first"));
    expect(first, said.join("\n")).toMatchObject({ kind: "charged", period, amount: PLAN_AMOUNT });
    expect(await balance()).toBe(before - PLAN_AMOUNT);

    const second = await collect(collectorNamed("second"));
    expect(second, said.join("\n")).toMatchObject({
      kind: "wait",
      reason: "alreadyCharged",
      nextPeriod: period + 1,
    });
    expect(exitCodeOf(second)).toBe(0);
    expect(await balance()).toBe(before - PLAN_AMOUNT);
  }, 180_000);

  it("two runs at once: one charges the period, the other sees that another transaction did", async () => {
    const period = await untilFreshPeriod();
    const before = await balance();

    const outcomes: CollectOutcome[] = await Promise.all([
      collect(collectorNamed("left")),
      collect(collectorNamed("right")),
    ]);
    const kinds = outcomes.map((outcome) => outcome.kind).sort();
    // What the losing run was told by the node, for the record.
    console.log(said.filter((line) => /left|right/.test(line.slice(0, 6))).join("\n"));
    expect(kinds, said.join("\n")).toEqual(["charged", "chargedElsewhere"]);
    for (const outcome of outcomes) {
      expect(outcome).toMatchObject({ period });
      expect(exitCodeOf(outcome)).toBe(0);
    }
    // Charged once.
    expect(await balance()).toBe(before - PLAN_AMOUNT);
    expect((await readState()).permissions[0]!.lastPeriod).toBe(period);
  }, 240_000);
});
