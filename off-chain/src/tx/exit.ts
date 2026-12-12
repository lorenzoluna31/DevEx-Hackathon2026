import { referenceInput, type TxBuilder, type UTxO } from "@meshsdk/core";
import { closeParts, walletCloseParts } from "@contracts-library/meshjs";

import { type AccountInstance, WALLET_TOKEN_NAME } from "../account.js";
import { OneSignError } from "../errors.js";
import { type AccountState, findWalletUtxo } from "../state.js";
import { buildUnsigned, type Payer, type UnsignedTx } from "./common.js";

// Closing an account: two transactions, in this order:
//
//   1. `buildCloseWallet`: burns the wallet NFT, deregisters `pull_permissions`
//      and `owner_deposit` (returning both 2 ADA stake deposits and all wallet
//      funds to the owner), and references the Settings UTxO to prove the owner
//      is the only remaining member.
//   2. `buildCloseSettings`: burns the Settings NFT and returns its min-ADA to
//      the owner. Must ONLY run after the Smart Wallet is closed on chain.
//
// This module has no Node-only dependencies.

export type CloseWalletInput = {
  state: AccountState;
  /** The owner: pays the fee and receives all wallet funds + stake deposits. */
  payer: Payer;
};

/**
 * Build the transaction that closes the Smart Wallet (`Close`).
 *
 * Refuses unless `state.members` is `[owner]` and `state.pendingMembers` is
 * `null` (`pull_permissions` and the wallet both require this on chain).
 */
export async function buildCloseWallet(
  builder: TxBuilder,
  input: CloseWalletInput,
): Promise<UnsignedTx> {
  const { state } = input;
  const { instance } = state;
  const owner = instance.params.owner;
  if (
    state.members.length !== 1 ||
    state.members[0] !== owner ||
    state.pendingMembers !== null
  ) {
    throw new OneSignError(
      "INVALID_ARGUMENT",
      "Remove all other members and wait for any pending change before closing the wallet",
    );
  }
  const parts = [
    walletCloseParts({
      script: instance.wallet.script,
      walletTokenName: WALLET_TOKEN_NAME,
      walletUtxo: state.walletUtxo,
      admin: { kind: "key", hash: owner },
      deregisterScripts: [instance.pullPermissions.script, instance.ownerDeposit.script],
    }),
    referenceInput({ utxo: state.settingsUtxo }),
  ];
  return buildUnsigned(builder, parts, input.payer);
}

export type CloseSettingsInput = {
  instance: AccountInstance;
  settingsUtxo: UTxO;
  /** The owner: pays the fee and receives the Settings UTxO's min-ADA. */
  payer: Payer;
  /**
   * Safety guard: Settings must never be closed while the Smart Wallet still
   * exists on chain. Set to `false` when the caller has already confirmed the
   * wallet close; omit to verify via `builder.provider`.
   */
  walletStillExists?: boolean;
};

/**
 * Build the transaction that closes the account's Settings (`Close`).
 *
 * Refuses if the Smart Wallet still exists (or cannot be confirmed closed),
 * because closing Settings first would leave the wallet without a Settings UTxO.
 */
export async function buildCloseSettings(
  builder: TxBuilder,
  input: CloseSettingsInput,
): Promise<UnsignedTx> {
  if (input.walletStillExists === true) {
    throw new OneSignError(
      "INVALID_ARGUMENT",
      "Close the Smart Wallet before closing its Settings",
    );
  }
  if (input.walletStillExists !== false) {
    if (builder.provider === undefined) {
      throw new OneSignError(
        "INVALID_ARGUMENT",
        "Confirm that the Smart Wallet has been closed (walletStillExists: false) before closing Settings",
      );
    }
    const walletUtxo = await findWalletUtxo(builder.provider, input.instance);
    if (walletUtxo !== undefined) {
      throw new OneSignError(
        "INVALID_ARGUMENT",
        "Close the Smart Wallet before closing its Settings",
      );
    }
  }
  const parts = closeParts({
    script: input.instance.settings.script,
    settingsUtxo: input.settingsUtxo,
    applyAuth: { kind: "key", hash: input.instance.params.owner },
  });
  return buildUnsigned(builder, parts, input.payer);
}
