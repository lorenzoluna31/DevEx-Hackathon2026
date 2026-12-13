import {
  type Data,
  deserializeAddress,
  deserializeDatum,
  mConStr,
  mConStr0,
  mConStr1,
  mConStr2,
  pubKeyAddress,
  scriptAddress,
  serializeAddressObj,
  serializeData,
} from "@meshsdk/core";
import {
  addressToData,
  type SettingsDatum,
  type WalletConfig,
} from "@contracts-library/meshjs";

import { OneSignError } from "./errors.js";

// Plutus data of OneSign, both ways: the encoders of the permission list and
// of the `pull_permissions` redeemers, and the decoders of the wallet and
// Settings datums. The layouts are those of `docs/design.md`, sections 3.2 and
// 3.3, and of ContractsLibrary's `WalletDatum`, `WalletConfig` and
// `SettingsDatum`. The encoders are checked against the CBOR Aiken produces
// (see codec.test.ts and on-chain/lib/onesign/encoding.test.ak).
//
// This module has no Node-only dependencies.

// ------------------------------------------------------------------ types

/** A token, by its policy id and its asset name, both in hex. */
export type AssetId = {
  policyId: string;
  assetName: string;
};

/**
 * A standing authorisation: once per period, `puller` may move `amount` of
 * `asset` from the wallet to `payee`. Mirrors the on-chain `Permission`.
 *
 * Periods are the half-open buckets
 * `[start + p * periodMs, start + (p + 1) * periodMs)`, for `p = 0, 1, 2…`
 */
export type Permission = {
  /** Who may charge: a payment key hash, in hex. */
  puller: string;
  /** Where the money goes: a bech32 address. */
  payee: string;
  /** Which token. */
  asset: AssetId;
  /** How much per period, in base units of `asset`. */
  amount: bigint;
  /** Length of a period, in ms. */
  periodMs: number;
  /** Start of period 0, POSIX ms. */
  start: number;
  /** The first instant at which the permission no longer holds, POSIX ms. */
  end: number | null;
  /** The last period charged; `NEVER_CHARGED` if none was. */
  lastPeriod: number;
};

/** The `lastPeriod` of a permission that has never been charged. */
export const NEVER_CHARGED = -1;

/** The asset as one unit: its policy id followed by its asset name. */
export function unitOf(asset: AssetId): string {
  return asset.policyId + asset.assetName;
}

/** Whether `value` is a 28-byte hash in lower-case hex (56 hex chars). */
export function isHash28Hex(value: string): boolean {
  return /^[0-9a-f]{56}$/.test(value);
}

/** Whether `value` is a valid Cardano asset name in lower-case hex (0..32 bytes). */
export function isAssetNameHex(value: string): boolean {
  return /^([0-9a-f]{2}){0,32}$/.test(value);
}

/**
 * Verify that `address` is a Cardano payment address (base or enterprise) for
 * `networkId` and round-trips through ContractsLibrary's `addressToData`.
 * Rejects stake addresses (`stake1…`/`stake_test1…`), Byron, and cross-network addresses.
 */
export function assertPaymentAddress(
  address: string,
  networkId: 0 | 1,
  what: string,
  code: "INVALID_ARGUMENT" | "INVALID_PERMISSION" = "INVALID_ARGUMENT",
): string {
  const prefix = networkId === 1 ? "addr1" : "addr_test1";
  const message = `${what} must be a payment address (base or enterprise) for this network`;
  if (!address.startsWith(prefix)) {
    throw new OneSignError(code, message);
  }
  try {
    const parsed = deserializeAddress(address);
    // The stake part may be a key or a script whatever the payment part is.
    const stake = parsed.stakeCredentialHash || parsed.stakeScriptCredentialHash || undefined;
    const stakeIsScript = parsed.stakeScriptCredentialHash !== "";
    const obj = parsed.pubKeyHash
      ? pubKeyAddress(parsed.pubKeyHash, stake, stakeIsScript)
      : parsed.scriptHash
        ? scriptAddress(parsed.scriptHash, stake, stakeIsScript)
        : null;
    if (obj === null) {
      throw new OneSignError(code, message);
    }
    const roundTrip = serializeAddressObj(obj, networkId);
    if (roundTrip !== address) {
      throw new OneSignError(code, message);
    }
  } catch (error) {
    if (error instanceof OneSignError) throw error;
    throw new OneSignError(code, message);
  }
  return address;
}

