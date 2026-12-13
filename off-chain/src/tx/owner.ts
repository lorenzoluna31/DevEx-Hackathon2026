import {
  type Data,
  deserializeAddress,
  guard,
  minCoin,
  type TxBuilder,
} from "@meshsdk/core";
import {
  walletDepositParts,
  walletSpendParts as libraryWalletSpendParts,
} from "@contracts-library/meshjs";

import {
  addPermissionRedeemer,
  type AssetId,
  assertPaymentAddress,
  isAssetNameHex,
  isHash28Hex,
  NEVER_CHARGED,
  type Permission,
  permissionToData,
  type PlutusJson,
  plutusJsonToData,
  revokeRedeemer,
  unitOf,
  withLastPeriod,
} from "../codec.js";
import { OneSignError } from "../errors.js";
import type { AccountState, PermissionState } from "../state.js";
import { MAX_BACKDATING_MS, slotStart } from "../time.js";
import { addValue, assetsOf, quantityOf, subtractValue, type Value } from "../value.js";
import {
  buildUnsigned,
  networkIdOf,
  type Payer,
  requireMinAda,
  type UnsignedTx,
  walletDatumOf,
  walletOutput,
  walletSpendParts,
} from "./common.js";

// The transactions only the owner can make: deposit, add a permission, revoke
// one, and pay a third party. Every one needs the owner's signature, which
// `owner_deposit` and `pull_permissions` check on chain.
//
// This module has no Node-only dependencies.

/** The permission list as it stands, ready to be written back unchanged. */
function currentPermissions(state: AccountState): Data[] {
  return state.permissionsJson.map(plutusJsonToData);
}

/**
 * The permission list with every entry's `lastPeriod` set to
 * `Number.MAX_SAFE_INTEGER` (the maximum 9-byte CBOR integer), used to
 * compute the worst-case min-ADA so future charges never fail at period 24+.
 */
export function maxPeriodPermissionsData(
  permissionsJson: readonly PlutusJson[],
  extraPermission?: Permission,
): Data[] {
  const maxed = permissionsJson.map((entry) =>
    plutusJsonToData(withLastPeriod(entry, Number.MAX_SAFE_INTEGER)),
  );
  if (extraPermission !== undefined) {
    maxed.push(
      permissionToData({ ...extraPermission, lastPeriod: Number.MAX_SAFE_INTEGER }),
    );
  }
  return maxed;
}

// ----------------------------------------------------------------- deposit

export type DepositInput = {
  state: AccountState;
  /** The owner: pays the fee and provides what is deposited. */
  payer: Payer;
  /** What to add to the wallet, by unit (`lovelace` for ADA). */
  deposit: Value;
};

/**
 * Build a deposit into the wallet, through the library's `walletDepositParts`
 * and the wallet's only depositor, `owner_deposit`, which requires the
 * owner's signature. A deposit can only add value, and leaves the permissions
 * as they are.
 */
export async function buildDeposit(
  builder: TxBuilder,
  input: DepositInput,
): Promise<UnsignedTx> {
  const { state } = input;
  const { instance } = state;
  if (Object.values(input.deposit).some((quantity) => quantity < 0n)) {
    throw new OneSignError("INVALID_ARGUMENT", "A deposit cannot be negative");
  }
  const parts = [
    // The library's parts invoke `owner_deposit`; the signature it asks for
    // is not theirs to know.
    guard.pubKey({ keyHash: instance.params.owner }),
    walletDepositParts({
      script: instance.wallet.script,
      walletUtxo: state.walletUtxo,
      datum: walletDatumOf(state, currentPermissions(state)),
      deposit: assetsOf(input.deposit),
      depositorScripts: [instance.ownerDeposit.script],
    }),
  ];
  return buildUnsigned(builder, parts, input.payer);
}

/**
 * The ADA (lovelace) the wallet needs to hold `count` permissions: the minimum
 * of its UTxO with a datum of that size. Each permission is counted at the
 * largest it can be.
 *
 * The minimum also grows with every token the UTxO holds, so it is worked out
 * for `value`: by default what the wallet holds now. For what a deposit has to
 * bring, which depends on the tokens it brings too, see `lovelaceToDeposit`.
 */
