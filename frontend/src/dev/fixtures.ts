import {
  pubKeyAddress,
  scriptAddress,
  serializeAddressObj,
  serializeRewardAddress,
  type UTxO,
} from "@meshsdk/core";
import {
  settingsDatumToData,
  walletConfigToData,
  walletDatumToData,
} from "@contracts-library/meshjs";

import type { AccountInstance } from "@off-chain/account.js";
import {
  type AssetId,
  outputReferenceToData,
  type Permission,
  permissionsToData,
  toCbor,
} from "@off-chain/codec.js";
import { type AccountSnapshot, decodeAccountState } from "@off-chain/state.js";

import { TUSDM } from "@/config/network";
import { PLANS } from "@/config/plans";
import type { RawTxEnd, RawTxUtxos, WalletIdentity } from "@/lib/history";
import { networkClock, toAccountView, tusdmToken } from "@/lib/onesign";
import type { AccountView, ConnectedWallet, HistoryEntry, TokenInfo } from "@/types";

// Sample data, for designing and for testing only.
//
// Nothing here is real money or a real account. It is used by the unit tests
// and by the `/playground` page, which exists in development builds alone; no
// view of the app imports this file. The values are made with the same
// encoders the chain's data is read with, so a fixture has the exact shape of
// what a provider returns.

const hash28 = (byte: string) => byte.repeat(28);
const hash32 = (byte: string) => byte.repeat(32);

/** The owner of the sample account, and a merchant that has no demo plan. */
export const OWNER = hash28("a1");
export const MERCHANT_X = hash28("c3");
export const STRANGER = hash28("d9");

const [planB, planC] = PLANS;
if (planB === undefined || planC === undefined) throw new Error("The demo has two plans");

/** The merchants of the two demo plans: their names show up in the samples. */
export const MERCHANT_B = planB.merchantKeyHash;
export const MERCHANT_C = planC.merchantKeyHash;

const PULL_PERMISSIONS_HASH = hash28("b2");
const OWNER_DEPOSIT_HASH = hash28("f6");
const WALLET_HASH = hash28("e5");
const SETTINGS_HASH = hash28("5e");
const WALLET_TOKEN_NAME = "4f6e655369676e"; // "OneSign"
const SETTINGS_TOKEN_NAME = "73657474696e6773"; // "settings"

/**
 * The sample's test dollars: tUSDM as deployed on preprod. Only the tokens the
 * network configuration names are money (OS-03), so the sample uses that one.
 */
export const SAMPLE_TUSDM: AssetId = { policyId: TUSDM.policyId, assetName: TUSDM.assetName };
export const SAMPLE_TUSDM_UNIT = SAMPLE_TUSDM.policyId + SAMPLE_TUSDM.assetName;
export const SAMPLE_TUSDM_TOKEN: TokenInfo = tusdmToken();
const ONE = 1_000_000n;

export const WALLET_ADDRESS = serializeAddressObj(scriptAddress(WALLET_HASH), 0);
export const SETTINGS_ADDRESS = serializeAddressObj(scriptAddress(SETTINGS_HASH), 0);
export const OWNER_ADDRESS = serializeAddressObj(pubKeyAddress(OWNER), 0);
export const MERCHANT_X_ADDRESS = serializeAddressObj(pubKeyAddress(MERCHANT_X), 0);
export const THIRD_PARTY_ADDRESS = serializeAddressObj(pubKeyAddress(hash28("77")), 0);

const noScript = { code: "", version: "V3" } as const;

/**
 * The sample account as the off-chain library describes one. Its hashes are
 * made up: nothing is derived from a validator, so no blueprint is needed.
 */
