import {
  type Budget,
  certificate,
  core,
  type MeshWallet,
  output,
  type PartEntry,
  spend,
  TxBuilder,
  validity,
} from "@meshsdk/core";
import {
  proposalTiming,
  proposeRedeemer,
  settingsDatumToData,
  walletConfigToData,
} from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  type AccountInstance,
  type AccountState,
  addPermissionRedeemer,
  buildCreateAccount,
  buildDeposit,
  buildMintWallet,
  buildUnsigned,
  type CreateAccountTxs,
  fetchAccountState,
  isCredentialRegistered,
  lovelaceForPermissions,
  membersWith,
  mintRefusedAsRegistered,
  NEVER_CHARGED,
  type Payer,
  paymentKeyHash,
  permissionToData,
  plutusJsonToData,
  signAndSubmit,
  slotStart,
  type UnsignedTx,
  walletDatumOf,
  walletOutput,
  walletSpendParts,
} from "./index.js";
import { waitForTx } from "./node.js";
import {
  canRunOnDevnet,
  devnetBuilder,
  devnetProvider,
  freshWallet,
} from "./testing/devnet.js";

// Two things `docs/design.md` says about the ledger, checked on a real local
// devnet (Yaci DevKit) rather than taken on trust:
//
//   • L2 — whoever registers a delegate's stake credential before the wallet
//     exists blocks its mint. The off-chain code names the problem and gets
//     past it by minting from another seed.
//   • D2 — "subscribe" cannot be one transaction: the Settings UTxO would be
//     both spent (the proposal) and read (the wallet's spend), and a
//     transaction that runs Plutus V3 scripts may not do both to one UTxO.
//
// Neither puts funds at risk; both shape how the dApp builds its transactions.
// It runs only when a devnet is up and the blueprint is bundled (see
// ./testing/devnet.ts).