/** The token a unit names. A policy id is 28 bytes: 56 hex characters. */
export function assetOf(unit: string): AssetId {
  return { policyId: unit.slice(0, 56), assetName: unit.slice(56) };
}

// ------------------------------------------------------------- Plutus JSON

/** Plutus data as `deserializeDatum` reads it from CBOR. */
export type PlutusJson =
  | { int: bigint | number }
  | { bytes: string }
  | { list: PlutusJson[] }
  | { map: { k: PlutusJson; v: PlutusJson }[] }
  | { constructor: bigint | number; fields: PlutusJson[] };

function malformed(what: string, expected: string): OneSignError {
  return new OneSignError("UNEXPECTED_DATUM", `${what} is not ${expected}`);
}

function asInt(json: PlutusJson | undefined, what: string): bigint {
  if (json === undefined || !("int" in json)) throw malformed(what, "an integer");
  return BigInt(json.int);
}

function asBytes(json: PlutusJson | undefined, what: string): string {
  if (json === undefined || !("bytes" in json)) throw malformed(what, "a byte string");
  return json.bytes;
}

function asList(json: PlutusJson | undefined, what: string): PlutusJson[] {
  if (json === undefined || !("list" in json)) throw malformed(what, "a list");
  return json.list;
}

function asMap(
  json: PlutusJson | undefined,
  what: string,
): { k: PlutusJson; v: PlutusJson }[] {
  if (json === undefined || !("map" in json)) throw malformed(what, "a map");
  return json.map;
}

/**
 * The fields of constructor `index`. Every JS object inherits a `constructor`
 * property, so the key is looked up as an own property.
 */
function asConstr(
  json: PlutusJson | undefined,
  index: number,
  arity: number,
  what: string,
): PlutusJson[] {
  if (
    json === undefined ||
    !Object.hasOwn(json, "constructor") ||
    !("fields" in json) ||
    Number(json.constructor) !== index ||
    json.fields.length !== arity
  ) {
    throw malformed(what, `constructor ${index} with ${arity} field(s)`);
  }
  return json.fields;
}

/** Plutus `Option`: `Constr 0 [x]` is `Some(x)`, `Constr 1 []` is `None`. */
function asOption(json: PlutusJson | undefined, what: string): PlutusJson | null {
  if (json !== undefined && Object.hasOwn(json, "constructor") && "fields" in json) {
    if (Number(json.constructor) === 0 && json.fields.length === 1) return json.fields[0]!;
    if (Number(json.constructor) === 1 && json.fields.length === 0) return null;
  }
  throw malformed(what, "an Option");
}

/** A number that JavaScript holds exactly: times, periods and indices. */
function asSafeNumber(value: bigint, what: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw malformed(what, "a safe integer");
  }
  return Number(value);
}

/**
 * Plutus data in the form the MeshJS parts take it, with nothing lost: a datum
 * read from the chain and written back this way is the same data.
 */
export function plutusJsonToData(json: PlutusJson): Data {
  if ("int" in json) return BigInt(json.int);
  if ("bytes" in json) return json.bytes;
  if ("list" in json) return json.list.map(plutusJsonToData);
  if ("map" in json) {
    return new Map(
      json.map.map(({ k, v }) => [plutusJsonToData(k), plutusJsonToData(v)]),
    );
  }
  if (Object.hasOwn(json, "constructor") && "fields" in json) {
    return mConStr(Number(json.constructor), json.fields.map(plutusJsonToData));
  }
  throw malformed("value", "Plutus data");
}

/** The CBOR of Plutus data, in hex. */
export function toCbor(data: Data): string {
  return serializeData(data, "Mesh");
}

// ------------------------------------------------------------- permissions

/**
 * A `Permission` as Plutus data: `Constr 0` with the eight fields in order.
 * `payee` is a Plutus `Address`, `asset` the two-element list `[policy, name]`
 * and `end` an `Option`.
 */
