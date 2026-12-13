import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import {
  BlockfrostProvider,
  type MeshWallet,
  output,
  TxBuilder,
  TxError,
} from "@meshsdk/core";

import {
  type AccountInstance,
  type AccountParams,
  type AccountState,
  ATTACK_IDS,
  AttackNotReadyError,
  attackParts,
  attackWindow,
  buildAddPermission,
  buildApplyMembers,
  buildCloseSettings,
  buildCloseWallet,
  buildCreateAccount,
  buildDeposit,
  buildMintTusdm,
  buildOwnerPay,
  buildProposeMembers,
  buildPull,
  buildRevoke,
  buildUnsigned,
  bundledBlueprint,
  checkDeployment,
  clip,
  compilerOf,
  DEFAULT_MAX_PERMISSIONS,
  type Deployment,
  describeAttempt,
  describeDeployment,
  errorText,
  fetchAccountState,
  getBundledValidators,
  hasBundledBlueprint,
  instantiate,
  isAttackId,
  keyAddress,
  buildMintWallet,
  lovelaceToDeposit,
  MAX_APPLY_DELAY_MS,
  membersWith,
  membersWithout,
  mintRefusedAsRegistered,
  nodeRefusal,
  ONE_TUSDM,
  paymentKeyHash,
  permissionOf,
  refusalSentence,
  scriptNamesOf,
  signAndSubmit,
  type Tusdm,
  tusdm,
  TUSDM_ASSET_NAME,
  TUSDM_DECIMALS,
  unitOf,
  type UnsignedTx,
  type Value,
} from "./index.js";
import {
  ACCOUNT_FILE,
  type ChainProvider,
  connect,
  createWallet,
  demeterUrl,
  loadAccount,
  loadEnv,
  MNEMONIC_VARIABLES,
  mnemonicOf,
  type Network,
  type OneSignEnv,
  payerOf,
  type Role,
  saveAccount,
  topupOnDevnet,
  waitForTx,
  waitUntil,
} from "./node.js";
import {
  type Charger,
  chargePeriod,
  collect as runCollector,
  describeOutcome,
  exitCodeOf,
  maskSecrets,
} from "./collect.js";
import { explorerTxUrl } from "./deployment.js";
import { NETWORK_IDS } from "./network.js";
import type { PullTerms } from "./tx/pull.js";
import type { WaitAddress } from "./wait.js";
import { balancesOf, ensureMnemonics, ROLES, sendAdaAddress, testWallets } from "./wallets.js";

// The development CLI: one command per operation of an account, signed with
// the mnemonics of off-chain/.env. It is a thin layer: every command reads the
// state, calls a builder of the library, signs and submits. The blueprint is
// bundled from ../blueprint/plutus.json before this runs (the npm "pre" hooks
// call scripts/bundle-blueprint.mjs).
//
//   npm start                                   # status
//   npx tsx src/cli.ts account-create [applyDelayMs] [minPeriodMs] [maxPermissions]
//   npx tsx src/cli.ts mint-tusdm <amount> [user|merchantB|merchantC|team]
//   npx tsx src/cli.ts deposit <tusdm> [ada]
//   npx tsx src/cli.ts subscribe <b|c> <tusdm per period> <periodMs> [start]
//   npx tsx src/cli.ts pull <b|c> <tusdm per period> <periodMs> [payee]
//   npx tsx src/cli.ts collect [record] [--merchant b|c]   # charge if a period is due
//   npx tsx src/cli.ts attack <double|over|elsewhere> [account file] [--merchant b|c]
//   npx tsx src/cli.ts revoke <b|c>
//   npx tsx src/cli.ts pay <address> <tusdm>
//   npx tsx src/cli.ts wallets                  # make the test wallets, show their addresses
//   npx tsx src/cli.ts balances                 # what they hold on preprod
//   npx tsx src/cli.ts send-ada <from> <to> <ada>   # between the test wallets, or team → addr_test1…
//   npx tsx src/cli.ts record-deployment [<step>=<txHash> ...]
//   npx tsx src/cli.ts verify-deployment [file]     # no network

type Session = {
  env: OneSignEnv;
  provider: ChainProvider;
  builder: TxBuilder;
};

function requireEnv(needsBlueprint = true): OneSignEnv {
  if (needsBlueprint && !hasBundledBlueprint()) {
    throw new Error(
      "No blueprint bundled. Build on-chain first: just -f ../on-chain/Justfile build",
    );
  }
  const env = loadEnv();
  if (!env.ok) {
    throw new Error(
      `Missing required configuration: ${env.missing.join(", ")}. See .env.example.`,
    );
  }
  return env.env;
}

/** A session on the chain. A command that runs no script of ours needs no blueprint. */
async function open(needsBlueprint = true): Promise<Session> {
  const env = requireEnv(needsBlueprint);
  return { env, ...(await connect(env)) };
}

/** A role's wallet. On a devnet, a wallet with nothing is funded by the faucet. */
async function walletOf(session: Session, role: Role): Promise<MeshWallet> {
  const { env, provider } = session;
  const wallet = await createWallet(provider, env.networkId, mnemonicOf(env, role));
  const address = await wallet.getChangeAddress();
  if ((await provider.fetchAddressUTxOs(address)).length === 0) {
    // Two UTxOs: one to spend and one to put up as collateral. Amounts in ADA.
    if (await topupOnDevnet(provider, address, "1000")) {
      await topupOnDevnet(provider, address, "1000");
      for (let i = 0; i < 60; i++) {
        if ((await provider.fetchAddressUTxOs(address)).length >= 2) break;
        await new Promise((r) => setTimeout(r, 1000));
      }
      console.log(`Funded ${role} (${address.slice(0, 24)}…) from the devnet faucet.`);
    }
  }
  return wallet;
}

/** The account kept in account.json, on this network. */
function requireAccount(session: Session): AccountInstance {
  const account = loadAccount();
  if (account === null) {
    throw new Error(
      `No account yet (${ACCOUNT_FILE} missing). Create one first: just account-create`,
    );
  }
  return instantiate(account, session.env.networkId);
}