export async function lovelaceForPermissions(
  builder: TxBuilder,
  state: AccountState,
  count: number = state.instance.params.maxPermissions,
  value: Value = state.value,
): Promise<bigint> {
  const largest = permissionToData({
    puller: state.instance.params.owner,
    // A base address: payment and stake credentials.
    payee: builder.scriptAddress(state.instance.wallet.script, {
      type: "KEY",
      value: state.instance.params.owner,
    }),
    asset: { policyId: state.instance.wallet.scriptHash, assetName: "00".repeat(32) },
    amount: 2n ** 63n,
    periodMs: Number.MAX_SAFE_INTEGER,
    start: Number.MAX_SAFE_INTEGER,
    end: Number.MAX_SAFE_INTEGER,
    lastPeriod: Number.MAX_SAFE_INTEGER,
  });
  const datum = walletDatumOf(
    state,
    Array.from({ length: count }, () => largest),
  );
  const { params } = await builder.chain();
  return minCoin(walletOutput(state, value, datum), params);
}

/**
 * The ADA (lovelace) to add to a deposit of `deposit`, so that the wallet can
 * hold `count` permissions once the deposit is in: 0 when it will hold enough
 * anyway. Deposit it before adding permissions, since a spend cannot add ADA
 * to the wallet.
 *
 * What the deposit brings is counted, not only what the wallet holds now: a
 * token the wallet does not hold yet makes its UTxO larger by a policy id, a
 * name and a quantity, and more of a token it holds can make that quantity
 * take more bytes. Any ADA in `deposit` counts towards what is needed.
 *
 * @throws OneSignError INVALID_ARGUMENT for a negative quantity
 */
export async function lovelaceToDeposit(
  builder: TxBuilder,
  state: AccountState,
  deposit: Value = {},
  count: number = state.instance.params.maxPermissions,
): Promise<bigint> {
  const after = addValue(state.value, deposit);
  const needed = await lovelaceForPermissions(builder, state, count, after);
  const held = quantityOf(after, "lovelace");
  return needed > held ? needed - held : 0n;
}

// ---------------------------------------------------------- add permission

/** A permission to add: what the user agrees to. */
export type NewPermission = {
  /** Who may charge: the merchant's payment key hash, in hex. */
  puller: string;
  /** Where the money goes: a bech32 address. */
  payee: string;
  /** Which token. */
  asset: AssetId;
  /** How much per period, in base units of `asset`. */
  amount: bigint;
  /** Length of a period, in ms. */
  periodMs: number;
  /** Start of period 0, POSIX ms. Default: the slot the state was read in. */
  start?: number;
  /** The first instant the permission no longer holds, POSIX ms. */
  end?: number | null;
};

export type AddPermissionInput = {
  state: AccountState;
  /** The owner: pays the fee. */
  payer: Payer;
  permission: NewPermission;
  /** How long the transaction stays valid, in ms. Default: 3 minutes. */
  ttlMs?: number;
};

export type AddPermissionTx = UnsignedTx & {
  /** The permission as it is written to the wallet. */
  permission: Permission;
  /** Its position in the list. */
  index: number;
  /** Upper bound of the validity range, POSIX ms. */
  validUntil: number;
};

/** How long an `AddPermission` stays valid when the caller does not say. */
export const DEFAULT_ADD_TTL_MS = 180_000;

/**
 * Refuse, with a reason, a permission that `pull_permissions` would reject
 * (`AddPermission`, rules 3 and 4).
 */
function checkNewPermission(
  state: AccountState,
  permission: Permission,
  validUntil: number,
  networkId: 0 | 1,
): void {
  const { instance } = state;
  const reject = (message: string): never => {
    throw new OneSignError("INVALID_PERMISSION", message);
  };
  if (!isHash28Hex(permission.puller)) {
    reject("The puller must be a 28-byte key hash in lower-case hex");
  }
  assertPaymentAddress(permission.payee, networkId, "The payee", "INVALID_PERMISSION");
  if (!isHash28Hex(permission.asset.policyId)) {
    reject("The asset policyId must be a 28-byte hash in lower-case hex");
  }
  if (!isAssetNameHex(permission.asset.assetName)) {
    reject("The assetName must be 0 to 32 bytes in lower-case hex");
  }
  if (permission.amount <= 0n) reject("The amount must be positive");
  if (!Number.isSafeInteger(permission.periodMs) || !Number.isSafeInteger(permission.start)) {
    reject("The period and the start must be whole numbers of milliseconds");
  }
  if (permission.end !== null && !Number.isSafeInteger(permission.end)) {
    reject("The end time must be a whole number of milliseconds");
  }
  if (permission.periodMs < instance.params.minPeriodMs) {
    reject(`The period must be at least ${instance.params.minPeriodMs} ms`);
  }
  if (permission.start < validUntil - MAX_BACKDATING_MS) {
    reject(
      "The permission starts more than 10 minutes before the transaction " +
        "stops being valid: start it later, or shorten the validity",
    );
  }
  if (permission.end !== null && permission.end <= permission.start) {
    reject("The permission must end after it starts");
  }
  if (unitOf(permission.asset) === instance.wallet.unit) {
    reject("The wallet's own NFT cannot be the asset of a permission");
  }
  if (deserializeAddress(permission.payee).scriptHash === instance.wallet.scriptHash) {
    reject("The wallet itself cannot be the payee");
  }
  requireKeyCredential(permission.payee, "The payee");
  if (state.permissions.some((other) => other.puller === permission.puller)) {
    reject("This puller already has a permission: revoke it first");
  }
  if (state.permissions.length >= instance.params.maxPermissions) {
    reject(`The wallet already holds ${instance.params.maxPermissions} permissions`);
  }
}