export function permissionToData(permission: Permission): Data {
  if (!isHash28Hex(permission.puller)) {
    throw new OneSignError(
      "INVALID_ARGUMENT",
      "permission puller must be a 28-byte lower-case hex hash",
    );
  }
  if (!isHash28Hex(permission.asset.policyId)) {
    throw new OneSignError(
      "INVALID_ARGUMENT",
      "permission asset policyId must be a 28-byte lower-case hex hash",
    );
  }
  if (!isAssetNameHex(permission.asset.assetName)) {
    throw new OneSignError(
      "INVALID_ARGUMENT",
      "permission asset assetName must be 0 to 32 bytes in lower-case hex",
    );
  }
  return mConStr0([
    permission.puller,
    addressToData(permission.payee),
    [permission.asset.policyId, permission.asset.assetName],
    permission.amount,
    BigInt(permission.periodMs),
    BigInt(permission.start),
    permission.end === null ? mConStr1([]) : mConStr0([BigInt(permission.end)]),
    BigInt(permission.lastPeriod),
  ]);
}

/**
 * The state of `pull_permissions`: the list of permissions. The empty state is
 * the empty list (CBOR `80`).
 */
export function permissionsToData(permissions: readonly Permission[]): Data {
  return permissions.map(permissionToData);
}

/** A `Permission` read back from Plutus data, its `payee` in bech32. */
export function permissionFromJson(json: PlutusJson, networkId: 0 | 1): Permission {
  const fields = asConstr(json, 0, 8, "permission");
  const [puller, payee, asset, amount, periodMs, start, end, lastPeriod] = fields;
  const [policyId, assetName, ...rest] = asList(asset, "permission asset");
  if (rest.length > 0) throw malformed("permission asset", "a (policy, name) pair");
  const endTime = asOption(end, "permission end");

  let payeeAddress: string;
  try {
    payeeAddress = serializeAddressObj(payee as never, networkId);
  } catch (cause) {
    throw new OneSignError("UNEXPECTED_DATUM", "permission payee is not an address", {
      cause: String(cause),
    });
  }
  const pullerHex = asBytes(puller, "permission puller");
  const policyHex = asBytes(policyId, "permission asset policy");
  const assetNameHex = asBytes(assetName, "permission asset name");
  if (!isHash28Hex(pullerHex)) {
    throw malformed("permission puller", "a 28-byte lower-case hex hash");
  }
  if (!isHash28Hex(policyHex)) {
    throw malformed("permission asset policy", "a 28-byte lower-case hex hash");
  }
  if (!isAssetNameHex(assetNameHex)) {
    throw malformed("permission asset name", "0 to 32 bytes in lower-case hex");
  }
  return {
    puller: pullerHex,
    payee: payeeAddress,
    asset: {
      policyId: policyHex,
      assetName: assetNameHex,
    },
    amount: asInt(amount, "permission amount"),
    periodMs: asSafeNumber(asInt(periodMs, "permission period"), "permission period"),
    start: asSafeNumber(asInt(start, "permission start"), "permission start"),
    end:
      endTime === null
        ? null
        : asSafeNumber(asInt(endTime, "permission end"), "permission end"),
    lastPeriod: asSafeNumber(
      asInt(lastPeriod, "permission last period"),
      "permission last period",
    ),
  };
}

/** The permissions a `pull_permissions` state holds. */
export function permissionsFromJson(json: PlutusJson, networkId: 0 | 1): Permission[] {
  return asList(json, "permission list").map((entry) =>
    permissionFromJson(entry, networkId),
  );
}

/**
 * The same permission, recorded as charged in `period`: what a `Pull` must
 * write back. Works on the data as read from the chain, so every other field
 * stays exactly as the wallet holds it.
 */
export function withLastPeriod(permission: PlutusJson, period: number): PlutusJson {
  const fields = asConstr(permission, 0, 8, "permission");
  return {
    constructor: 0,
    fields: [...fields.slice(0, 7), { int: BigInt(period) }],
  };
}

// --------------------------------------------------------------- redeemers

// The withdraw redeemer of `pull_permissions`. The order of the constructors
// is part of the interface (`docs/design.md`, section 3.3).