/** tUSDM is minted by the team key: its policy follows from MNEMONIC_TEAM. */
async function tusdmOf(session: Session): Promise<Tusdm> {
  const team = await createWallet(
    session.provider,
    session.env.networkId,
    mnemonicOf(session.env, "team"),
  );
  return tusdm(paymentKeyHash(await team.getChangeAddress()));
}

/** "12.5" tUSDM → 12_500_000 base units. */
function parseTusdm(text: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(text);
  if (!match) throw new Error(`"${text}" is not an amount of tUSDM (e.g. 20 or 12.5)`);
  const [, whole, fraction = ""] = match;
  return BigInt(whole!) * ONE_TUSDM + BigInt(fraction.padEnd(TUSDM_DECIMALS, "0"));
}

function formatTusdm(quantity: bigint): string {
  const whole = quantity / ONE_TUSDM;
  const fraction = (quantity % ONE_TUSDM).toString().padStart(TUSDM_DECIMALS, "0");
  return `${whole}.${fraction}`.replace(/\.?0+$/, "");
}

/** "2.5" ADA → 2_500_000 lovelace. */
function parseAda(text: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(text);
  if (!match) throw new Error(`"${text}" is not an amount of ADA (e.g. 1000 or 2.5)`);
  const [, whole, fraction = ""] = match;
  return BigInt(whole!) * 1_000_000n + BigInt(fraction.padEnd(6, "0"));
}

const formatAda = (lovelace: bigint) => `${(Number(lovelace) / 1e6).toFixed(6)} ADA`;
const formatTime = (ms: number) => new Date(ms).toISOString();

/**
 * A role by the name a recipe is given: user, team, merchantB (or b) and
 * merchantC (or c), in any case and with or without a separator (MERCHANT_B).
 */
function roleNamed(name: string | undefined): Role | undefined {
  switch ((name ?? "").toLowerCase().replace(/[_-]/g, "")) {
    case "user":
      return "user";
    case "team":
      return "team";
    case "b":
    case "merchantb":
      return "merchantB";
    case "c":
    case "merchantc":
      return "merchantC";
    default:
      return undefined;
  }
}

function roleOf(name: string | undefined): Role {
  const role = roleNamed(name);
  if (role === undefined) {
    throw new Error(`"${name}" is not a role: use user, merchantB, merchantC or team`);
  }
  return role;
}

function merchantRole(name: string | undefined): Role {
  const role = roleNamed(name);
  if (role !== "merchantB" && role !== "merchantC") {
    throw new Error(`"${name}" is not a merchant: use b or c`);
  }
  return role;
}

/**
 * When period 0 of a new plan starts, POSIX ms, or `undefined` for at once.
 * `text` is a number of ms from `now`, or a time (2026-12-11T03:10:00Z).
 */
function parseStart(text: string, now: number): number | undefined {
  if (/^\d+$/.test(text)) return Number(text) === 0 ? undefined : now + Number(text);
  const time = Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(
      `"${text}" is not a start: use ms from now (300000) or a time (2026-12-11T03:10:00Z)`,
    );
  }
  return time;
}

/** Sign, submit and wait until every address in `seenAt` lists the outputs. */
async function send(
  session: Session,
  what: string,
  tx: UnsignedTx,
  signers: MeshWallet[],
  seenAt: WaitAddress[],
): Promise<void> {
  console.log(`${what}`);
  console.log(
    `  fee ${formatAda(tx.fee)}, collateral ${formatAda(tx.collateral)} (unsigned ${tx.size} bytes)`,
  );
  const txHash = await signAndSubmit(tx, signers);
  const bytes = tx.built.signedTx!.length / 2;
  console.log(`  tx: ${txHash}  (${bytes} bytes)`);
  await waitForTx(session.provider, txHash);
  for (const address of seenAt) await waitForTx(session.provider, txHash, address);
}

const readState = (session: Session, instance: AccountInstance): Promise<AccountState> =>
  fetchAccountState(session.provider, instance, session.builder);

/**
 * How long a proposal stays valid. Its apply has to wait for this window to
 * close, so it is kept short: a few blocks.
 */
const proposeTtlMs = (session: Session) =>
  session.env.provider.kind === "yaci" ? 15_000 : 120_000;

/**
 * How much of a period must be left for a charge to be sent: the time a
 * transaction needs to be signed and reach a block.
 */
const minPullWindowMs = (session: Session) =>
  session.env.provider.kind === "yaci" ? 5_000 : 60_000;

// ---------------------------------------------------------------- commands