/**
 * Build the transaction that adds one permission to the wallet
 * (`AddPermission`). No value moves; the permission is appended to the list.
 *
 * The merchant can charge only once it is also in the wallet's `members`: see
 * `buildProposeMembers` and `buildApplyMembers`.
 *
 * @throws OneSignError INVALID_PERMISSION for a permission the script would
 *   reject; RECIPIENT_IS_SCRIPT for a payee whose payment credential is a
 *   script, which the script accepts but where a charge could be lost;
 *   INSUFFICIENT_WALLET_ADA when the larger datum needs ADA the wallet
 *   does not hold
 */
export async function buildAddPermission(
  builder: TxBuilder,
  input: AddPermissionInput,
): Promise<AddPermissionTx> {
  const { state } = input;
  // A bound at a slot start is the value the script reads.
  const now = slotStart(builder, state.now);
  const validUntil = slotStart(builder, now + (input.ttlMs ?? DEFAULT_ADD_TTL_MS));
  const permission: Permission = {
    puller: input.permission.puller,
    payee: input.permission.payee,
    asset: input.permission.asset,
    amount: input.permission.amount,
    periodMs: input.permission.periodMs,
    start: input.permission.start ?? now,
    end: input.permission.end ?? null,
    lastPeriod: NEVER_CHARGED,
  };
  checkNewPermission(state, permission, validUntil, networkIdOf(builder));

  const worstCaseDatum = walletDatumOf(
    state,
    maxPeriodPermissionsData(state.permissionsJson, permission),
  );
  await requireMinAda(builder, walletOutput(state, state.value, worstCaseDatum), state.value);

  const permissions = [...currentPermissions(state), permissionToData(permission)];
  const continuation = walletOutput(state, state.value, walletDatumOf(state, permissions));

  const parts = walletSpendParts(state, {
    redeemer: addPermissionRedeemer(),
    signer: state.instance.params.owner,
    continuation,
    // `start ≥ upper − 10 min`: the script needs a finite upper bound.
    validUntil,
  });
  const tx = await buildUnsigned(builder, parts, input.payer);
  return { ...tx, permission, index: state.permissions.length, validUntil };
}

// ------------------------------------------------------------------ revoke

/** The permission of `puller`, or a refusal that says there is none. */
export function permissionOf(state: AccountState, puller: string): PermissionState {
  const permission = state.permissions.find((p) => p.puller === puller);
  if (permission === undefined) {
    throw new OneSignError(
      "NO_PERMISSION",
      `The wallet holds no permission for the puller ${puller}`,
      { puller },
    );
  }
  return permission;
}

export type RevokeInput =
  | {
      state: AccountState;
      /** The owner: pays the fee. */
      payer: Payer;
      /** Whose permission to remove: the merchant's payment key hash. */
      puller: string;
    }
  | {
      state: AccountState;
      /** The owner: pays the fee. */
      payer: Payer;
      /** Position in the permission list (allows revoking unreadable entries). */
      index: number;
    };

export type RevokeTx = UnsignedTx & {
  /** The permission that was removed (undefined when revoking an unreadable entry by index). */
  permission: PermissionState;
};