export const SAMPLE_INSTANCE: AccountInstance = {
  params: {
    owner: OWNER,
    settingsSeed: { txHash: hash32("51"), outputIndex: 0 },
    applyDelayMs: 60_000,
    walletSeed: { txHash: hash32("52"), outputIndex: 1 },
    minPeriodMs: 60_000,
    maxPermissions: 3,
  },
  networkId: 0,
  settings: {
    script: noScript,
    policyId: SETTINGS_HASH,
    tokenName: SETTINGS_TOKEN_NAME,
    unit: SETTINGS_HASH + SETTINGS_TOKEN_NAME,
    address: SETTINGS_ADDRESS,
  },
  wallet: {
    script: noScript,
    scriptHash: WALLET_HASH,
    tokenName: WALLET_TOKEN_NAME,
    unit: WALLET_HASH + WALLET_TOKEN_NAME,
    address: WALLET_ADDRESS,
  },
  pullPermissions: {
    script: noScript,
    scriptHash: PULL_PERMISSIONS_HASH,
    rewardAddress: serializeRewardAddress(PULL_PERMISSIONS_HASH, true, 0),
  },
  ownerDeposit: {
    script: noScript,
    scriptHash: OWNER_DEPOSIT_HASH,
    rewardAddress: serializeRewardAddress(OWNER_DEPOSIT_HASH, true, 0),
  },
};

export const SAMPLE_WALLET: WalletIdentity = {
  address: WALLET_ADDRESS,
  unit: SAMPLE_INSTANCE.wallet.unit,
  networkId: 0,
  tusdm: SAMPLE_TUSDM,
};

/** A fixed instant on a slot start of preprod: 10 December 2026, 12:00 UTC. */
export const T0 = Date.UTC(2026, 11, 10, 12, 0, 0);

const MINUTE = 60_000;

/** The inline datum of a wallet UTxO that holds `permissions`, in CBOR hex. */
export function walletDatumCbor(permissions: readonly Permission[]): string {
  return toCbor(
    walletDatumToData({
      spenders: [{ scriptHash: PULL_PERMISSIONS_HASH, data: permissionsToData(permissions) }],
      depositors: [{ scriptHash: OWNER_DEPOSIT_HASH, data: 0n }],
    }),
  );
}

/** The inline datum of a Settings UTxO, in CBOR hex. */
export function settingsDatumCbor(
  members: string[],
  pending: { members: string[]; applyAfter: number } | null = null,
): string {
  return toCbor(
    settingsDatumToData({
      current: walletConfigToData({ members, threshold: 1 }),
      next: pending === null ? null : walletConfigToData({ members: pending.members, threshold: 1 }),
      nextApply: pending?.applyAfter ?? null,
    }),
  );
}

/**
 * The three permissions of the sample account at `now`, one in each state a
 * permission can be in:
 *
 * - Demo API Pro, 20 tUSDM every 5 minutes: its current period (3) is open.
 * - Demo Analytics, 10 tUSDM every 5 minutes: its current period (2) was
 *   charged, and the next one opens in 3 minutes.
 * - A merchant without a plan, 5 tUSDM every hour: it starts in 2 minutes and
 *   is not a member of the wallet yet.
 */
export function samplePermissions(now: number): Permission[] {
  const t = Math.floor(now / 1000) * 1000;
  const asset = SAMPLE_TUSDM;
  return [
    {
      puller: MERCHANT_B,
      payee: planB!.payee,
      asset,
      amount: 20n * ONE,
      periodMs: 5 * MINUTE,
      start: t - 17 * MINUTE,
      end: null,
      lastPeriod: 2,
    },
    {
      puller: MERCHANT_C,
      payee: planC!.payee,
      asset,
      amount: 10n * ONE,
      periodMs: 5 * MINUTE,
      start: t - 12 * MINUTE,
      end: null,
      lastPeriod: 2,
    },
    {
      puller: MERCHANT_X,
      payee: MERCHANT_X_ADDRESS,
      asset,
      amount: 5n * ONE,
      periodMs: 60 * MINUTE,
      start: t + 2 * MINUTE,
      end: t + 7 * 24 * 60 * MINUTE,
      lastPeriod: -1,
    },
  ];
}

const utxo = (txHash: string, address: string, value: Record<string, bigint>, datum: string): UTxO => ({
  input: { txHash, outputIndex: 0 },
  output: {
    address,
    amount: Object.entries(value).map(([unit, quantity]) => ({ unit, quantity: quantity.toString() })),
    plutusData: datum,
  },
});

/** The transaction that made the sample wallet's UTxO. */
export const SAMPLE_LAST_TX = hash32("1a");

/**
 * The sample account's two UTxOs, as a provider returns them: 70 tUSDM and
 * 4.51257 ADA, the three sample permissions, and a pending change of members
 * that adds the third merchant in 45 seconds.
 */