async function printStatus(): Promise<void> {
  if (!hasBundledBlueprint()) {
    console.log("No blueprint bundled.");
    console.log("Build the on-chain component first:  just -f ../on-chain/Justfile build");
    return;
  }
  const validators = getBundledValidators();
  console.log("Bundled on-chain blueprint:");
  console.log(`  pull_permissions: ${validators.pullPermissions.length / 2} bytes`);
  console.log(`  owner_deposit:    ${validators.ownerDeposit.length / 2} bytes`);
  console.log("");

  const env = loadEnv();
  if (!env.ok) {
    console.log("To reach a chain, set the following (see .env.example):");
    for (const key of env.missing) console.log(`  - ${key}`);
    return;
  }
  const account = loadAccount();
  if (account === null) {
    console.log("Environment ready. No account yet; create one with:");
    console.log("  just account-create");
    return;
  }

  const session: Session = { env: env.env, ...(await connect(env.env)) };
  const instance = instantiate(account, env.env.networkId);
  console.log("Account");
  console.log(`  owner:            ${account.owner}`);
  console.log(`  wallet address:   ${instance.wallet.address}`);
  console.log(`  settings address: ${instance.settings.address}`);
  console.log(`  pull_permissions: ${instance.pullPermissions.scriptHash}`);
  console.log(`  owner_deposit:    ${instance.ownerDeposit.scriptHash}`);
  console.log(
    `  apply delay ${account.applyDelayMs} ms, minimum period ${account.minPeriodMs} ms, ` +
      `at most ${account.maxPermissions} permissions`,
  );

  let state: AccountState;
  try {
    state = await readState(session, instance);
  } catch (err) {
    console.log(err instanceof Error ? err.message : String(err));
    return;
  }
  console.log("");
  console.log(`State at ${formatTime(state.now)}`);
  console.log(`  ADA: ${formatAda(state.lovelace)}`);
  for (const [unit, quantity] of Object.entries(state.tokens)) {
    console.log(`  token ${unit}: ${quantity}`);
  }
  console.log(`  members (threshold ${state.threshold}): ${state.members.join(", ")}`);
  if (state.pendingMembers) {
    console.log(
      `  pending members: ${state.pendingMembers.members.join(", ")} ` +
        `(apply after ${formatTime(state.pendingMembers.applyAfter)})`,
    );
  }
  if (state.permissions.length === 0) console.log("  no permissions");
  for (const p of state.permissions) {
    console.log(`  permission ${p.index}: puller ${p.puller}`);
    console.log(`      pays ${p.amount} of ${p.asset.policyId}.${p.asset.assetName}`);
    console.log(`      to ${p.payee}`);
    console.log(
      `      every ${p.periodMs} ms from ${formatTime(p.start)}` +
        (p.end === null ? "" : ` until ${formatTime(p.end)}`),
    );
    console.log(
      `      last period charged: ${p.lastPeriod < 0 ? "none" : p.lastPeriod}` +
        (p.pullerIsMember ? "" : "  (puller is not a member yet)"),
    );
    if (p.charge.chargeable) {
      console.log(`      period ${p.charge.period} can be charged now`);
    } else if (p.charge.chargeableFrom === null) {
      console.log(`      cannot be charged again (${p.charge.reason})`);
    } else {
      console.log(
        `      period ${p.charge.nextPeriod} can be charged from ` +
          formatTime(p.charge.chargeableFrom),
      );
    }
  }
}

async function accountCreate(args: string[]): Promise<void> {
  const [
    applyDelayMs = 60_000,
    minPeriodMs = 60_000,
    maxPermissions = DEFAULT_MAX_PERMISSIONS,
  ] = args.map(Number);
  if (
    ![applyDelayMs, minPeriodMs, maxPermissions].every(Number.isSafeInteger) ||
    applyDelayMs < 0 ||
    applyDelayMs > MAX_APPLY_DELAY_MS
  ) {
    throw new Error(
      `usage: account-create [applyDelayMs (0..${MAX_APPLY_DELAY_MS})] [minPeriodMs] [maxPermissions]`,
    );
  }
  const session = await open();
  const user = await walletOf(session, "user");
  const address = await user.getChangeAddress();

  const created = await buildCreateAccount(session.builder, {
    payer: await payerOf(session.builder, user),
    applyDelayMs,
    minPeriodMs,
    maxPermissions,
  });
  // Submit launch and chained mint consecutively before waiting for block
  // confirmation so the wallet seed/hashes are not exposed across a block gap (L2).
  console.log("Settings launched: members = [owner], threshold 1.");
  console.log(
    `  fee ${formatAda(created.launch.fee)}, collateral ${formatAda(created.launch.collateral)}`,
  );
  const launchHash = await signAndSubmit(created.launch, [user]);
  console.log(`  tx: ${launchHash}`);

  let mint = created.mint;
  let mintHash: string;
  const avoidSeeds = [];
  for (let attempt = 1; ; attempt++) {
    try {
      console.log("Wallet minted, with pull_permissions and owner_deposit.");
      console.log(
        `  fee ${formatAda(mint.fee)}, collateral ${formatAda(mint.collateral)}`,
      );
      mintHash = await signAndSubmit(mint, [user]);
      console.log(`  tx: ${mintHash}`);
      break;
    } catch (err) {
      const refusal = mintRefusedAsRegistered(err, mint);
      if (attempt === 1 && refusal === null) {
        // Chained mint may be rejected by nodes without mempool chaining; wait for launch and retry.
        await waitForTx(session.provider, launchHash, {
          address: created.instance.settings.address,
          asset: created.instance.settings.unit,
        });
      } else if (refusal === null || attempt >= 3) {
        throw refusal ?? err;
      } else {
        console.log(`${refusal.message}\nTrying another seed…`);
        avoidSeeds.push(mint.account.walletSeed);
      }
      mint = await buildMintWallet(session.builder, {
        payer: await payerOf(session.builder, user),
        owner: created.launch.owner,
        settingsSeed: created.launch.settingsSeed,
        applyDelayMs,
        minPeriodMs,
        maxPermissions,
        avoidSeeds,
      });
    }
  }
  await waitForTx(session.provider, launchHash, {
    address: created.instance.settings.address,
    asset: created.instance.settings.unit,
  });
  await waitForTx(session.provider, mintHash, {
    address: mint.instance.wallet.address,
    asset: mint.instance.wallet.unit,
  });
  await waitForTx(session.provider, mintHash, address);
  const { instance } = mint;
  saveAccount(mint.account);
  console.log(`Account saved to ${ACCOUNT_FILE}.`);
  console.log(`  wallet address: ${instance.wallet.address}`);
  console.log("Deposit before adding permissions:  just deposit <tusdm>");
}

async function mintTusdm(args: string[]): Promise<void> {
  const [amount, recipientName = "user"] = args;
  if (amount === undefined) throw new Error("usage: mint-tusdm <amount> [role]");
  const recipient = roleOf(recipientName);
  const session = await open();
  const team = await walletOf(session, "team");
  const to = await (await walletOf(session, recipient)).getChangeAddress();
  const quantity = parseTusdm(amount);
  const tx = await buildMintTusdm(session.builder, {
    payer: await payerOf(session.builder, team),
    recipients: [{ address: to, quantity }],
  });
  await send(session, `Minted ${formatTusdm(quantity)} tUSDM for ${recipient}.`, tx, [team], [to]);
  console.log(`  tUSDM: ${tx.tusdm.unit}`);
}

