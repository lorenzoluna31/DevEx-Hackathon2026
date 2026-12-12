import type { DurationPart, DurationUnit } from "@/lib/format";

import type { Messages } from "./es";

// Every word the app shows, in English. The keys are those of `es.ts`.

const UNITS: Record<DurationUnit, [one: string, many: string]> = {
  week: ["week", "weeks"],
  day: ["day", "days"],
  hour: ["h", "h"],
  minute: ["min", "min"],
  second: ["s", "s"],
};

const duration = (parts: readonly DurationPart[]) =>
  parts.map(({ count, unit }) => `${count} ${UNITS[unit][count === 1 ? 0 : 1]}`).join(" ");

export const en: Messages = {
  locale: "en-US",

  common: {
    appName: "OneSign",
    close: "Close",
    cancel: "Cancel",
    retry: "Try again",
    continue: "Continue",
    loading: "Loading…",
    refresh: "Refresh",
    merchant: (shortKey: string) => `Merchant ${shortKey}`,
    period: (number: number) => `Period ${number}`,
    viewInExplorer: "View in explorer",
    copied: "Copied",
  },

  format: {
    duration,
    every: (parts: readonly DurationPart[]) => `every ${duration(parts)}`,
    ago: (parts: readonly DurationPart[]) => `${duration(parts)} ago`,
    justNow: "just now",
  },

  nav: {
    label: "Sections",
    wallet: "My wallet",
    merchant: "Merchant",
    security: "Security",
    playground: "Playground",
  },

  views: {
    wallet: "Your balance, who may charge you and what they charged.",
    merchant: "Your permission on a customer's account, and each period's charge.",
    security: "What a merchant or a stranger can try, and what stops it.",
    playground: "Every component in every state, with sample data.",
  },

  header: {
    language: "Language",
    theme: { dark: "Switch to the dark theme", light: "Switch to the light theme" },
    connect: "Connect wallet",
    network: {
      live: "Preprod · Live",
      connecting: "Preprod · Connecting",
      offline: "Preprod · Offline",
      unconfigured: "Preprod · No provider",
    },
    block: (height: string) => `Latest block: ${height}`,
  },

  wallet: {
    title: "Connect wallet",
    intro:
      "Pick a wallet installed in this browser. OneSign reads your address and your balance, and asks you for one signature per transaction: your keys never leave the wallet.",
    none: "No wallet was found in this browser. Install Lace, Eternl or Nami, switch it to preprod and look again.",
    rescan: "Look again",
    connecting: (name: string) => `Approve the connection in ${name}…`,
    connected: (name: string) => `Wallet connected: ${name}`,
    disconnected: "Wallet disconnected",
    wrongNetwork: "That wallet is on mainnet. Switch it to Preprod and connect it again.",
    menu: "Connected wallet",
    copyAddress: "Copy address",
    copyFailed: "Could not copy. Select the text and copy it by hand.",
    disconnect: "Disconnect",
    balance: "Balance",
    tusdm: "Test tUSDM",
  },

  setup: {
    providerTitle: "The chain reader is not set up",
    missingKey:
      "Copy frontend/.env.example to frontend/.env, fill in VITE_PROVIDER_API_KEY with a preprod key and run just frontend again.",
    unknownProvider: (value: string) =>
      `VITE_PROVIDER says "${value}". The providers this app knows are demeter and blockfrost.`,
    wrongNetwork:
      "The Blockfrost key is not for preprod: a preprod project id starts with \"preprod\".",
    blueprintTitle: "This build has no validators",
    blueprintBody:
      "Without the on-chain blueprint the addresses of an account cannot be derived. Run just build at the root of the repository and reload the page.",
  },

  noAccount: {
    title: "You do not have a OneSign account yet",
    pitch:
      "OneSign is direct debit for Cardano: you let a merchant charge you up to an amount each period, and you revoke it with one signature.",
    create: "Create account",
    haveOne: "Already have an account?",
    saved: "Accounts you already loaded in this browser",
    paste: "Paste the account's data",
    demo: "See the demo account",
    facts: [
      {
        title: "A capped charge",
        body: "The merchant charges on its own, up to an amount each period. Not a unit more.",
      },
      {
        title: "You revoke with one signature",
        body: "The permission stops holding as soon as the revocation is in a block.",
      },
      {
        title: "Your money stays with you",
        body: "It stays in your Smart Wallet until the day of the charge, and works for any other payment.",
      },
    ],
  },

  accountForm: {
    label: "Account data",
    placeholder: '{ "owner": "…", "settingsSeed": { … }, "walletSeed": { … }, … }',
    help: "The account's parameters as JSON, or the whole of deployments/preprod.json. They are public chain data: no key is in them.",
    submit: "Read account",
    saved: "Account loaded",
    problems: {
      notJson: "That is not JSON. Paste the whole file, from the first brace to the last.",
      notAnAccount:
        "The parameters of an account are missing: owner, settingsSeed, walletSeed, applyDelayMs, minPeriodMs and maxPermissions.",
      wrongNetwork: "That record is for another network. This app reads preprod.",
      addressMismatch:
        "The record's address or script hashes do not match what its parameters and this build's validators derive.",
      invalidParameters: "The account's parameters are not valid.",
      blueprintMissing:
        "This build has no validators, so the account cannot be derived. Run just build and reload.",
    },
  },

  createAccount: {
    title: "Create your OneSign account",
    intro:
      "Two transactions, both signed by you, one after the other. Neither gives anyone a permission.",
    steps: {
      settings: {
        title: "Create the settings",
        body: "Launches your account's Settings: the list of who may sign a spend, which starts with you alone.",
      },
      wallet: {
        title: "Create the Smart Wallet",
        body: "Creates your wallet with its two rules: pull_permissions decides who charges, how much and when; owner_deposit lets only you deposit.",
      },
    },
    after: "Then you deposit tUSDM and ADA, and you can subscribe to a plan.",
    submit: "Create account",
    resume:
      "An account of yours is half made: its settings are on chain and its Smart Wallet is still to be created.",
    running: "Creating your account",
    done: "Account created",
    seedRetry:
      "Someone registered one of the account's scripts first. Trying again from another UTxO: the wallet will ask for one more signature.",
  },

  account: {
    label: "OneSign account",
    active: "Active",
    address: "Smart Wallet",
    copyAddress:
      "Copy the Smart Wallet address. Only to look it up: funds enter with Deposit, and a plain transfer to it is lost for good",
    openAddress: "See the Smart Wallet on the explorer",
    forget: "Use another account",
    download: "Download the account",
    downloadHint:
      "The account's parameters, as a file. They are kept in this browser alone: with the file, the account opens in any other.",
    keepFile:
      "The account's file was downloaded. Keep it: it is the only way to open this account in another browser.",
    confirmRemove:
      "Forget this account in this browser? Without its file, the app cannot open it again. Its funds and permissions stay on chain.",
    confirmReplace:
      "An account with this address is already kept, with other parameters. Replace it with the one pasted?",
    close: {
      button: "Close account",
      title: "Close your OneSign account",
      body: "Closes the Smart Wallet and Settings, returning all remaining funds and the 4 ADA of stake deposits to your wallet. Takes two signatures.",
      needSoleMember: "Before closing the account, revoke all permissions and remove all other merchants from members (with no pending change).",
      submit: "Close account",
      running: "Closing the account",
      done: "Account closed: funds returned to your wallet",
      finishTitle: "Was this account being closed?",
      finishBody:
        "If its Smart Wallet was closed and the second signature was not given, its Settings still holds some ADA. Finish the close to get it back.",
      finish: "Finish closing",
    },
    notFoundTitle: "That account is not on preprod",
    notFoundBody:
      "The chain was read and no Smart Wallet has these parameters. The account may belong to another network, or it was closed.",
    errorTitle: "The account could not be read",
    stale: "The refresh failed. This is the last reading.",
  },

  balance: {
    title: "Total balance",
    ada: "ADA in the account",
    permissions: "Permissions",
    permissionsOf: (count: number, max: number) => `${count} of ${max}`,
    deposit: "Deposit",
    pay: "Pay someone",
    updated: (ago: string) => `Updated ${ago}`,
  },

  deposit: {
    title: "Deposit into your account",
    amount: "Amount in tUSDM",
    ada: "ADA for the account (optional)",
    adaHint: "Left empty, the deposit adds the ADA the account needs to hold its permissions.",
    help: "Only you can deposit: owner_deposit requires your signature.",
    submit: "Deposit",
    inWallet: (amount: string) => `Your wallet holds ${amount} tUSDM.`,
    preview: (amount: string) => `You will deposit: ${amount}`,
    tooMuch: "That is more than your wallet holds.",
    running: (amount: string) => `Depositing ${amount}`,
    done: "Deposit confirmed",
  },

  pay: {
    title: "Pay someone",
    recipient: "Recipient address",
    amount: "Amount in tUSDM",
    ada: "ADA (optional)",
    adaAvailable: (amount: string) => `Your account holds ${amount}.`,
    preview: (amount: string) => `You will pay: ${amount}`,
    help: "It leaves your account with your signature. The permissions do not change.",
    submit: "Pay",
    available: (amount: string) => `Your account holds ${amount} tUSDM.`,
    notAnAmount: "Type an amount, for example 12.5.",
    tooMuch: "That is more than the account holds.",
    notAnAddress: "That does not look like a Cardano address.",
    notTestnet: "That address is not of a test network: it has to start with addr_test1.",
    scriptAddress:
      "That is a script address, such as a OneSign account's Smart Wallet: what is sent there may never be spent. Pay the person's own wallet address.",
    running: (amount: string) => `Paying ${amount}`,
    done: "Payment confirmed",
  },

  permissions: {
    title: "Charge permissions",
    empty: "Nobody can charge you yet. When you subscribe to a plan, its permission shows up here.",
    amountEvery: (amount: string, every: string) => `${amount} ${every}`,
    nextCharge: "Next charge",
    lastCharge: "Last charge",
    status: {
      chargeable: "The merchant can charge now",
      closesIn: (countdown: string) => `The period closes in ${countdown}`,
      opensIn: (countdown: string) => `In ${countdown}`,
      startsIn: (countdown: string) => `Starts in ${countdown}`,
      ended: "The permission has ended",
      notMember: "Cannot charge on its own yet",
      notMemberHint:
        "The member change still needs to be applied (or another existing member must co-sign). If you abandoned the subscription, revoke this permission.",
    },
    lastNever: "Not charged yet",
    revoke: "Revoke",
    finish: "Finish activating",
    badges: {
      active: "Active",
      charged: "Charged",
      pending: "Pending",
      ended: "Ended",
      revoked: "Revoked",
    },
    pending: {
      title: "A change of members is pending",
      adds: (name: string) => `${name} will be able to charge once it is applied.`,
      removes: (name: string) => `${name} stops being a member once it is applied.`,
      appliesIn: (countdown: string) => `Can be applied in ${countdown}`,
      ready: "Ready to apply",
      apply: "Apply",
      applying: "Applying the change of members",
      applied: "Change of members applied",
    },
    leftover: {
      title: (name: string) => `${name} is still a member of the account`,
      body: "It holds no permission any more, so it cannot charge. The change of members that takes it out is still to be proposed.",
      action: "Take it out of the members",
    },
    membersPreview: {
      current: "Current members",
      proposed: "Members to be proposed",
      owner: "You (owner)",
      unknown: "Unknown key (no permission)",
    },
  },

  revoke: {
    title: (name: string) => `Revoke the permission of ${name}`,
    body: (name: string) =>
      `With your signature, ${name} can no longer charge you, at once. Then it is taken out of your account's members, with two more signatures.`,
    steps: {
      revoke: {
        title: "Revoke the permission",
        body: "It holds from the block it lands in. No money moves.",
      },
      propose: {
        title: "Propose the change of members",
        body: "Proposes the list of members without the merchant.",
      },
      wait: (delay: string) => ({
        title: `Wait ${delay}`,
        body: "It is your account's safety delay.",
      }),
      apply: {
        title: "Apply the change",
        body: "The merchant stops being a member of your account.",
      },
    },
    submit: "Revoke",
    revoked: "Revoked. The merchant can no longer charge.",
    rest: "What is left takes it out of your account's members: two more signatures and the safety delay.",
    running: (name: string) => `Revoking the permission of ${name}`,
    done: (name: string) => `${name} is no longer a member of your account`,
  },

  plans: {
    title: "Available plans",
    hint: "The plans of the demo's two merchants.",
    subscribe: "Subscribe",
    subscribed: "Active",
    inProgress: "In progress",
    otherTerms: "This merchant already holds another permission with different terms. Revoke it first to subscribe to this plan.",
    needAccount: "You need a OneSign account to subscribe.",
  },

  subscribe: {
    title: (name: string) => `Subscribe to ${name}`,
    summary: (amount: string, every: string) =>
      `${amount} ${every}. The merchant charges by itself, up to that amount each period, and you revoke it whenever you want.`,
    steps: {
      addPermission: {
        title: "Give the permission",
        body: "AddPermission adds the permission to your account. No money moves.",
      },
      propose: {
        title: "Propose the merchant as a member",
        body: "propose asks to add the merchant's key to your account's members.",
      },
      wait: (delay: string) => ({
        title: `Wait ${delay}`,
        body: "It is your account's safety delay. Until it passes, the merchant cannot charge on its own.",
      }),
      apply: {
        title: "Apply the change",
        body: "apply makes the merchant a member. From here on it can charge the current period.",
      },
    },
    submit: "Start",
    signatures:
      "Three signatures, one per transaction. You can close this window: what was done stays on chain and is picked up from there.",
    starts: (clock: string, countdown: string) =>
      `The first period starts at ${clock}, in ${countdown}: by then the merchant will be able to charge.`,
    startsAt: (when: string) => `The first period starts on ${when}.`,
    running: (name: string) => `Subscribing to ${name}`,
    done: (name: string) => `Subscription active: ${name} can charge now`,
    active: "Subscription active. The merchant can charge every period, until you revoke it.",
  },

  stepper: {
    done: "Done",
    active: "In progress",
    pending: "Pending",
    failed: "Failed",
  },

  history: {
    title: "History",
    empty: "This account has no transactions yet.",
    latest: (count: number) => `Showing the latest ${count} transactions.`,
    error: "The history could not be read.",
    openTx: "View the transaction in the explorer",
    kinds: {
      created: "Account created",
      deposit: "Deposit",
      charge: (name: string) => `Charge by ${name}`,
      payment: "Payment",
      paymentTo: (address: string) => `Payment to ${address}`,
      permissionAdded: (name: string) => `Permission for ${name}`,
      permissionRevoked: (name: string) => `Permission of ${name} revoked`,
      other: "Account transaction",
    },
  },

  chart: {
    title: "Charges per period",
    subtitle: (name: string) => `${name}: what was charged against the permission's limit`,
    charged: "Charged",
    limit: "Limit",
    empty: "Once a merchant holds a permission, every period and what it charged shows up here.",
    choose: "Permission",
    period: "Period",
    summary: (amount: string, charged: number, shown: number) =>
      `Charged ${amount} in ${charged} of ${shown === 1 ? "1 period" : `${shown} periods`}`,
    lost: "Periods that go uncharged are lost: the merchant cannot charge them later.",
    skipped: (count: number) =>
      count === 1 ? "1 uncharged period is not shown." : `${count} uncharged periods are not shown.`,
    skippedTick: "…",
    lostState: "Lost",
    open: "Open",
    chargedPeriods: "Periods charged",
    lostPeriods: "Periods lost",
    of: (shown: number) => `of ${shown}`,
    unit: (period: string, cap: string) => `Each cell is a period of ${period}, capped at ${cap}.`,
  },

  merchant: {
    customer: {
      title: "Customer",
      label: "The customer's Smart Wallet",
      choose: "Pick an account",
      pasteLabel: "Address or account data",
      pastePlaceholder: "addr_test1…  or the account's JSON",
      help: "Paste the address of a customer you already loaded, or the public data of their account.",
      submit: "Read account",
      unknownAddress:
        "The data of that account is not here. Ask the customer for their account's parameters and paste them.",
      empty: "Pick or paste a customer's account to see your permission.",
      remove: "Remove this account from the list",
    },
    permission: {
      title: "Your permission",
      all: "Permissions of this account",
      connect: "Connect the merchant's wallet to see your permission and charge it.",
      none: "This wallet holds no permission on this account.",
      noneAtAll: "This account has not given anyone a permission yet.",
      noneTitle: "No permission on this account",
      noneBody: "Once the customer subscribes to your plan, your permission shows up here.",
      revokedTitle: "The customer revoked your permission",
      revokedBody: (when: string) => `It was on ${when}. From that block on you cannot charge.`,
      chargeNothing: "Charge",
      balance: "Account balance",
      chargeableNow: "Chargeable now",
      closesIn: (countdown: string) => `Closes in ${countdown}`,
      nextIn: (countdown: string) => `Next in ${countdown}`,
      charge: (amount: string) => `Charge ${amount}`,
      charging: (amount: string) => `Charging ${amount}`,
      charged: (amount: string, period: number) => `Charge confirmed: ${amount}, period ${period}`,
    },
    reasons: {
      connect: "Connect the merchant's wallet.",
      notMember:
        "You are not a member of this account yet: the customer has to apply the change of members.",
      insufficient: (held: string) =>
        `The account cannot cover this charge: it holds ${held}.`,
      insufficientAda: (missing: string) =>
        `The account needs ${missing} more for the next datum's min-ADA. The owner must deposit a little more ADA.`,
      sample: "Sample data: this button sends nothing.",
    },
    charges: {
      title: "Charges made",
      empty: "This permission has not been charged yet.",
    },
  },

  security: {
    intro: {
      title: "What protects a wallet",
      body: "The money never leaves the payer's Smart Wallet until the moment it is charged. A merchant holds a permission, not the money: once per period it may move one capped amount of one token to one address. Three layers check every transaction, and each of them refuses on its own.",
      cast: "In the examples, A is the one who pays, B and C are merchants and D has nothing to do with the wallet.",
    },
    layers: {
      ours: {
        name: "pull_permissions and owner_deposit",
        owner: "This project's",
        body: "Who may move how much, when and where to, and how the list of permissions may change.",
      },
      library: {
        name: "Smart Wallet and Settings",
        owner: "IOG's ContractsLibrary v0.2.0",
        body: "That a member of the wallet signed, and that every delegated script was run.",
      },
      ledger: {
        name: "The ledger",
        owner: "Cardano",
        body: "Signatures, the validity interval against the current slot, and that every input exists and is spent once.",
      },
      title: "Three layers check every transaction",
    },
    hero: {
      tested: (count: number) => `${count} attacks tested.`,
      refused: (count: number) => `${count} refused by the node.`,
      refusedBy: "What refused them",
      overlap: "Some are stopped by two layers at once.",
    },
    attacksTitle: "Attacks tried against a node",
    attacksNote:
      "Each one is a whole transaction, signed and submitted to a devnet. The node refuses it and says who did.",
    attackLabel: "Attack",
    ruleLabel: "Closed by",
    refusedLabel: "Refused by",
    refusers: {
      pullPermissions: "pull_permissions",
      ownerDeposit: "owner_deposit",
      smartWallet: "Smart Wallet",
      settings: "Settings",
      ledger: "The ledger",
    },
    rejected: "Refused",
    attacks: {
      doubleCharge: {
        attack: "B charges twice in the same period.",
        rule: "The period of a charge must come after the last one charged.",
      },
      overcharge: {
        attack: "B charges 25 tUSDM with a permission of 20.",
        rule: "The wallet loses exactly the amount of the permission, not one unit more.",
      },
      otherAddress: {
        attack: "B sends the charge to its own address instead of the agreed one.",
        rule: "The payment goes to the address written in the permission.",
      },
      untaggedPayment: {
        attack: "The payment does not carry the tag of the wallet charged, or carries another's.",
        rule: "The payment's datum is the reference of the wallet UTxO it was taken from.",
      },
      feeFromWallet: {
        attack: "B pays the transaction fee with the wallet's ADA.",
        rule: "Everything but the amount stays in the wallet, ADA included.",
      },
      pastPeriod: {
        attack: "B sets the clock back to charge a period it let pass.",
        rule: "Both bounds of the validity range fall in one period, and the ledger accepts the transaction only while that range holds the current slot.",
      },
      rewritePermission: {
        attack: "B raises its amount or changes the payment address inside its own charge.",
        rule: "A charge changes the last period charged and nothing else of the permission.",
      },
      doubleSatisfaction: {
        attack: "B charges two wallets in one transaction and makes a single payment.",
        rule: "Each wallet needs a payment tagged with its own UTxO.",
      },
      otherMember: {
        attack: "C, a member of the wallet, charges B's permission.",
        rule: "The merchant that permission was given to has to sign.",
      },
      ownerRedeemers: {
        attack: "B adds a permission, removes C's or pays itself everything, without A's signature.",
        rule: "Adding a permission, revoking one and spending all need A's signature.",
      },
      stranger: {
        attack: "D, who is not a member, tries to charge.",
        rule: "A spend from the wallet needs a member's signature, and a charge needs a permission too.",
      },
      strangerDeposit: {
        attack: "D deposits, or makes an empty deposit to replace the wallet's UTxO.",
        rule: "A deposit needs A's signature.",
      },
      deregister: {
        attack: "D deregisters pull_permissions in a transaction that does not touch the wallet.",
        rule: "The deregistration holds only while the script leaves the wallet, and only if no merchant is left among the members.",
      },
      afterRevoke: {
        attack: "B charges after A revoked its permission.",
        rule: "No permission, no charge; and a charge built before the revocation spends a UTxO that is gone.",
      },
      afterEnd: {
        attack: "C charges after the end of its plan.",
        rule: "The validity of a charge ends before the end of the permission.",
      },
    },
    allowed: {
      badge: "Allowed",
      title: "Two merchants, one wallet",
      body: "B and C charge in the same period, each its own permission. The wallet goes from 100 to 80 to 70 tUSDM and keeps all its ADA.",
    },
    cheat: {
      title: "Try to cheat",
      body: "Each button builds a cheating transaction, signs it with the merchant's wallet and really submits it to preprod. The node refuses it, and here you see what stopped it. It costs nothing: a refused transaction reaches no block.",
      account: (address: string) => `Against the account ${address}, the one picked in Merchant.`,
      noAccount: "Pick a customer's account in the Merchant view.",
      noPermission:
        "The connected wallet holds no permission on that account. Connect the merchant's wallet.",
      buttons: {
        chargeTwice: "Charge twice",
        charge25: "Charge 25",
        chargeElsewhere: "Charge another address",
      },
      chargeMore: (amount: string) => `Charge ${amount}`,
      questions: {
        chargeTwice: "Can it charge twice in a period?",
        charge25: "Can it charge more than its permission?",
        chargeElsewhere: "Can it send the charge to another address?",
      },
      running: {
        chargeTwice: "Attack: charge twice in the period",
        charge25: "Attack: charge more than the permission",
        chargeElsewhere: "Attack: charge another address",
      },
      blockers: {
        notChargedYet:
          "This period was not charged yet. Charge it from Merchant, then try to charge it again.",
        nothingMoreToTake:
          "The account holds no more than the permission's amount: there is nothing more to try to take.",
        noOtherAddress: "There is no other address to send the charge to.",
      },
      result: {
        refused: "Refused by the node",
        accepted: "The node ACCEPTED the transaction",
        acceptedBody: "This must never happen: it would be a hole in the contract. Keep the hash.",
        what: {
          chargeTwice: (period: number) => `A second charge of period ${period}.`,
          charge25: (tried: string, limit: string) => `A charge of ${tried} with a permission of ${limit}.`,
          chargeElsewhere: (address: string) =>
            `A charge paid to ${address} instead of the permission's address.`,
        },
        unchanged: (amount: string) => `The account's balance did not change: ${amount} before and after.`,
        changed: (before: string, after: string) =>
          `The account's balance went from ${before} to ${after}.`,
      },
    },
  },

  technical: {
    summary: "Technical detail",
    merchantKey: "Merchant's key",
    payee: "Payee address",
    copy: (what: string) => `Copy: ${what.toLowerCase()}`,
    open: (what: string) => `See on the explorer: ${what.toLowerCase()}`,
  },

  toasts: {
    region: "Notifications",
    dismiss: "Dismiss",
    technical: "Technical detail",
  },

  tx: {
    phase: {
      preparing: "Building the transaction…",
      waitingChain: "Waiting for the chain…",
      signing: "Sign in your wallet…",
      submitting: "Submitting to preprod…",
      confirming: "Confirming…",
    },
    gate: {
      noProvider: "The provider has to be set up before a transaction can be sent.",
      connect: "Connect your wallet to sign.",
      wrongNetwork: "Switch your wallet to Preprod",
      noKey: "That wallet has no key of its own to sign with.",
      notOwner: "This account belongs to another wallet. Connect its owner's wallet to sign.",
      busy: "Another transaction is on its way. Wait for it to finish.",
    },
  },

  errors: {
    BLUEPRINT_MISSING:
      "This build has no validators. Run just build at the root of the repository and reload.",
    ACCOUNT_NOT_FOUND: "That account is not on preprod: no Smart Wallet has those parameters.",
    UNEXPECTED_DATUM:
      "The Smart Wallet is not laid out as OneSign makes it, so it is left alone rather than broken.",
    CREDENTIAL_ALREADY_REGISTERED:
      "Someone registered one of your account's scripts first. Try again: it is created from another UTxO and gets a new address.",
    NO_SEED_UTXO: "Your wallet has no UTxO to create the account from. Fund it with some test ADA.",
    INVALID_PERMISSION: "That permission is not valid and the contract would refuse it.",
    INSUFFICIENT_WALLET_ADA: (missing: string | null) =>
      missing === null
        ? "The account lacks the ADA to hold the change. Deposit a little more."
        : `The account lacks ${missing} tADA to hold the change. Deposit it first.`,
    INSUFFICIENT_WALLET_FUNDS: "The account does not hold enough.",
    NO_PERMISSION: "That wallet holds no permission on this account.",
    TERMS_MISMATCH:
      "This permission is not the merchant's plan: its payee, token, amount or period differ. It is not charged.",
    PERMISSION_NOT_STARTED: (countdown: string | null) =>
      countdown === null
        ? "The permission has not started yet."
        : `The permission has not started yet. It starts in ${countdown}.`,
    PERMISSION_ENDED: "The permission has ended: it cannot be charged any more.",
    PERIOD_ALREADY_CHARGED: (countdown: string | null) =>
      countdown === null
        ? "This period was already charged, and it was the last one."
        : `This period was already charged. The next one starts in ${countdown}.`,
    PERIOD_ENDING: (countdown: string | null) =>
      countdown === null
        ? "Too little of this period is left, and it was the last one."
        : `Too little of this period is left for the charge to reach a block. The next one starts in ${countdown}.`,
    NOT_A_MEMBER:
      "The merchant is not a member of the account yet: the change of members has to be applied.",
    MEMBERS_UNCHANGED: "Those are already the account's members: there is nothing to propose.",
    NO_PENDING_CHANGE: "No change of members is waiting to be applied.",
    TOO_EARLY_TO_APPLY: (countdown: string | null) =>
      countdown === null
        ? "The change cannot be applied yet."
        : `The change cannot be applied yet. ${countdown} to go.`,
    EXCESSIVE_FEE:
      "The fee or collateral computed from the provider's parameters exceeds the safety cap. The transaction was not sent to sign.",
    INVALID_ARGUMENT: "Some of the data is not valid.",
    providerUnreachable: "The preprod provider cannot be reached. Check your connection and the key in frontend/.env, then try again.",
    providerRejectedKey:
      "The provider refused the key. Check VITE_PROVIDER_API_KEY in frontend/.env: it must be a preprod key.",
    providerRateLimited: "The provider is limiting requests. Wait a few seconds.",
    providerFailed: (status: number) => `The provider answered with an error (${status}).`,
    providerBehind:
      "The provider does not show the latest confirmed transaction yet. Wait a few seconds and try again.",
    walletDeclined: "You declined the request in the wallet.",
    walletFailed: "The wallet did not answer as expected. Open it and try again.",
    signDeclined: "You cancelled the signature",
    missingSignatures: "The connected wallet is not the one that has to sign this transaction.",
    rejected: "The node refused the transaction. Nothing was changed.",
    rejectedBy: (who: string) => `${who} refused the transaction. Nothing was changed.`,
    rejectedByScript: "A contract refused the transaction. Nothing was changed.",
    rejectedByRule: (rule: string) =>
      `The ledger refused the transaction (${rule}). Nothing was changed.`,
    ledger: {
      outsideValidity:
        "The transaction arrived outside its validity window: it was signed late, or the period closed first. Nothing was changed; try again.",
      badInputs:
        "One of the transaction's inputs was already spent: the account or your wallet just changed. Try again.",
    },
    submitFailed: "The transaction could not be submitted. Try again: nothing is paid twice.",
    txExpired:
      "The transaction did not reach a block before it expired. Nothing was changed: try again.",
    txNotConfirmed:
      "Five minutes went by and the transaction is not on chain yet. It may still land: look it up in the explorer before repeating it.",
    walletEmpty:
      "No funds of your wallet were found on Preprod. Check that it is on Preprod (not Preview) and that it holds test ADA.",
    walletShort: (missing: string | null) =>
      missing === null
        ? "Your wallet does not hold enough for this transaction."
        : `Your wallet is ${missing} short for this transaction.`,
    noCollateral:
      "Your wallet has nothing to put up as collateral: it needs about 5 tADA free, without other tokens.",
    wouldBeRefused: "The contract would refuse this transaction, so it was not sent.",
    wouldBeRefusedBy: (who: string) => `${who} would refuse this transaction, so it was not sent.`,
    stateChanged: "The account or your wallet changed while the transaction was being built. Try again.",
    buildFailed: "The transaction could not be built.",
    aborted: "Operation stopped.",
    unknown: "Something failed and it is not clear what. Try again.",
  },
};