export function sampleSnapshot(now: number): AccountSnapshot {
  const members = [OWNER, MERCHANT_B, MERCHANT_C];
  return {
    now,
    walletUtxo: utxo(
      SAMPLE_LAST_TX,
      WALLET_ADDRESS,
      {
        lovelace: 4_512_570n,
        [SAMPLE_TUSDM_UNIT]: 70n * ONE,
        [SAMPLE_INSTANCE.wallet.unit]: 1n,
      },
      walletDatumCbor(samplePermissions(now)),
    ),
    settingsUtxo: utxo(
      hash32("1b"),
      SETTINGS_ADDRESS,
      { lovelace: 2_000_000n, [SAMPLE_INSTANCE.settings.unit]: 1n },
      settingsDatumCbor(members, {
        members: [...members, MERCHANT_X],
        applyAfter: Math.floor(now / 1000) * 1000 + 45_000,
      }),
    ),
  };
}

/** The sample account as the views take it, read at `now`. */
export function sampleAccount(now: number): AccountView {
  const state = decodeAccountState(SAMPLE_INSTANCE, sampleSnapshot(now), networkClock());
  return toAccountView(state, SAMPLE_TUSDM);
}

/** An account that was just created: no tokens and no permissions. */
export function emptyAccount(now: number): AccountView {
  const snapshot = sampleSnapshot(now);
  const state = decodeAccountState(
    SAMPLE_INSTANCE,
    {
      now,
      walletUtxo: utxo(
        hash32("2a"),
        WALLET_ADDRESS,
        { lovelace: 1_500_000n, [SAMPLE_INSTANCE.wallet.unit]: 1n },
        walletDatumCbor([]),
      ),
      settingsUtxo: {
        ...snapshot.settingsUtxo,
        output: { ...snapshot.settingsUtxo.output, plutusData: settingsDatumCbor([OWNER]) },
      },
    },
    networkClock(),
  );
  return toAccountView(state, SAMPLE_TUSDM);
}

const tusdm = (quantity: bigint) => ({ token: SAMPLE_TUSDM_TOKEN, quantity });
const ada = (quantity: bigint) => ({
  token: { unit: "lovelace", symbol: "tADA", decimals: 6, kind: "ada" as const },
  quantity,
});

/**
 * The sample account's history at `now`, latest first: created, funded with
 * 150 tUSDM, subscribed to both plans, charged by both (Demo API Pro missed
 * its period 1), and one payment of 10 tUSDM to a third party. It adds up to
 * the 70 tUSDM of `sampleAccount`.
 */
export function sampleHistory(now: number): HistoryEntry[] {
  const [b, c] = samplePermissions(now);
  const entry = (
    seed: string,
    time: number,
    rest: Partial<HistoryEntry> & Pick<HistoryEntry, "kind">,
  ): HistoryEntry => ({
    txHash: hash32(seed),
    time,
    deltas: [],
    puller: null,
    counterparty: null,
    period: null,
    ...rest,
  });
  const charge = (seed: string, permission: Permission, period: number): HistoryEntry =>
    entry(seed, permission.start + period * permission.periodMs + 9_000, {
      kind: "charge",
      deltas: [tusdm(-permission.amount)],
      puller: permission.puller,
      counterparty: permission.payee,
      period,
    });
  const entries = [
    charge("0c", c!, 2),
    charge("0b", b!, 2),
    entry("0a", b!.start + 9 * MINUTE, {
      kind: "payment",
      deltas: [tusdm(-10n * ONE)],
      counterparty: THIRD_PARTY_ADDRESS,
    }),
    charge("09", c!, 1),
    charge("08", c!, 0),
    entry("07", c!.start - 2 * MINUTE, { kind: "permissionAdded", puller: MERCHANT_C }),
    charge("06", b!, 0),
    entry("05", b!.start - 2 * MINUTE, { kind: "permissionAdded", puller: MERCHANT_B }),
    entry("04", b!.start - 6 * MINUTE, {
      kind: "deposit",
      deltas: [tusdm(150n * ONE), ada(3_012_570n)],
    }),
    entry("03", b!.start - 9 * MINUTE, { kind: "created", deltas: [ada(1_500_000n)] }),
  ];
  return entries.sort((first, second) => second.time - first.time);
}