async function deposit(args: string[]): Promise<void> {
  const [amount, ada] = args;
  if (amount === undefined) throw new Error("usage: deposit <tusdm> [ada]");
  const session = await open();
  const instance = requireAccount(session);
  const user = await walletOf(session, "user");
  const token = await tusdmOf(session);
  const state = await readState(session, instance);

  const quantity = parseTusdm(amount);
  const tokens: Value = quantity > 0n ? { [token.unit]: quantity } : {};
  // By default, top the wallet up to the ADA a full permission list needs
  // once this deposit is in: the tokens it brings make the wallet's UTxO
  // larger too, above all a token the wallet does not hold yet.
  const lovelace =
    ada !== undefined
      ? parseAda(ada)
      : await lovelaceToDeposit(session.builder, state, tokens);
  const tx = await buildDeposit(session.builder, {
    state,
    payer: await payerOf(session.builder, user),
    deposit: { ...(lovelace > 0n ? { lovelace } : {}), ...tokens },
  });
    await send(
      session,
      `Deposited ${formatTusdm(quantity)} tUSDM and ${formatAda(lovelace)}.`,
      tx,
      [user],
      [
        { address: instance.wallet.address, asset: instance.wallet.unit },
        await user.getChangeAddress(),
      ],
    );
}

/** Propose `members`, wait for the delay, and apply them. */
async function changeMembers(
  session: Session,
  instance: AccountInstance,
  user: MeshWallet,
  members: (state: AccountState) => string[],
): Promise<void> {
  const address = await user.getChangeAddress();
  let state = await readState(session, instance);
  const wanted = members(state);
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((m, i) => m === b[i]);

  if (state.pendingMembers === null || !same(state.pendingMembers.members, wanted)) {
    if (state.pendingMembers === null && same(state.members, wanted)) return;
    console.log(`Proposing members: ${wanted.join(", ")}`);
    const proposed = await buildProposeMembers(session.builder, {
      state,
      payer: await payerOf(session.builder, user),
      members: wanted,
      ttlMs: proposeTtlMs(session),
    });
    await send(session, `Proposed members: ${wanted.join(", ")}.`, proposed, [user], [
      { address: instance.settings.address, asset: instance.settings.unit },
      address,
    ]);
    state = await readState(session, instance);
  }
  const applyAfter = state.pendingMembers!.applyAfter;
  console.log(`Waiting until ${formatTime(applyAfter)} to apply them…`);
  await waitUntil(session.provider, applyAfter);
  const applied = await buildApplyMembers(session.builder, {
    state: await readState(session, instance),
    payer: await payerOf(session.builder, user),
  });
  await send(session, "Members applied.", applied, [user], [
    { address: instance.settings.address, asset: instance.settings.unit },
    address,
  ]);
}

async function subscribe(args: string[]): Promise<void> {
  const [merchantName, amount, periodMs, startText = "0"] = args;
  if (amount === undefined || periodMs === undefined) {
    throw new Error("usage: subscribe <b|c> <tusdm per period> <periodMs> [start]");
  }
  const session = await open();
  const instance = requireAccount(session);
  const user = await walletOf(session, "user");
  const merchant = await walletOf(session, merchantRole(merchantName));
  const merchantAddress = await merchant.getChangeAddress();
  const puller = paymentKeyHash(merchantAddress);
  const token = await tusdmOf(session);

  // 1. The permission. It can be charged only once the merchant is a member.
  const state = await readState(session, instance);
  if (state.permissions.some((p) => p.puller === puller)) {
    console.log("The merchant already has a permission.");
  } else {
    const added = await buildAddPermission(session.builder, {
      state,
      payer: await payerOf(session.builder, user),
      permission: {
        puller,
        payee: merchantAddress,
        asset: token,
        amount: parseTusdm(amount),
        periodMs: Number(periodMs),
        // Period 0 starts at once, or when the caller says: the merchant can
        // charge only after the apply below, and where that takes about as
        // long as a period, period 0 would be over before its first charge.
        start: parseStart(startText, state.now),
      },
    });
    await send(
      session,
      `Permission added: ${amount} tUSDM every ${periodMs} ms, from ${formatTime(added.permission.start)}.`,
      added,
      [user],
      [
        { address: instance.wallet.address, asset: instance.wallet.unit },
        await user.getChangeAddress(),
      ],
    );
  }
  // 2 and 3. The proposal that makes the merchant a member, and its apply.
  await changeMembers(session, instance, user, (s) => membersWith(s, puller));
  console.log("Subscribed: the merchant can charge with  just pull " + merchantName);
}

/**
 * How `merchant` sends a charge of `instance`: signed with its key, and waited
 * for until the wallet and `seenAt` list the transaction's outputs, so that
 * the next read is not stale.
 */
function chargerOf(
  session: Session,
  instance: AccountInstance,
  merchant: MeshWallet,
  terms: PullTerms,
  seenAt: WaitAddress[],
): Charger {
  return {
    builder: session.builder,
    terms,
    minWindowMs: minPullWindowMs(session),
    payer: () => payerOf(session.builder, merchant),
    submit: (tx) => signAndSubmit(tx, [merchant]),
    confirm: async (txHash) => {
      await waitForTx(session.provider, txHash);
      for (const address of [
        { address: instance.wallet.address, asset: instance.wallet.unit },
        ...seenAt,
      ]) {
        await waitForTx(session.provider, txHash, address);
      }
    },
  };
}

async function pull(args: string[]): Promise<void> {
  const [merchantName, amount, periodMs, payeeText = ""] = args;
  if (amount === undefined || periodMs === undefined) {
    throw new Error("usage: pull <b|c> <tusdm per period> <periodMs> [payee]");
  }
  if (!/^\d+$/.test(periodMs)) throw new Error(`"${periodMs}" is not a period in ms`);
  const session = await open();
  const instance = requireAccount(session);
  const merchant = await walletOf(session, merchantRole(merchantName));
  const address = await merchant.getChangeAddress();
  // The terms of the plan the merchant sold, as `subscribe` writes them: paid
  // in tUSDM to the merchant's own address, unless another payee is given.
  // A permission that differs in any of them is not charged (TERMS_MISMATCH).
  const terms: PullTerms = {
    payee: payeeText === "" ? address : payeeText,
    asset: await tusdmOf(session),
    amount: parseTusdm(amount),
    periodMs: Number(periodMs),
  };
  const { tx } = await chargePeriod(
    chargerOf(session, instance, merchant, terms, [address]),
    await readState(session, instance),
    {
      onBuilt: (built) => {
        console.log(
          `Charged period ${built.period}: ${built.permission.amount} base units to ` +
            `${built.permission.payee.slice(0, 24)}…`,
        );
        console.log(
          `  fee ${formatAda(built.fee)}, collateral ${formatAda(built.collateral)} ` +
            `(unsigned ${built.size} bytes)`,
        );
      },
      onSubmitted: (txHash, built) =>
        console.log(`  tx: ${txHash}  (${built.built.signedTx!.length / 2} bytes)`),
    },
  );
  console.log(`  execution units: ${tx.exUnits.mem} mem, ${tx.exUnits.steps} steps`);
}

