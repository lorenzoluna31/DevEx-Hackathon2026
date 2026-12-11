// The attacks of docs/security.md, as the security view lists them: which
// attempt, and what refused it on a real node. The words are in `i18n/`; the
// facts here follow the table of docs/security.md row by row.

/** What refuses a transaction. */
export type Refuser =
  /** `pull_permissions`, this project's validator. */
  | "pullPermissions"
  /** `owner_deposit`, this project's validator. */
  | "ownerDeposit"
  /** The Smart Wallet of ContractsLibrary: its M-of-N floor. */
  | "smartWallet"
  /** A rule of the Cardano ledger, before any script runs. */
  | "ledger";

export const ATTACK_IDS = [
  "doubleCharge",
  "overcharge",
  "otherAddress",
  "untaggedPayment",
  "feeFromWallet",
  "pastPeriod",
  "rewritePermission",
  "doubleSatisfaction",
  "otherMember",
  "ownerRedeemers",
  "stranger",
  "strangerDeposit",
  "deregister",
  "afterRevoke",
  "afterEnd",
] as const;
export type AttackId = (typeof ATTACK_IDS)[number];

export type Attack = {
  id: AttackId;
  /** Its number in docs/security.md. */
  number: number;
  refusedBy: readonly Refuser[];
  /** The ledger rule the node named, when the ledger refused it. */
  ledgerRule?: string;
};

export const ATTACKS: readonly Attack[] = [
  { id: "doubleCharge", number: 1, refusedBy: ["pullPermissions"] },
  { id: "overcharge", number: 2, refusedBy: ["pullPermissions"] },
  { id: "otherAddress", number: 3, refusedBy: ["pullPermissions"] },
  { id: "untaggedPayment", number: 4, refusedBy: ["pullPermissions"] },
  { id: "feeFromWallet", number: 5, refusedBy: ["pullPermissions"] },
  {
    id: "pastPeriod",
    number: 6,
    refusedBy: ["ledger", "pullPermissions"],
    ledgerRule: "OutsideValidityIntervalUTxO",
  },
  { id: "rewritePermission", number: 7, refusedBy: ["pullPermissions"] },
  { id: "doubleSatisfaction", number: 8, refusedBy: ["pullPermissions"] },
  { id: "otherMember", number: 9, refusedBy: ["pullPermissions"] },
  { id: "ownerRedeemers", number: 10, refusedBy: ["pullPermissions"] },
  { id: "stranger", number: 11, refusedBy: ["smartWallet", "pullPermissions"] },
  { id: "strangerDeposit", number: 12, refusedBy: ["ownerDeposit"] },
  { id: "deregister", number: 13, refusedBy: ["pullPermissions"] },
  {
    id: "afterRevoke",
    number: 14,
    refusedBy: ["pullPermissions", "ledger"],
    ledgerRule: "BadInputsUTxO",
  },
  { id: "afterEnd", number: 15, refusedBy: ["pullPermissions"] },
];

/**
 * The three attempts the security view will let a person make against a real
 * wallet (docs/design.md, section 5, step 4), each with the attack it repeats.
 */
export const CHEATS = [
  { id: "chargeTwice", attack: "doubleCharge" },
  { id: "charge25", attack: "overcharge" },
  { id: "chargeElsewhere", attack: "otherAddress" },
] as const satisfies readonly { id: string; attack: AttackId }[];
export type CheatId = (typeof CHEATS)[number]["id"];
