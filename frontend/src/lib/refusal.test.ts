import { describe, expect, it } from "vitest";

import { SAMPLE_INSTANCE } from "@/dev/fixtures";

import { clip, errorText, nodeRefusal, scriptsOf } from "./refusal";

const scripts = scriptsOf(SAMPLE_INSTANCE);
const PULL = SAMPLE_INSTANCE.pullPermissions.scriptHash;
const WALLET = SAMPLE_INSTANCE.wallet.scriptHash;

// What a node writes when a script of a submitted transaction fails, as a
// Blockfrost-compatible provider hands it on: JSON inside JSON, so every
// quote of the node's own text arrives escaped.
const scriptFailure = (...hashes: string[]) =>
  JSON.stringify({
    data: {
      error: "Bad Request",
      message: JSON.stringify({
        contents: {
          contents: {
            contents: {
              era: "ShelleyBasedEraConway",
              error: [
                "ConwayUtxowFailure (UtxoFailure (UtxosFailure (ValidationTagMismatch (IsValid True) " +
                  `(FailedUnexpectedly (${hashes
                    .map(
                      (hash) =>
                        `PlutusFailure "The Plutus V3 script failed. The script hash is:ScriptHash \\"${hash}\\"" "hgCYrxoAAyNh"`,
                    )
                    .join(" :| [")})))))`,
              ],
              kind: "ShelleyTxValidationError",
            },
            tag: "TxValidationErrorInCardanoMode",
          },
          tag: "TxCmdTxSubmitValidationError",
        },
        tag: "TxSubmitFail",
      }),
      status_code: 400,
    },
    headers: {},
    status: 400,
  });

const ledgerFailure = (rule: string) =>
  JSON.stringify({
    data: {
      error: "Bad Request",
      message: JSON.stringify({
        contents: {
          contents: {
            contents: {
              era: "ShelleyBasedEraConway",
              error: [`ConwayUtxowFailure (UtxoFailure (${rule}))`],
              kind: "ShelleyTxValidationError",
            },
          },
        },
      }),
      status_code: 400,
    },
    status: 400,
  });

describe("errorText", () => {
  it("joins an error with the errors it was raised from", () => {
    const error = new Error("submit failed", { cause: new Error("inner", { cause: "the node said no" }) });
    expect(errorText(error)).toBe("submit failed inner the node said no");
  });

  it("takes the escaping off a text quoted inside another", () => {
    expect(errorText(scriptFailure(PULL))).toContain(`The script hash is:ScriptHash "${PULL}"`);
  });

  it("reads whatever is thrown", () => {
    expect(errorText({ code: 2, info: "declined" })).toBe('{"code":2,"info":"declined"}');
    expect(errorText(undefined)).toBe('""');
  });
});

describe("nodeRefusal", () => {
  it("names the script of ours that failed", () => {
    expect(nodeRefusal(errorText(scriptFailure(PULL)), scripts)).toEqual({
      by: "scripts",
      scripts: ["pullPermissions"],
      unknown: [],
    });
  });

  it("names every script the node blames, each once", () => {
    const text = errorText(scriptFailure(WALLET, PULL, PULL));
    expect(nodeRefusal(text, scripts)).toEqual({
      by: "scripts",
      scripts: ["pullPermissions", "smartWallet"],
      unknown: [],
    });
  });

  it("keeps the hash of a script it has no name for", () => {
    const other = "9".repeat(56);
    expect(nodeRefusal(errorText(scriptFailure(other)), scripts)).toEqual({
      by: "scripts",
      scripts: [],
      unknown: [other],
    });
  });

  it("finds our script by its hash when the node words the failure otherwise", () => {
    const text = `ValidationTagMismatch (IsValid True) … script ${PULL} failed`;
    expect(nodeRefusal(text, scripts)).toMatchObject({ by: "scripts", scripts: ["pullPermissions"] });
  });

  it("names the rule of the ledger when no script ran", () => {
    const outside = ledgerFailure(
      "OutsideValidityIntervalUTxO (ValidityInterval {invalidBefore = SJust (SlotNo 1), invalidHereafter = SJust (SlotNo 2)}) (SlotNo 3)",
    );
    expect(nodeRefusal(errorText(outside), scripts)).toEqual({
      by: "ledger",
      rule: "OutsideValidityIntervalUTxO",
    });
    const spent = ledgerFailure('BadInputsUTxO (fromList [TxIn (TxId {unTxId = SafeHash "ab"}) (TxIx 0)])');
    expect(nodeRefusal(errorText(spent), scripts)).toEqual({ by: "ledger", rule: "BadInputsUTxO" });
  });

  it("names a refusal of a certificate too", () => {
    const text =
      'ConwayCertsFailure (CertFailure (DelegFailure (StakeKeyRegisteredDELEG (ScriptHashObj (ScriptHash "ab")))))';
    expect(nodeRefusal(text, scripts)).toEqual({ by: "ledger", rule: "StakeKeyRegisteredDELEG" });
  });

  it("says a refusal it cannot name is one all the same", () => {
    expect(nodeRefusal("ConwayUtxowFailure (SomethingNew 3)", scripts)).toEqual({
      by: "ledger",
      rule: null,
    });
  });

  it("is not fooled by a failure that is not the ledger's", () => {
    expect(nodeRefusal("Network Error", scripts)).toBeNull();
    expect(nodeRefusal('{"status":403,"data":"Forbidden"}', scripts)).toBeNull();
  });
});

describe("clip", () => {
  it("shortens a long answer and flattens its lines", () => {
    const clipped = clip(`first\n  second ${"x".repeat(3_000)}`, 40);
    expect(clipped.startsWith("first second xxx")).toBe(true);
    expect(clipped).toHaveLength(41);
    expect(clipped.endsWith("…")).toBe(true);
  });

  it("leaves a provider's key out of what is shown", () => {
    const demeter = "POST https://dmtr_blockfrost1abcdefghij.cardano-preprod.blockfrost-m1.demeter.run/api/v0/tx/submit";
    expect(clip(demeter)).toBe(
      "POST https://<key>.cardano-preprod.blockfrost-m1.demeter.run/api/v0/tx/submit",
    );
    expect(clip("project_id: preprodAbCdEfGhIjKlMnOpQrStUvWxYz012345")).toBe("project_id: preprod<key>");
  });
});
