import type { TxBuilder, UTxO } from "@meshsdk/core";

import type { AccountInstance } from "../account.js";
import { type AccountState, decodeAccountState } from "../state.js";
import { buildCreateAccount } from "../tx/account.js";
import { paymentKeyHash, type UnsignedTx } from "../tx/common.js";
import { buildApplyMembers, buildProposeMembers, membersWith } from "../tx/members.js";
import {
  buildAddPermission,
  buildDeposit,
  lovelaceToDeposit,
  type NewPermission,
} from "../tx/owner.js";
import { buildMintTusdm, ONE_TUSDM, type Tusdm, tusdm } from "../tx/tusdm.js";
import {
  type Actor,
  madeUtxo,
  newActor,
  offlineBuilder,
  payerOf,
  settle,
  T0,
} from "./offline.js";

// An account on the in-memory chain of ./offline.ts with 100 tUSDM in its
// wallet and merchant B subscribed: its permission added, then B made a
// member. For the unit tests of what a merchant, or the owner, can build on
// top of it.
//
// Test support only: not exported from the package root.

export const SCENE_PERIOD_MS = 60_000;
export const SCENE_AMOUNT = 20n * ONE_TUSDM;

export type SubscribedScene = {
  builder: TxBuilder;
  owner: Actor;
  merchant: Actor;
  token: Tusdm;
  instance: AccountInstance;
  /** B's plan, as the permission was added. */
  plan: NewPermission;
  chain: { walletUtxo: UTxO; settingsUtxo: UTxO; now: number };
  state(): AccountState;
  /** Take a transaction as landed: the wallet is the one it made. */
  landWallet(tx: UnsignedTx, ...actors: Actor[]): void;
};

export async function subscribedScene(): Promise<SubscribedScene> {
  const builder = offlineBuilder();
  const [owner, merchant, team] = await Promise.all([newActor(), newActor(), newActor()]);
  const token = tusdm(paymentKeyHash(team.address));
  const created = await buildCreateAccount(builder, {
    payer: payerOf(owner),
    applyDelayMs: 0,
    minPeriodMs: SCENE_PERIOD_MS,
    maxPermissions: 3,
  });
  settle(created.launch, owner);
  settle(created.mint, owner);
  const { instance } = created;
  const chain = {
    settingsUtxo: madeUtxo(created.launch, "settings"),
    walletUtxo: madeUtxo(created.mint, "wallet"),
    now: T0,
  };
  const state = (): AccountState => decodeAccountState(instance, chain, builder);
  const landWallet = (tx: UnsignedTx, ...actors: Actor[]): void => {
    settle(tx, ...actors);
    chain.walletUtxo = madeUtxo(tx, "wallet");
  };
  const landSettings = (tx: UnsignedTx): void => {
    settle(tx, owner);
    chain.settingsUtxo = madeUtxo(tx, "settings");
  };

  const minted = await buildMintTusdm(builder, {
    payer: payerOf(team),
    recipients: [{ address: owner.address, quantity: 500n * ONE_TUSDM }],
  });
  settle(minted, team, owner);
  const tokens = { [token.unit]: 100n * ONE_TUSDM };
  landWallet(
    await buildDeposit(builder, {
      state: state(),
      payer: payerOf(owner),
      deposit: { lovelace: await lovelaceToDeposit(builder, state(), tokens), ...tokens },
    }),
    owner,
  );

  const puller = paymentKeyHash(merchant.address);
  const plan: NewPermission = {
    puller,
    payee: merchant.address,
    asset: token,
    amount: SCENE_AMOUNT,
    periodMs: SCENE_PERIOD_MS,
  };
  landWallet(
    await buildAddPermission(builder, { state: state(), payer: payerOf(owner), permission: plan }),
    owner,
  );
  const proposed = await buildProposeMembers(builder, {
    state: state(),
    payer: payerOf(owner),
    members: membersWith(state(), puller),
    ttlMs: 30_000,
  });
  landSettings(proposed);
  chain.now = Math.max(chain.now, proposed.applyAfter);
  landSettings(await buildApplyMembers(builder, { state: state(), payer: payerOf(owner) }));

  return { builder, owner, merchant, token, instance, plan, chain, state, landWallet };
}