// ------------------------------------------------------------ the collector

/**
 * The values no output of the CLI may show: the provider key and every
 * mnemonic, as the environment holds them (`maskSecrets`).
 */
function secretValues(): string[] {
  return ["DEMETER_API_KEY", ...Object.values(MNEMONIC_VARIABLES)]
    .map((name) => (process.env[name] ?? "").trim())
    .filter((value) => value !== "");
}

/**
 * The collector: charge the current period of the merchant's permission on
 * the account of a deployment record, if it is open, was not charged and the
 * wallet holds its amount; else say when the next charge is due. The terms it
 * charges are the ones the record keeps for the merchant's key. Run by
 * .github/workflows/collector.yml every 5 minutes, for the demo account and
 * merchant B; nothing it prints holds a key or a mnemonic.
 *
 * Exit code 0 when it did its job (charged, nothing due, balance too low, or
 * another transaction charged the period first); 1 when it could not (the
 * network failed twice, the node refused the charge, or the permission cannot
 * be charged as it stands).
 */
async function collectCommand(args: string[]): Promise<void> {
  const positional: string[] = [];
  let merchantName = "b";
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--merchant") merchantName = args[++i] ?? "";
    else if (arg.startsWith("--merchant=")) merchantName = arg.slice("--merchant=".length);
    else positional.push(arg);
  }
  const [file = DEMO_RECORD] = positional;
  const say = (line: string) => console.log(maskSecrets(line, secretValues()));

  const session = await open();
  const instance = accountFromFile(session, file);
  const record = JSON.parse(readFileSync(file, "utf-8")) as Partial<Deployment>;
  const role = merchantRole(merchantName);
  let merchant: MeshWallet;
  try {
    merchant = await createWallet(session.provider, session.env.networkId, mnemonicOf(session.env, role));
  } catch {
    // The library's own words could quote the words it was given.
    throw new Error(`${MNEMONIC_VARIABLES[role]} is not set, or is not a valid mnemonic.`);
  }
  const address = await merchant.getChangeAddress();
  const puller = paymentKeyHash(address);
  const sold = (record.permissions ?? []).find((p) => p.puller === puller);
  if (sold === undefined) {
    throw new Error(
      `${file} records no permission for ${role}'s key ${puller}: ` +
        `${MNEMONIC_VARIABLES[role]} is not the key of the merchant that sold one.`,
    );
  }
  const terms: PullTerms = {
    payee: sold.payee,
    asset: sold.asset,
    amount: BigInt(sold.amount),
    periodMs: sold.periodMs,
  };
  const amountOf = (quantity: bigint): string =>
    sold.asset.assetName === TUSDM_ASSET_NAME
      ? `${formatTusdm(quantity)} tUSDM`
      : `${quantity} of ${unitOf(sold.asset)}`;
  say(
    `Collector of ${role} (key ${puller}) on ${session.env.network}: ` +
      `${amountOf(terms.amount)} every ${terms.periodMs / 1000} s from ${instance.wallet.address}`,
  );

  const outcome = await runCollector({
    ...chargerOf(session, instance, merchant, terms, [address]),
    minWindowMs: minPullWindowMs(session),
    puller,
    readState: () => readState(session, instance),
    untilChain: (time) => waitUntil(session.provider, time),
    log: say,
    secrets: secretValues(),
  });
  const explorer = (txHash: string) =>
    session.env.provider.kind === "yaci" ? txHash : explorerTxUrl(session.env.network, txHash);
  for (const line of describeOutcome(outcome, amountOf, explorer)) say(line);
  process.exitCode = exitCodeOf(outcome);
}

async function revoke(args: string[]): Promise<void> {
  const session = await open();
  const instance = requireAccount(session);
  const user = await walletOf(session, "user");
  const merchant = await walletOf(session, merchantRole(args[0]));
  const puller = paymentKeyHash(await merchant.getChangeAddress());

  // 1. The revocation: from here on the merchant's charges fail.
  const state = await readState(session, instance);
  if (state.permissions.some((p) => p.puller === puller)) {
    const tx = await buildRevoke(session.builder, {
      state,
      payer: await payerOf(session.builder, user),
      puller,
    });
    await send(session, "Permission revoked: the merchant can no longer charge.", tx, [user], [
      { address: instance.wallet.address, asset: instance.wallet.unit },
      await user.getChangeAddress(),
    ]);
  } else {
    console.log("The merchant has no permission.");
  }
  // 2. The merchant leaves `members` too.
  await changeMembers(session, instance, user, (s) => membersWithout(s, puller));
}