(canRunOnDevnet ? describe : describe.skip)("known limitations on a Yaci devnet", () => {
  const provider = devnetProvider();

  let builder: TxBuilder;
  let owner: MeshWallet;
  let stranger: MeshWallet;
  let ownerAddress: string;
  let strangerAddress: string;
  /** The account that ends up on chain, once L2 is worked around. */
  let instance: AccountInstance;

  const payerOf = (address: string): Promise<Payer> => builder.readPayer(address);

  /** Sign, submit, and wait until every address in `seenAt` lists the outputs. */
  async function submit(
    tx: UnsignedTx,
    signers: MeshWallet[],
    seenAt: string[],
  ): Promise<void> {
    const txHash = await signAndSubmit(tx, signers);
    await waitForTx(provider, txHash, undefined, 120_000);
    for (const address of seenAt) await waitForTx(provider, txHash, address, 120_000);
  }

  /** What the node said when it refused a transaction. */
  const refusalOf = (error: unknown): string => {
    const cause = (error as { cause?: unknown } | null)?.cause;
    if (cause instanceof Error) return cause.message;
    return typeof cause === "string" ? cause : JSON.stringify(cause ?? error);
  };

  it("funds the actors from the faucet", async () => {
    builder = await devnetBuilder(provider);
    owner = await freshWallet(provider, ["1000", "1000", "1000"]);
    stranger = await freshWallet(provider, ["1000"]);
    ownerAddress = await owner.getChangeAddress();
    strangerAddress = await stranger.getChangeAddress();
  }, 180_000);

  it("L2: a credential registered first blocks the mint, and another seed gets past it", async () => {
    const config = { applyDelayMs: 0, minPeriodMs: 20_000, maxPermissions: 3 };
    const created: CreateAccountTxs = await buildCreateAccount(builder, {
      payer: await payerOf(ownerAddress),
      ...config,
    });
    const target = created.instance.ownerDeposit;
    // This indexer does not say whether a stake credential is registered, so
    // nothing could be refused before the transactions were built.
    expect(await isCredentialRegistered(provider, target.rewardAddress)).toBeUndefined();

    // A stranger who has seen the hash registers the credential with the
    // older certificate, the one without a deposit field. No script runs: the
    // only signature the transaction needs is the stranger's own.
    const registration = await buildUnsigned(
      builder,
      [
        certificate.legacyStakeRegistration({
          stake: { type: "SCRIPT", value: target.scriptHash },
        }),
      ],
      await payerOf(strangerAddress),
    );
    expect(registration.requiredSigners).toEqual([paymentKeyHash(strangerAddress)]);
    expect(registration.exUnits).toEqual({ mem: 0n, steps: 0n });
    await submit(registration, [stranger], [strangerAddress]);

    // The owner goes ahead. The Settings is launched; the mint, which has to
    // register that same credential, is refused by the ledger.
    await submit(created.launch, [owner], [created.instance.settings.address, ownerAddress]);
    const refused = await signAndSubmit(created.mint, [owner]).then(
      () => null,
      (error: unknown) => error,
    );
    expect(refused).toMatchObject({ code: "REJECTED" });
    expect(refusalOf(refused)).toMatch(/StakeKeyRegisteredDELEG/);

    // The off-chain code recognises the refusal and says what to do.
    const explained = mintRefusedAsRegistered(refused, created.mint);
    expect(explained).toMatchObject({
      code: "CREDENTIAL_ALREADY_REGISTERED",
      details: { scripts: ["owner_deposit"], walletSeed: created.account.walletSeed },
    });

    // Minting from another seed gives the wallet and both delegates new
    // hashes, which nobody registered. The Settings already launched is kept.
    const again = await buildMintWallet(builder, {
      payer: await payerOf(ownerAddress),
      owner: created.launch.owner,
      settingsSeed: created.launch.settingsSeed,
      ...config,
      avoidSeeds: [created.account.walletSeed],
    });
    expect(again.instance.ownerDeposit.scriptHash).not.toBe(target.scriptHash);
    expect(again.instance.settings.policyId).toBe(created.instance.settings.policyId);
    await submit(again, [owner], [again.instance.wallet.address, ownerAddress]);

    instance = again.instance;
    const state = await fetchAccountState(provider, instance, builder);
    expect(state.permissions).toEqual([]);
    expect(state.members).toEqual([instance.params.owner]);
  }, 300_000);

  it("D2: the Settings UTxO cannot be spent and read by one transaction", async () => {
    // Room in the wallet for a permission.
    let state: AccountState = await fetchAccountState(provider, instance, builder);
    const ada = (await lovelaceForPermissions(builder, state)) - state.lovelace;
    await submit(
      await buildDeposit(builder, {
        state,
        payer: await payerOf(ownerAddress),
        deposit: { lovelace: ada },
      }),
      [owner],
      [instance.wallet.address, ownerAddress],
    );
    state = await fetchAccountState(provider, instance, builder);

    // "Subscribe" as one transaction: AddPermission, which spends the wallet
    // and reads the Settings, together with the proposal that makes the
    // merchant a member, which spends the Settings.
    const puller = paymentKeyHash(strangerAddress);
    const now = slotStart(builder, state.now);
    const timing = proposalTiming({
      validFrom: now,
      applyDelay: instance.params.applyDelayMs,
      ttlMs: 60_000,
    });
    const permission = permissionToData({
      puller,
      payee: strangerAddress,
      asset: { policyId: "ab".repeat(28), assetName: "745553444d" },
      amount: 20_000_000n,
      periodMs: 20_000,
      start: now,
      end: null,
      lastPeriod: NEVER_CHARGED,
    });
    const permissions = [...state.permissionsJson.map(plutusJsonToData), permission];
    const proposed = {
      current: state.settingsDatum.current,
      next: walletConfigToData({ members: membersWith(state, puller), threshold: 1 }),
      nextApply: timing.nextApply,
    };
    type Budgets = { wallet: Budget; pullPermissions: Budget; settings: Budget };
    const subscribeInOne = (budgets?: Budgets): PartEntry[] => [
      walletSpendParts(state, {
        redeemer: addPermissionRedeemer(),
        signer: instance.params.owner,
        continuation: walletOutput(state, state.value, walletDatumOf(state, permissions)),
        budgets,
      }),
      // The proposal, as the library's `proposeParts` writes it.
      spend.plutus({
        utxo: state.settingsUtxo,
        script: instance.settings.script,
        redeemer: {
          data: (tx) => proposeRedeemer(tx.output("settings")),
          exUnits: budgets?.settings,
        },
      }),
      output({
        label: "settings",
        address: state.settingsUtxo.output.address,
        value: state.settingsUtxo.output.amount,
        datum: { type: "inline", data: settingsDatumToData(proposed) },
      }),
      validity({ from: now, until: timing.untilMs }),
    ];

    // 1. The MeshJS builder keeps a UTxO that is spent out of the reference
    //    inputs, so the wallet no longer finds its Settings there and fails.
    await expect(
      buildUnsigned(builder, subscribeInOne(), await payerOf(ownerAddress)),
    ).rejects.toMatchObject({
      code: "EVALUATION_FAILED",
      message: expect.stringContaining(instance.wallet.scriptHash),
    });

    // 2. Built without evaluating, with the Settings UTxO put among the
    //    reference inputs by hand: the node refuses to run Plutus V3 scripts
    //    on a transaction whose reference inputs overlap its inputs.
    const blind = new TxBuilder({ network: builder.network, provider, evaluator: null });
    const budgets: Budgets = {
      wallet: { mem: 2_000_000, steps: 800_000_000 },
      pullPermissions: { mem: 2_000_000, steps: 800_000_000 },
      settings: { mem: 800_000, steps: 300_000_000 },
    };
    const payer = await payerOf(ownerAddress);
    const priced = await buildUnsigned(blind, subscribeInOne(budgets), payer);
    // One more reference input makes the transaction a little larger.
    const withMargin = await buildUnsigned(blind, subscribeInOne(budgets), payer, {
      fee: priced.fee + 20_000n,
    });
    const settingsRef = {
      transaction_id: state.settingsUtxo.input.txHash,
      index: state.settingsUtxo.input.outputIndex,
    };
    const overlapping = structuredClone(withMargin.built.prototype);
    overlapping.body.reference_inputs = [settingsRef];
    const signed = await owner.signTx(core.transactionPrototypeToHex(overlapping), true);
    const refusal = await provider.submitTx(signed).then(
      () => null,
      (error: unknown) => (typeof error === "string" ? error : JSON.stringify(error)),
    );
    expect(refusal).toMatch(/ReferenceInputsNotDisjointFromInputs/);

    // 3. The rule is about scripts, not about the ledger at large: a plain
    //    payment that also reads the UTxO it spends is accepted.
    const plainPayer = await payerOf(strangerAddress);
    const pricedPlain = await buildUnsigned(
      builder,
      [output({ address: strangerAddress, value: { lovelace: 3_000_000n } })],
      plainPayer,
    );
    const plain = await buildUnsigned(
      builder,
      [output({ address: strangerAddress, value: { lovelace: 3_000_000n } })],
      plainPayer,
      { fee: pricedPlain.fee + 10_000n },
    );
    const selfReading = structuredClone(plain.built.prototype);
    selfReading.body.reference_inputs = [selfReading.body.inputs[0]!];
    const txHash = await provider.submitTx(
      await stranger.signTx(core.transactionPrototypeToHex(selfReading), true),
    );
    await waitForTx(provider, txHash, undefined, 120_000);

    // Nothing of the attempt reached the account.
    const after = await fetchAccountState(provider, instance, builder);
    expect(after.permissions).toEqual([]);
    expect(after.pendingMembers).toBeNull();
  }, 300_000);
});