/** A connected wallet, for the header and the merchant view. */
export function sampleWallet(keyHash: string = OWNER): ConnectedWallet {
  return {
    id: "sample",
    name: "Sample wallet",
    address: serializeAddressObj(pubKeyAddress(keyHash), 0),
    keyHash,
    keyHashes: [keyHash],
    lovelace: 1_234_560_000n,
    tusdm: 900n * ONE,
    ttest: 0n,
    networkId: 0,
  };
}

// --------------------------------------------------------- raw transactions

const end = (
  address: string,
  value: Record<string, bigint>,
  extra: Partial<RawTxEnd> = {},
): RawTxEnd => ({
  address,
  amount: Object.entries(value).map(([unit, quantity]) => ({ unit, quantity: quantity.toString() })),
  inline_datum: null,
  ...extra,
});

const walletEnd = (value: Record<string, bigint>, permissions: readonly Permission[]) =>
  end(
    WALLET_ADDRESS,
    { ...value, [SAMPLE_INSTANCE.wallet.unit]: 1n },
    { inline_datum: walletDatumCbor(permissions) },
  );

/** Merchant B's plan as it is added: never charged. */
export const PERMISSION_B: Permission = {
  puller: MERCHANT_B,
  payee: planB.payee,
  asset: SAMPLE_TUSDM,
  amount: 20n * ONE,
  periodMs: 5 * MINUTE,
  start: T0,
  end: null,
  lastPeriod: -1,
};

const funded = { lovelace: 4_512_570n, [SAMPLE_TUSDM_UNIT]: 100n * ONE };
const payer = end(OWNER_ADDRESS, { lovelace: 50_000_000n });
const change = end(OWNER_ADDRESS, { lovelace: 49_000_000n });
// What a valid transaction lists without spending: the Settings as a
// reference input, and the collateral.
const settingsReference = end(
  SETTINGS_ADDRESS,
  { lovelace: 2_000_000n, [SAMPLE_INSTANCE.settings.unit]: 1n },
  { reference: true },
);
const collateral = end(OWNER_ADDRESS, { lovelace: 5_000_000n }, { collateral: true });

/**
 * One transaction of each kind the history tells apart, in the shape of
 * Blockfrost's `txs/{hash}/utxos`.
 */
export const RAW_TXS = {
  created: {
    hash: hash32("c1"),
    inputs: [payer],
    outputs: [walletEnd({ lovelace: 1_500_000n }, []), change],
  },
  deposit: {
    hash: hash32("c2"),
    inputs: [walletEnd({ lovelace: 1_500_000n }, []), payer, collateral],
    outputs: [walletEnd(funded, []), change],
  },
  permissionAdded: {
    hash: hash32("c3"),
    inputs: [walletEnd(funded, []), payer, settingsReference, collateral],
    outputs: [walletEnd(funded, [PERMISSION_B]), change],
  },
  charge: {
    hash: hash32("c4"),
    inputs: [walletEnd(funded, [PERMISSION_B]), payer, settingsReference, collateral],
    outputs: [
      walletEnd({ ...funded, [SAMPLE_TUSDM_UNIT]: 80n * ONE }, [{ ...PERMISSION_B, lastPeriod: 0 }]),
      end(
        planB.payee,
        { lovelace: 1_200_000n, [SAMPLE_TUSDM_UNIT]: 20n * ONE },
        {
          inline_datum: toCbor(outputReferenceToData({ txHash: hash32("c3"), outputIndex: 0 })),
        },
      ),
      change,
    ],
  },
  payment: {
    hash: hash32("c5"),
    inputs: [walletEnd(funded, [PERMISSION_B]), payer, settingsReference, collateral],
    outputs: [
      walletEnd({ ...funded, [SAMPLE_TUSDM_UNIT]: 90n * ONE }, [PERMISSION_B]),
      end(THIRD_PARTY_ADDRESS, { lovelace: 1_200_000n, [SAMPLE_TUSDM_UNIT]: 10n * ONE }),
      change,
    ],
  },
  permissionRevoked: {
    hash: hash32("c6"),
    inputs: [walletEnd(funded, [PERMISSION_B]), payer, settingsReference, collateral],
    outputs: [walletEnd(funded, []), change],
  },
  untouched: {
    hash: hash32("c7"),
    inputs: [walletEnd(funded, [PERMISSION_B]), payer],
    outputs: [walletEnd(funded, [PERMISSION_B]), change],
  },
} satisfies Record<string, RawTxUtxos>;