async function pay(args: string[]): Promise<void> {
  const [recipient, amount, ada] = args;
  if (recipient === undefined || amount === undefined) {
    throw new Error("usage: pay <address> <tusdm> [ada]");
  }
  const session = await open();
  const instance = requireAccount(session);
  const user = await walletOf(session, "user");
  const token = await tusdmOf(session);
  const quantity = parseTusdm(amount);
  const lovelace = ada !== undefined && ada !== "" ? parseAda(ada) : 0n;
  if (quantity === 0n && lovelace === 0n) {
    throw new Error("Nothing to pay: specify a positive tUSDM or ADA amount");
  }
  const tx = await buildOwnerPay(session.builder, {
    state: await readState(session, instance),
    payer: await payerOf(session.builder, user),
    recipient,
    amount: {
      ...(quantity > 0n ? { [token.unit]: quantity } : {}),
      ...(lovelace > 0n ? { lovelace } : {}),
    },
  });
  const partsDesc = [
    quantity > 0n ? `${formatTusdm(quantity)} tUSDM` : "",
    lovelace > 0n ? formatAda(lovelace) : "",
  ]
    .filter(Boolean)
    .join(" and ");
  await send(session, `Paid ${partsDesc} to ${recipient.slice(0, 24)}…`, tx, [user], [
    { address: instance.wallet.address, asset: instance.wallet.unit },
    recipient,
  ]);
}

// ------------------------------------------------------------- the attacks

/** The account a team tool acts on: the demo deployment unless told otherwise. */
const DEMO_RECORD = "../deployments/preprod.json";

/**
 * The account in `file`: a deployment record (`deployments/<network>.json`)
 * or the parameters of an account (`account.json`).
 */
function accountFromFile(session: Session, file: string): AccountInstance {
  if (!existsSync(file)) throw new Error(`No account at ${file}.`);
  const json = JSON.parse(readFileSync(file, "utf-8")) as Partial<Deployment> &
    Partial<AccountParams>;
  if (json.parameters === undefined) {
    return instantiate(json as AccountParams, session.env.networkId);
  }
  if (session.env.provider.kind === "yaci") {
    throw new Error(
      `${file} records an account on ${json.network}, and a local devnet is up ` +
        "(INDEXER_URL in ../.env). For an account on the devnet, pass account.json.",
    );
  }
  if (json.network !== session.env.network) {
    throw new Error(
      `${file} records an account on ${json.network}, and the CLI is on ${session.env.network} ` +
        "(CARDANO_NETWORK in ../.env).",
    );
  }
  return instantiate(json.parameters, session.env.networkId);
}

/**
 * One of three cheating charges by a merchant (`src/attack.ts`), built without
 * running its scripts and submitted for real, so that the node has to refuse
 * it. Prints what was tried, the node's answer and the scripts that refused,
 * and the wallet's balance before and after, read again from the chain.
 */
async function attack(args: string[]): Promise<void> {
  const positional: string[] = [];
  let merchantName = "b";
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--merchant") merchantName = args[++i] ?? "";
    else if (arg.startsWith("--merchant=")) merchantName = arg.slice("--merchant=".length);
    else positional.push(arg);
  }
  const [kind, file = DEMO_RECORD] = positional;
  if (!isAttackId(kind)) {
    throw new Error(
      `usage: attack <${ATTACK_IDS.join("|")}> [account file] [--merchant b|c]`,
    );
  }
  const session = await open();
  const instance = accountFromFile(session, file);
  const merchantRoleName = merchantRole(merchantName);
  const merchant = await walletOf(session, merchantRoleName);
  const address = await merchant.getChangeAddress();
  const key = paymentKeyHash(address);

  const before = await readState(session, instance);
  const permission = permissionOf(before, key);
  const unit = unitOf(permission.asset);
  const format = (quantity: bigint): string =>
    permission.asset.assetName === TUSDM_ASSET_NAME
      ? `${formatTusdm(quantity)} tUSDM`
      : `${quantity} of ${unit}`;
  const window = attackWindow(permission, before.now, session.builder);
  let built;
  try {
    built = attackParts(before, permission, window, kind, [
      address,
      keyAddress(key, session.env.networkId),
      keyAddress(instance.params.owner, session.env.networkId),
    ]);
  } catch (err) {
    if (err instanceof AttackNotReadyError) {
      throw new Error(`Nothing was sent. ${err.message}.`);
    }
    throw err;
  }
  console.log(`Attack "${kind}" by ${merchantRoleName} against ${instance.wallet.address}`);
  for (const line of describeAttempt(built.tried, format)) console.log(line);
  console.log(`Wallet before: ${format(before.tokens[unit] ?? 0n)}, ${formatAda(before.lovelace)}`);

  // A builder that runs no script: what it builds is the node's to judge.
  const blind = new TxBuilder({
    network: session.builder.network,
    provider: session.provider,
    evaluator: null,
  });
  const tx = await buildUnsigned(blind, built.parts, await payerOf(session.builder, merchant));
  let accepted = false;
  try {
    await signAndSubmit(tx, [merchant]);
    accepted = true;
  } catch (err) {
    if (!TxError.is(err, "REJECTED")) throw err;
    const text = errorText(err);
    const refusal = nodeRefusal(text, scriptNamesOf(instance));
    console.log("");
    if (refusal === null) {
      console.log("The node refused the transaction, in words this tool does not read:");
    } else {
      console.log(refusalSentence(refusal));
      if (refusal.by === "scripts") {
        const names = [...refusal.scripts, ...refusal.unknown];
        console.log(`Refused by: ${names.length === 0 ? "a script the node did not name" : names.join(", ")}`);
      } else {
        console.log(`Refused by: the ledger${refusal.rule === null ? "" : ` (${refusal.rule})`}`);
      }
    }
    console.log(`  node: ${clip(text, 400)}`);
  }
  if (accepted) {
    console.log("");
    console.log(`The node ACCEPTED the transaction ${tx.txHash}.`);
    console.log("This must never happen: it is a hole in the contract. Keep the hash.");
    await waitForTx(session.provider, tx.txHash);
  }

  const after = await readState(session, instance);
  const untouched =
    after.walletUtxo.input.txHash === before.walletUtxo.input.txHash &&
    after.walletUtxo.input.outputIndex === before.walletUtxo.input.outputIndex;
  console.log(
    `Wallet after:  ${format(after.tokens[unit] ?? 0n)}, ${formatAda(after.lovelace)}` +
      (untouched ? " (the same wallet UTxO)" : " (the wallet UTxO changed)"),
  );
  if (accepted) process.exitCode = 1;
}