/** `OwnerSpend`: `Constr 0 []`, what the library's own builders send. */
export function ownerSpendRedeemer(): Data {
  return mConStr0([]);
}

/** `Pull { index }`: `Constr 1 [index]`. */
export function pullRedeemer(index: number): Data {
  return mConStr1([BigInt(index)]);
}

/** `AddPermission`: `Constr 2 []`. */
export function addPermissionRedeemer(): Data {
  return mConStr2([]);
}

/** `Revoke { index }`: `Constr 3 [index]`. */
export function revokeRedeemer(index: number): Data {
  return mConStr(3, [BigInt(index)]);
}

/**
 * An `OutputReference`: `Constr 0 [transaction id, output index]`. It is the
 * inline datum of the output that pays a charge, which ties the payment to the
 * wallet UTxO it was taken from.
 */
export function outputReferenceToData(ref: {
  txHash: string;
  outputIndex: number;
}): Data {
  return mConStr0([ref.txHash, BigInt(ref.outputIndex)]);
}

// ------------------------------------------------------------ wallet datum

/** One delegated script of a wallet datum, with its own `Data` as read. */
export type DelegateEntry = {
  scriptHash: string;
  /** The script's `Data`, as read from the chain. */
  json: PlutusJson;
  /** The same data, ready to be written back unchanged. */
  data: Data;
};

export type DecodedWalletDatum = {
  spenders: DelegateEntry[];
  depositors: DelegateEntry[];
};

function delegateEntries(json: PlutusJson | undefined, what: string): DelegateEntry[] {
  return asMap(json, what).map(({ k, v }) => {
    const scriptHash = asBytes(k, `${what} key`);
    if (!isHash28Hex(scriptHash)) {
      throw malformed(`${what} key`, "a 28-byte lower-case hex hash");
    }
    return {
      scriptHash,
      json: v,
      data: plutusJsonToData(v),
    };
  });
}

/** Decode a Smart Wallet UTxO's inline datum. */
export function decodeWalletDatum(datumCbor: string): DecodedWalletDatum {
  const json = deserializeDatum<PlutusJson>(datumCbor);
  const [spenders, depositors] = asConstr(json, 0, 2, "wallet datum");
  return {
    spenders: delegateEntries(spenders, "wallet spenders"),
    depositors: delegateEntries(depositors, "wallet depositors"),
  };
}

// ---------------------------------------------------------- settings datum

function walletConfigFromJson(json: PlutusJson, what: string): WalletConfig {
  const [members, threshold] = asConstr(json, 0, 2, what);
  return {
    members: asList(members, `${what} members`).map((m) => {
      const hex = asBytes(m, "member");
      if (!isHash28Hex(hex)) {
        throw malformed("member", "a 28-byte lower-case hex hash");
      }
      return hex;
    }),
    threshold: asSafeNumber(asInt(threshold, `${what} threshold`), `${what} threshold`),
  };
}

export type DecodedSettingsDatum = {
  /** The wallet's M-of-N floor in force. */
  current: WalletConfig;
  /** The floor that was proposed and not applied yet, if any. */
  next: WalletConfig | null;
  /** The earliest time (POSIX ms) the pending change can be applied. */
  nextApply: number | null;
  /** The datum as the library's Settings parts take it, with nothing lost. */
  datum: SettingsDatum;
};

/** Decode the inline datum of the wallet's Settings UTxO. */
export function decodeSettingsDatum(datumCbor: string): DecodedSettingsDatum {
  const json = deserializeDatum<PlutusJson>(datumCbor);
  const [current, next, nextApply] = asConstr(json, 0, 3, "settings datum");
  const nextValue = asOption(next, "settings next");
  const nextApplyValue = asOption(nextApply, "settings next_apply");
  const applyAt =
    nextApplyValue === null
      ? null
      : asSafeNumber(asInt(nextApplyValue, "settings next_apply"), "settings next_apply");
  return {
    current: walletConfigFromJson(current!, "settings current"),
    next: nextValue === null ? null : walletConfigFromJson(nextValue, "settings next"),
    nextApply: applyAt,
    datum: {
      current: plutusJsonToData(current!),
      next: nextValue === null ? null : plutusJsonToData(nextValue),
      nextApply: applyAt,
    },
  };
}