/**
 * Build the transaction that removes a merchant's permission (`Revoke`). No
 * value moves, and it takes effect at once: the merchant's next charge fails.
 *
 * The merchant stays in the wallet's `members` until a proposal without it is
 * applied (`buildProposeMembers`); without a permission, being a member lets
 * it charge nothing.
 */
export async function buildRevoke(
  builder: TxBuilder,
  input: RevokeInput,
): Promise<RevokeTx> {
  const { state } = input;
  let index: number;
  let permission: PermissionState | undefined;
  if ("index" in input) {
    if (!Number.isInteger(input.index) || input.index < 0 || input.index >= state.permissionsJson.length) {
      throw new OneSignError(
        "NO_PERMISSION",
        `The wallet holds no permission at index ${input.index}`,
        { index: input.index },
      );
    }
    index = input.index;
    permission = state.permissions.find((p) => p.index === index);
  } else {
    permission = permissionOf(state, input.puller);
    index = permission.index;
  }
  const permissions = currentPermissions(state).filter((_, i) => i !== index);
  const parts = walletSpendParts(state, {
    redeemer: revokeRedeemer(index),
    signer: state.instance.params.owner,
    continuation: walletOutput(state, state.value, walletDatumOf(state, permissions)),
  });
  const tx = await buildUnsigned(builder, parts, input.payer);
  return { ...tx, permission: permission as PermissionState };
}

// --------------------------------------------------------------- owner pay

/**
 * Refuse an address whose payment credential is a script. What is sent there
 * as a plain output is spent only as that script allows: a Smart Wallet
 * spends nothing that lacks its NFT, so a transfer to one is lost for good
 * (`docs/audit.md`, OS-01). Key addresses pass, with or without a stake part.
 *
 * @throws OneSignError RECIPIENT_IS_SCRIPT
 */
export function requireKeyCredential(address: string, what: string): void {
  // A reward address has no payment credential: no output can go there, and
  // the build says so.
  if (address.startsWith("stake")) return;
  let scriptHash: string | undefined;
  try {
    scriptHash = deserializeAddress(address).scriptHash;
  } catch {
    // Not an address this check can read: the build refuses it.
    return;
  }
  if (scriptHash) {
    throw new OneSignError(
      "RECIPIENT_IS_SCRIPT",
      `${what} is a script address: a plain transfer to it can be lost for good, ` +
        "as one to a Smart Wallet is. Funds enter a OneSign wallet through a deposit only",
      { address, scriptHash },
    );
  }
}

export type OwnerPayInput = {
  state: AccountState;
  /** The owner: pays the fee. */
  payer: Payer;
  /** Who is paid: a bech32 address. */
  recipient: string;
  /** What leaves the wallet, by unit (`lovelace` for ADA). */
  amount: Value;
};

/**
 * Build a payment from the wallet to a third party, signed by the owner. It
 * uses the library's `walletSpendParts` unchanged: the redeemer that builder
 * sends to every spender, `Constr 0 []`, is our `OwnerSpend`, which lets value
 * move and leaves the permissions as they are.
 *
 * When the payment holds no ADA, the ADA its output needs comes from the
 * payer, not from the wallet.
 *
 * @throws OneSignError RECIPIENT_IS_SCRIPT for a recipient whose payment
 *   credential is a script (`requireKeyCredential`)
 */
export async function buildOwnerPay(
  builder: TxBuilder,
  input: OwnerPayInput,
): Promise<UnsignedTx> {
  const { state } = input;
  const { instance } = state;
  if (instance.wallet.unit in input.amount) {
    throw new OneSignError("INVALID_ARGUMENT", "The wallet's own NFT cannot be paid out");
  }
  requireKeyCredential(input.recipient, "The recipient");
  const remaining = subtractValue(state.value, input.amount);
  const worstCaseDatum = walletDatumOf(
    state,
    maxPeriodPermissionsData(state.permissionsJson),
  );
  await requireMinAda(
    builder,
    walletOutput(state, remaining, worstCaseDatum),
    remaining,
  );
  const datum = walletDatumOf(state, currentPermissions(state));

  const parts = libraryWalletSpendParts({
    script: instance.wallet.script,
    walletUtxo: state.walletUtxo,
    settingsUtxo: state.settingsUtxo,
    datum,
    payoutAddress: input.recipient,
    payoutAmount: assetsOf(input.amount),
    changeAmount: assetsOf(remaining),
    signers: [instance.params.owner],
    spenderScripts: [instance.pullPermissions.script],
  });
  return buildUnsigned(builder, parts, input.payer);
}