async function closeAccount(): Promise<void> {
  const session = await open();
  const instance = requireAccount(session);
  const user = await walletOf(session, "user");
  const address = await user.getChangeAddress();

  let state = await readState(session, instance);
  if (
    state.members.length !== 1 ||
    state.members[0] !== instance.params.owner ||
    state.pendingMembers !== null
  ) {
    await changeMembers(session, instance, user, () => [instance.params.owner]);
    state = await readState(session, instance);
  }

  const closeWallet = await buildCloseWallet(session.builder, {
    state,
    payer: await payerOf(session.builder, user),
  });
  await send(session, "Smart Wallet closed (funds and stake deposits returned).", closeWallet, [user], [
    address,
  ]);

  const closeSettings = await buildCloseSettings(session.builder, {
    instance,
    settingsUtxo: state.settingsUtxo,
    payer: await payerOf(session.builder, user),
    walletStillExists: false,
  });
  await send(session, "Settings closed (min-ADA returned).", closeSettings, [user], [address]);
}

// ------------------------------------------------------- the test wallets

/** The secrets file of the CLI, from the directory the recipes run in. */
const SECRETS_FILE = ".env";

function configuredNetwork(): { network: Network; networkId: 0 | 1 } {
  const env = loadEnv();
  if (env.ok) return { network: env.env.network, networkId: env.env.networkId };
  const raw = (process.env.CARDANO_NETWORK ?? "preview") as Network;
  if (!Object.hasOwn(NETWORK_IDS, raw)) {
    throw new Error(`Invalid CARDANO_NETWORK "${raw}" (use preview or preprod)`);
  }
  if (raw === "mainnet" && process.env.ONESIGN_ALLOW_MAINNET !== "1") {
    throw new Error(
      "CARDANO_NETWORK=mainnet is disabled in the development CLI (set ONESIGN_ALLOW_MAINNET=1 to override)",
    );
  }
  return { network: raw, networkId: NETWORK_IDS[raw] };
}

/**
 * Make the test wallets and show where to fund them. A role without a
 * mnemonic in the secrets file gets a new one; the addresses are printed, the
 * mnemonics never are.
 */
async function wallets(): Promise<void> {
  const { network, networkId } = configuredNetwork();
  const generated = ensureMnemonics(SECRETS_FILE);
  const all = await testWallets(SECRETS_FILE, networkId);
  console.log(
    generated.length === 0
      ? `Every role already has a mnemonic in off-chain/${SECRETS_FILE}: nothing was written.`
      : `New test mnemonics written to off-chain/${SECRETS_FILE} (ignored by git) for: ` +
          `${generated.join(", ")}.`,
  );
  console.log("");
  console.log(`Addresses on ${network}:`);
  for (const wallet of all) {
    console.log(`  ${wallet.role.padEnd(10)} ${wallet.variable.padEnd(20)} ${wallet.address}`);
  }
  console.log("");
  console.log(`These are throwaway wallets, for the devnet and testnets only. Fund each`);
  console.log(`address with test ADA from the ${network} faucet, then:  just balances`);
}

/** What each test wallet holds on the configured network, read through Demeter. */
async function balances(): Promise<void> {
  // The key comes from the secrets file; the shared ../.env has no secrets.
  const { network, networkId } = configuredNetwork();
  const apiKey = (process.env.DEMETER_API_KEY ?? "").trim();
  if (apiKey === "") {
    throw new Error(
      `DEMETER_API_KEY is not set. Put a Demeter key for ${network} in off-chain/${SECRETS_FILE} ` +
        "(see .env.example; https://demeter.run) and run this again.",
    );
  }
  const all = await testWallets(SECRETS_FILE, networkId);
  const missing = ROLES.filter((role) => !all.some((wallet) => wallet.role === role));
  if (missing.length > 0) {
    throw new Error(
      `No mnemonic for ${missing.join(", ")} in off-chain/${SECRETS_FILE}. ` +
        "Make the test wallets first:  just wallets",
    );
  }
  const provider = new BlockfrostProvider(demeterUrl(network, apiKey));
  // The provider reads an address it cannot reach as an empty one, so the
  // connection is tried first: a wrong key must not show up as four zeros.
  let tip: { height?: number; time?: number };
  try {
    tip = await provider.get("blocks/latest");
  } catch (cause) {
    throw new Error(
      `${network} could not be read through Demeter with this DEMETER_API_KEY. ` +
        `Check that it is a key for ${network}, and the connection.`,
      { cause },
    );
  }
  const held = await balancesOf(provider, all);
  console.log(
    `Balances on ${network}, at block ${tip.height} (${formatTime(Number(tip.time) * 1000)}):`,
  );
  for (const wallet of held) {
    console.log(
      `  ${wallet.role.padEnd(10)} ${formatAda(wallet.lovelace).padStart(18)}  ` +
        `${formatTusdm(wallet.tusdm).padStart(10)} tUSDM  ${String(wallet.utxos).padStart(3)} UTxO(s)  ` +
        wallet.address,
    );
  }
  const unfunded = held.filter((wallet) => wallet.lovelace === 0n).map((wallet) => wallet.role);
  if (unfunded.length > 0) console.log(`Without funds yet: ${unfunded.join(", ")}.`);
}

/**
 * Send ADA from one test wallet to another: a plain payment, signed with the
 * sender's mnemonic. The preprod faucet funds one address a day, so the wallet
 * it funded funds the others.
 */
async function sendAda(args: string[]): Promise<void> {
  const [fromName, toName, ada] = args;
  if (ada === undefined) throw new Error("usage: send-ada <from> <to> <ada>");
  const from = roleOf(fromName);
  const session = await open(false);
  // An address in place of a role: team funds a test wallet made elsewhere.
  const address = sendAdaAddress(from, toName, session.env.networkId);
  const to = address === null ? roleOf(toName) : address;
  if (from === to) throw new Error(`${from} cannot send ADA to itself`);
  const lovelace = parseAda(ada);
  if (lovelace === 0n) throw new Error("There is nothing to send");

  const sender = await walletOf(session, from);
  const recipient =
    address ??
    (await (
      await createWallet(session.provider, session.env.networkId, mnemonicOf(session.env, to as Role))
    ).getChangeAddress());
  const tx = await buildUnsigned(
    session.builder,
    [output({ address: recipient, value: { lovelace } })],
    await payerOf(session.builder, sender),
  );
  await send(session, `Sent ${formatAda(lovelace)} from ${from} to ${to}.`, tx, [sender], [
    recipient,
  ]);
  console.log(`  to: ${recipient}`);
}

