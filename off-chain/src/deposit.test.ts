import { pubKeyAddress, serializeAddressObj, type TxBuilder } from "@meshsdk/core";
import { beforeAll, describe, expect, it } from "vitest";

import {
  type AccountState,
  addValue,
  buildAddPermission,
  buildCreateAccount,
  buildDeposit,
  buildMintTusdm,
  decodeAccountState,
  hasBundledBlueprint,
  lovelaceForPermissions,
  lovelaceToDeposit,
  type NewPermission,
  ONE_TUSDM,
  paymentKeyHash,
  type Tusdm,
  tusdm,
  type UnsignedTx,
  type Value,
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

// The ADA a deposit has to bring so that the wallet can hold a full list of
// permissions (`lovelaceToDeposit`, which `just deposit` uses). A wallet spend
// cannot add ADA, so what the deposit leaves short stays short: the last
// permission of the list is then refused.
//
// No network is used: the accounts live on the in-memory chain of
// ./testing/offline.ts, and the builder runs every script.

const MAX_PERMISSIONS = 3;

/**
 * A permission as large as one can be when it is added: a payee with a stake
 * credential, a token with a 32-byte name, an end, and an amount and times of
 * 8 bytes. `n` tells the pullers apart.
 */
const largestPermission = (n: number): NewPermission => ({
  puller: n.toString(16).padStart(2, "0").repeat(28),
  payee: serializeAddressObj(pubKeyAddress("aa".repeat(28), "bb".repeat(28)), 0),
  asset: { policyId: "cc".repeat(28), assetName: "dd".repeat(32) },
  amount: 2n ** 63n,
  periodMs: Number.MAX_SAFE_INTEGER,
  end: Number.MAX_SAFE_INTEGER,
});

describe.runIf(hasBundledBlueprint())("the ADA a deposit brings for a full list", () => {
  let builder: TxBuilder;
  let team: Actor;
  let token: Tusdm;
  /** What a byte of a UTxO costs, in lovelace. */
  let perByte: bigint;

  /** An account on the in-memory chain, and its owner. */
  type Account = {
    owner: Actor;
    /** The account as it stands. */
    state(): AccountState;
    /** Take a transaction of the owner's as landed: the wallet is the one it made. */
    land(tx: UnsignedTx): void;
  };

  /** A new account, as minted, whose owner holds 10,000 tUSDM. */
  async function newAccount(): Promise<Account> {
    const owner = await newActor();
    const created = await buildCreateAccount(builder, {
      payer: payerOf(owner),
      applyDelayMs: 60_000,
      minPeriodMs: 60_000,
      maxPermissions: MAX_PERMISSIONS,
    });
    settle(created.launch, owner);
    settle(created.mint, owner);
    const minted = await buildMintTusdm(builder, {
      payer: payerOf(team),
      recipients: [{ address: owner.address, quantity: 10_000n * ONE_TUSDM }],
    });
    settle(minted, team, owner);

    const settingsUtxo = madeUtxo(created.launch, "settings");
    let walletUtxo = madeUtxo(created.mint, "wallet");
    return {
      owner,
      state: () =>
        decodeAccountState(created.instance, { walletUtxo, settingsUtxo, now: T0 }, builder),
      land(tx) {
        settle(tx, owner);
        walletUtxo = madeUtxo(tx, "wallet");
      },
    };
  }

  const deposit = async (account: Account, value: Value): Promise<void> =>
    account.land(
      await buildDeposit(builder, {
        state: account.state(),
        payer: payerOf(account.owner),
        deposit: value,
      }),
    );

  /** Add permissions at their largest until the list is full. */
  async function fillTheList(account: Account): Promise<void> {
    for (let n = 1; n <= MAX_PERMISSIONS; n++) {
      account.land(
        await buildAddPermission(builder, {
          state: account.state(),
          payer: payerOf(account.owner),
          permission: largestPermission(n),
        }),
      );
    }
  }

  beforeAll(async () => {
    builder = offlineBuilder();
    team = await newActor();
    token = tusdm(paymentKeyHash(team.address));
    perByte = BigInt((await builder.chain()).params.coinsPerUtxoSize);
  });

  it("counts a token the wallet does not hold yet", async () => {
    const account = await newAccount();
    const before = account.state();
    expect(before.tokens).toEqual({});
    const tokens = { [token.unit]: 100n * ONE_TUSDM };

    // What a full list needs with what the wallet holds now, which is no
    // token at all...
    const withoutTheToken = (await lovelaceForPermissions(builder, before)) - before.lovelace;
    // ...and with the token of this deposit in it. The token adds its policy
    // id, its name and its quantity to the wallet's UTxO: 42 bytes.
    const ada = await lovelaceToDeposit(builder, before, tokens);
    expect(ada - withoutTheToken).toBe(42n * perByte);

    await deposit(account, { lovelace: ada, ...tokens });
    await fillTheList(account);

    const full = account.state();
    expect(full.permissions).toHaveLength(MAX_PERMISSIONS);
    expect(full.tokens).toEqual(tokens);
    // The wallet holds what its full list needs, to the lovelace.
    expect(full.lovelace).toBe(before.lovelace + ada);
    expect(full.lovelace).toBe(await lovelaceForPermissions(builder, full));
  });

  it("would leave the list one permission short without counting that token", async () => {
    // The control of the test above: the same deposit, with the ADA worked out
    // before the token is in, as `just deposit` did it at first.
    const account = await newAccount();
    const before = account.state();
    const withoutTheToken = (await lovelaceForPermissions(builder, before)) - before.lovelace;

    await deposit(account, { lovelace: withoutTheToken, [token.unit]: 100n * ONE_TUSDM });
    await expect(fillTheList(account)).rejects.toMatchObject({
      code: "INSUFFICIENT_WALLET_ADA",
    });
    expect(account.state().permissions).toHaveLength(MAX_PERMISSIONS - 1);
  });

  it("counts the bytes a larger quantity of a token it holds takes", async () => {
    const account = await newAccount();
    const first = { [token.unit]: 100n * ONE_TUSDM };
    await deposit(account, {
      lovelace: await lovelaceToDeposit(builder, account.state(), first),
      ...first,
    });
    const held = account.state();

    // The wallet holds what a full list needs: a deposit that makes its UTxO
    // no larger has to bring no ADA.
    expect(await lovelaceToDeposit(builder, held)).toBe(0n);
    expect(await lovelaceToDeposit(builder, held, { [token.unit]: ONE_TUSDM })).toBe(0n);

    // 5,100 tUSDM is past 2^32 base units: the quantity takes 8 bytes, not 4.
    const more = { [token.unit]: 5_000n * ONE_TUSDM };
    expect(await lovelaceToDeposit(builder, held, more)).toBe(4n * perByte);
    // ADA the deposit brings anyway counts towards it.
    expect(await lovelaceToDeposit(builder, held, { ...more, lovelace: 1_000n })).toBe(
      4n * perByte - 1_000n,
    );
    expect(await lovelaceToDeposit(builder, held, { ...more, lovelace: 5_000_000n })).toBe(0n);

    // With that ADA, the larger deposit leaves the wallet at what it needs.
    await deposit(account, { lovelace: 4n * perByte, ...more });
    const after = account.state();
    expect(after.tokens).toEqual({ [token.unit]: 5_100n * ONE_TUSDM });
    expect(after.lovelace).toBe(await lovelaceForPermissions(builder, after));
  });

  it("refuses a deposit with a negative quantity", async () => {
    const account = await newAccount();
    await expect(
      lovelaceToDeposit(builder, account.state(), { [token.unit]: -1n }),
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
  });
});

describe("addValue", () => {
  it("adds quantities by unit, and leaves both values as they were", () => {
    const held: Value = { lovelace: 5n, aa: 1n };
    const added: Value = { lovelace: 2n, bb: 3n, cc: 0n };
    expect(addValue(held, added)).toEqual({ lovelace: 7n, aa: 1n, bb: 3n });
    expect(held).toEqual({ lovelace: 5n, aa: 1n });
    expect(added).toEqual({ lovelace: 2n, bb: 3n, cc: 0n });
  });

  it("refuses a negative quantity", () => {
    expect(() => addValue({ lovelace: 5n }, { lovelace: -1n })).toThrowError(
      expect.objectContaining({ code: "INVALID_ARGUMENT" }),
    );
  });
});