// ----------------------------------------------------------- the deployment

/** Where the record of the account deployed on `network` is kept. */
const deploymentFile = (network: string) => `../deployments/${network}.json`;

/**
 * Write the record of the account in account.json, on the public network of
 * ../.env: its parameters, every hash and address that follows from them, the
 * permissions it holds, and the transactions given as `<step>=<hash>`. The
 * chain is read first: the account and every transaction must be on it.
 */
async function recordDeployment(args: string[]): Promise<void> {
  const session = await open();
  const { network } = session.env;
  if (session.env.provider.kind === "yaci") {
    throw new Error(
      "A local devnet is up (INDEXER_URL in ../.env): an account on it is not a deployment.",
    );
  }
  const instance = requireAccount(session);
  const state = await readState(session, instance);
  const team = await createWallet(
    session.provider,
    session.env.networkId,
    mnemonicOf(session.env, "team"),
  );

  const transactions: { step: string; txHash: string }[] = [];
  for (const arg of args) {
    const at = arg.indexOf("=");
    const [step, txHash] = [arg.slice(0, at), arg.slice(at + 1)];
    if (at <= 0 || !/^[0-9a-f]{64}$/.test(txHash)) {
      throw new Error(`"${arg}" is not <step>=<transaction hash>`);
    }
    try {
      await session.provider.fetchTxInfo(txHash);
    } catch (cause) {
      throw new Error(`The transaction of "${step}", ${txHash}, is not on ${network}.`, {
        cause,
      });
    }
    transactions.push({ step, txHash });
  }

  const record = describeDeployment({
    network,
    parameters: instance.params,
    teamKeyHash: paymentKeyHash(await team.getChangeAddress()),
    permissions: state.permissions,
    transactions,
  });
  const file = deploymentFile(network);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  console.log(
    `Recorded the account at ${record.wallet.address} on ${network}, with ` +
      `${record.permissions.length} permission(s) and ${transactions.length} transaction(s).`,
  );
  console.log(`  file: deployments/${network}.json`);
  console.log("Check it, without a network:  just verify-deployment");
}

/**
 * Check a deployment record against the bundled blueprint: derive the scripts
 * again from the parameters it records, and compare every hash and address
 * with the recorded ones. No network, no key and no mnemonic are used.
 */
function verifyDeployment(args: string[]): void {
  const file = args[0] ?? deploymentFile("preprod");
  if (!hasBundledBlueprint()) {
    throw new Error(
      "No blueprint bundled. Build on-chain first: just -f ../on-chain/Justfile build",
    );
  }
  if (!existsSync(file)) throw new Error(`No deployment record at ${file}.`);
  const record = JSON.parse(readFileSync(file, "utf-8")) as Deployment;

  const checks = checkDeployment(record);
  const width = Math.max(...checks.map((check) => check.what.length));
  console.log(`Deployment on ${record.network}, as recorded in ${file}.`);
  console.log("Derived again from the blueprint and the recorded parameters:");
  for (const check of checks) {
    if (check.ok) {
      console.log(`  ✓ ${check.what.padEnd(width)}  ${check.derived}`);
    } else {
      console.log(`  ✗ ${check.what}`);
      console.log(`      recorded: ${check.recorded}`);
      console.log(`      derived:  ${check.derived}`);
    }
  }
  const failed = checks.filter((check) => !check.ok).length;
  if (failed > 0) {
    // The same source compiles to other bytes under another compiler version.
    const compiler = compilerOf(bundledBlueprint);
    const recorded = record.blueprint?.compiler ?? "unknown";
    throw new Error(
      `${failed} of ${checks.length} values differ: the validators or the parameters are ` +
        "not the ones this deployment was made from." +
        (compiler === recorded
          ? ""
          : `\nThe deployment was compiled by ${recorded}, and this blueprint by ${compiler}.`),
    );
  }
  console.log(`All ${checks.length} values match: this source is what is deployed.`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case undefined:
    case "status":
      return printStatus();
    case "account-create":
      return accountCreate(args);
    case "mint-tusdm":
      return mintTusdm(args);
    case "deposit":
      return deposit(args);
    case "subscribe":
      return subscribe(args);
    case "pull":
      return pull(args);
    case "collect":
      return collectCommand(args);
    case "revoke":
      return revoke(args);
    case "pay":
      return pay(args);
    case "attack":
      return attack(args);
    case "close-account":
      return closeAccount();
    case "wallets":
      return wallets();
    case "balances":
      return balances();
    case "send-ada":
      return sendAda(args);
    case "record-deployment":
      return recordDeployment(args);
    case "verify-deployment":
      return verifyDeployment(args);
    default:
      throw new Error(
        `Unknown command "${command}". Use: status | account-create | mint-tusdm | ` +
          "deposit | subscribe | pull | collect | revoke | pay | attack | close-account | wallets | balances | " +
          "send-ada | record-deployment | verify-deployment",
      );
  }
}

/**
 * The node's or the provider's own words, when an error carries them, with
 * every secret masked before the text is cut short.
 */
function causeOf(err: unknown, secrets: readonly string[]): string | undefined {
  const cause = err instanceof Error ? err.cause : undefined;
  if (cause === undefined || cause === null) return undefined;
  const text = maskSecrets(cause instanceof Error ? cause.message : JSON.stringify(cause), secrets);
  return text.length > 1500 ? `${text.slice(0, 1500)}…` : text;
}

// What reaches the terminal (or a public CI log) never holds a key or a
// mnemonic, whatever an error carries.
main().catch((err) => {
  const secrets = secretValues();
  console.error(maskSecrets(err instanceof Error ? err.message : String(err), secrets));
  const cause = causeOf(err, secrets);
  if (cause !== undefined) console.error(`  cause: ${cause}`);
  process.exit(1);
});
