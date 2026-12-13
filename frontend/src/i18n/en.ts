import type { DurationPart, DurationUnit } from "@/lib/format";

import type { Messages } from "./es";

// Every word the app shows, in English. The keys are those of `es.ts`, and
// the same rule holds: no word of the protocol outside `technical` and `setup`.

const UNITS: Record<DurationUnit, [one: string, many: string]> = {
  week: ["week", "weeks"],
  day: ["day", "days"],
  hour: ["hour", "hours"],
  minute: ["minute", "minutes"],
  second: ["second", "seconds"],
};

const duration = (parts: readonly DurationPart[]) =>
  parts.map(({ count, unit }) => `${count} ${UNITS[unit][count === 1 ? 0 : 1]}`).join(" and ");

export const en: Messages = {
  locale: "en-US",

  common: {
    appName: "OneSign",
    close: "Close",
    cancel: "Cancel",
    retry: "Try again",
    continue: "Continue",
    back: "Back",
    done: "Done",
    skip: "Not now",
    loading: "Loading…",
    refresh: "Refresh",
    copied: "Copied",
    copy: "Copy",
    moreDetails: "More details",
    viewInExplorer: "View in the explorer",
    lessDetails: "Fewer details",
    merchant: (shortKey: string) => `Merchant ${shortKey}`,
  },

  format: {
    duration,
    every: (parts: readonly DurationPart[]) => `every ${duration(parts)}`,
    ago: (parts: readonly DurationPart[]) => `${duration(parts)} ago`,
    justNow: "just now",
    per: {
      minute: "a minute",
      day: "a day",
      week: "a week",
      month: "a month",
    },
    today: (clock: string) => `today ${clock}`,
    yesterday: (clock: string) => `yesterday ${clock}`,
    tomorrow: (clock: string) => `tomorrow ${clock}`,
    inTime: (countdown: string) => `in ${countdown}`,
    now: "now",
  },

  money: {
    testDollars: "test USDM",
    dollars: "test dollars",
    testFaucet: "test TEST",
    unknownToken: "unknown token",
    ada: "ADA for fees",
  },

  nav: {
    label: "Sections",
    skip: "Skip to content",
    home: "Home",
    subscriptions: "Subscriptions",
    activity: "Activity",
    business: "My business",
    playground: "Playground",
    menu: "Menu",
  },

  header: {
    language: "Language",
    theme: { dark: "Switch to dark mode", light: "Switch to light mode" },
    connect: "Connect wallet",
    connectShort: "Connect",
    network: {
      live: "Test network · Online",
      connecting: "Test network · Connecting",
      offline: "Test network · Offline",
      unconfigured: "Test network · Not set up",
    },
    menu: "Your account and your wallet",
  },

  testnet: {
    banner: "Test network: the money is not real.",
    faucet: "Get test money",
    faucetRunning: "Getting $100 of test money",
    faucetDone: "Done: you have $100 of test money in your wallet",
    faucetNeedsWallet: "Connect your wallet to receive test money.",
  },

  wallet: {
    title: "Connect your wallet",
    intro:
      "Your wallet is the app that keeps your keys. OneSign asks you to confirm every movement there: it never sees your keys.",
    none: "We found no wallet in this browser.",
    noneHelp:
      "Install one of these, create your wallet, choose the test network (Preprod) and come back to this page.",
    lace: "Install Lace",
    eternl: "Install Eternl",
    rescan: "Look again",
    connecting: (name: string) => `Approve the connection in ${name}…`,
    connected: (name: string) => `Wallet connected: ${name}`,
    disconnected: "Wallet disconnected",
    wrongNetwork: "Your wallet is on another network. Switch it to Preprod.",
    wrongNetworkHow:
      "Open your wallet, go to its settings, find the network and choose Preprod (the test network). Then connect it again.",
    copyAddress: "Copy your wallet's address",
    copyFailed: "Could not copy. Select the text and copy it by hand.",
    disconnect: "Disconnect",
    balance: (amount: string) => `${amount} in your wallet`,
  },

  testWallet: {
    name: "Test wallet",
    use: "Use a test wallet in this browser",
    useHelp: "Nothing to install, on a phone too: OneSign makes a wallet for the test network and keeps it in this browser.",
    another: "Or use a test wallet in this browser",
    banner: "Test wallet kept in this browser. Test network only: never use real money with it.",
    privateWindow: "To try it as a merchant too, open this page in a private window: it gets a test wallet of its own.",
    showWords: "Show the 24 words",
    wordsWarning:
      "These 24 words open this test wallet anywhere. They work on the test network only, and anyone who sees them can use it.",
    wordsReveal: "Show them",
    wordsHide: "Hide the words",
    wordsHelp: "With them you can open this same wallet in Lace or Eternl (choose Preprod).",
    delete: "Delete this test wallet",
    deleteTitle: "Delete this test wallet?",
    deleteBody:
      "If your OneSign account has money in it, close the account first or keep the 24 words: without this wallet you cannot sign for the account.",
    deleteConfirm: "Delete it",
    keep: "Keep it",
    deleted: "Test wallet deleted",
    browserData: "Clearing this browser's data deletes the test wallet too.",
    signTitle: "Confirm with your test wallet",
    signBody: "Your test wallet signs this right here, in the page. Slide to confirm, or cancel.",
    signAction: "Sign",
    cancel: "Cancel",
  },

  welcome: {
    title: "Subscriptions that never overcharge you.",
    subtitle: "Cancel whenever you want.",
    body: "Each merchant charges you only what you agreed, when it is due. Your money stays in your account until then.",
    start: "Get started",
    haveAccount: "I already have an account",
    demo: "See a sample account",
    facts: [
      { title: "Capped", body: "No one charges you more than the plan's price." },
      { title: "Cancel in a tap", body: "One button and the merchant stops charging you." },
      { title: "Your money is yours", body: "It stays in your account until the day of the charge." },
    ],
  },

  onboarding: {
    title: "Your account in three steps",
    progress: (step: number, of: number) => `Step ${step} of ${of}`,
    steps: {
      connect: {
        title: "Connect your wallet",
        body: "It is where you confirm every movement. OneSign never sees your keys.",
      },
      create: {
        title: "Create your account",
        body: "Your account keeps your balance and your subscriptions. Creating it costs less than 3 test ADA in network fees.",
        button: "Create my account",
        running: "Creating your account",
        done: "Your account is ready",
        resume: "Your account was left half made. We carry on from where it stopped.",
        retrying:
          "Another account was created at the same moment. We try again: confirm once more in your wallet.",
      },
      backup: {
        title: "Save a copy of your account",
        body: "Save this copy: without it you cannot manage your account from another browser. It has no keys and no passwords: only what is needed to find your account.",
        button: "Save copy and continue",
        saved: "Copy saved",
      },
      fund: {
        title: "Add money",
        body: "Move test dollars from your wallet to your account. Your subscriptions are charged from there.",
        amountLabel: "How much do you want to add?",
        noDollars: "Your wallet has no test dollars yet.",
      },
      ada: {
        title: "To start you need test ADA (it's free)",
        body: "Creating your account uses a little test ADA, the currency of the test network. Your wallet has none yet: ask for it, free, at Cardano's official faucet.",
        steps: [
          "Copy your address.",
          "Open the faucet, choose Preprod and paste your address.",
          "Come back here: when the ADA arrives, we move on by ourselves.",
        ],
        copy: "Copy my address",
        open: "Open the faucet",
        waiting: "Waiting for your test ADA…",
      },
    },
    confirmations: (count: number) =>
      count === 1
        ? "We will ask you for 1 confirmation in your wallet."
        : `We will ask you for ${count} confirmations in your wallet.`,
    confirmOf: (step: number, of: number) => `Confirmation ${step} of ${of}`,
    readyIn: "Your account is ready in 1 minute.",
    finish: "Go to my account",
    backToPlan: "Back to the subscription",
  },

  home: {
    hello: "Hello",
    helloSub: "This is what is happening with your money.",
    demoNote: "You're looking at the sample account",
    /** On the sample account: the OneSign collector charges its merchant's plan, never more than once a period. */
    demoAutoCharge: (name: string, per: string) => `${name}: charged by the OneSign collector, at most once ${per}`,
    backToMine: "Back to my account",
    startsAtZero: "Your account starts at zero. Follow these steps to create it.",
    walletLabel: (balance: string, count: number) =>
      `Your account: balance ${balance}, ${count === 1 ? "1 subscription" : `${count} subscriptions`}`,
    hiddenBalance: "balance hidden",
    balanceLabel: "Available balance",
    topUp: "Add money",
    send: "Send",
    hide: "Hide the balance",
    show: "Show the balance",
    emptyCard: "Add your first subscription",
    more: (count: number) => `+${count}`,
    cardLabel: (name: string, price: string) => `${name}, ${price}. See details`,
    tiles: {
      subscribe: { kicker: "Paste a link", title: "Subscribe" },
      activity: { kicker: "See", title: "Activity" },
      business: { kicker: "Get paid with", title: "My business" },
    },
    summary: {
      paidThisMonth: "Paid this month",
      nextCharge: "Next charge",
      nextChargeValue: (amount: string, when: string) => `${amount} · ${when}`,
      noneNext: "None scheduled",
    },
    chart: {
      title: "Where does your money go?",
      empty: "When a merchant charges you, you will see here how much each one takes.",
      share: (percent: string) => `${percent} of the total`,
    },
    noAccount: {
      title: "Create your account in 2 minutes",
      body: "Connect your wallet, create your account and add money. Then subscribe with a link.",
      button: "Get started",
    },
    lowAda: "Your account is low on ADA for fees. Add money and it is topped up.",
    monthly: {
      title: (per: string) => `You pay ${per}`,
      open: "See my subscriptions",
      more: (count: number) => `and ${count} more`,
    },
    sheet: {
      expand: "See all activity",
      collapse: "Back to home",
      filter: "Filter movements",
      search: "Find a merchant",
      searchLabel: "Search by merchant",
      searchPlaceholder: "Merchant name",
      kinds: { all: "All", in: "Money in", out: "Money out" },
      noMatch: "No movement matches.",
    },
  },

  subscriptions: {
    title: "My subscriptions",
    add: { kicker: "Add", title: "New subscription" },
    empty: "You have no subscriptions yet.",
    emptyAction: "Paste a merchant's link",
    nextCharge: "Next charge",
    paidTotal: "Paid in total",
    /** On the sample account, the merchant whose plan the OneSign collector charges. */
    autoCharge: (per: string) => `Charged by the OneSign collector, at most once ${per}`,
    lastCharge: (ago: string) => `last charge ${ago}`,
    since: "Since",
    untilNext: "Until the next charge",
    cancel: "Cancel subscription",
    chargedThisTime: "Already charged",
    dueNow: "Can charge you now",
    startsAt: (when: string) => `Starts ${when}`,
    activating: "Activating: your subscription is ready in 1 minute.",
    activatingAction: "Finish activating",
    ended: "This subscription has ended.",
    leftover: (name: string) =>
      `You cancelled ${name}. One optional step is left to remove it from your account entirely.`,
    leftoverAction: "Remove it entirely",
    leftoverRunning: (name: string) => `Removing ${name} from your account`,
    leftoverDone: (name: string) => `${name} is no longer in your account`,
    notYours: "This account belongs to another wallet: connect yours to manage it.",
  },

  cancel: {
    title: (name: string) => `Cancel ${name}?`,
    body: (name: string) => `You are cancelling your subscription to ${name}. It will not charge you again.`,
    note: "What you already paid does not come back, and your balance stays in your account.",
    confirm: "Yes, cancel",
    keep: "No, keep it",
    running: (name: string) => `Cancelling ${name}`,
    done: (name: string) => `Done: ${name} can no longer charge you`,
  },

  subscribe: {
    pageTitle: "Subscribe",
    invalidTitle: "This plan link is not valid",
    invalidBody: "It may be cut or changed. Ask the merchant to send it again.",
    never: "It will never charge you more than this.",
    anytime: "Cancel whenever you want, from the app.",
    firstCharge: (when: string) => `First charge: ${when}.`,
    button: "Subscribe",
    working: (name: string) => `Subscribing you to ${name}`,
    success: (name: string) => `Done! You subscribed to ${name}`,
    successBody: (price: string) =>
      `It will charge you ${price}, and never more than that. See it and cancel it from Subscriptions.`,
    notify: "Tell the merchant",
    notifyBody:
      "Send them this link so they can see your subscription and charge you. It has no keys: only what is needed to find your account.",
    copyLink: "Copy link",
    goToSubscriptions: "See my subscriptions",
    already: "You are already subscribed to this plan.",
    otherTerms:
      "You already have another subscription with this merchant, at another price. Cancel it first to move to this plan.",
    ownPlan: "This plan is yours: share the link with your customers.",
    needFunds: (amount: string) => `For the first charge you need ${amount} in your account.`,
    fundFirst: "Add money",
    noAccountYet: "First we create your account, then we come back here.",
    tooShort: (minimum: string) =>
      `Your account accepts charges every ${minimum} at the most often, and this plan charges more often.`,
    activating: "Activating: your subscription is ready in a minute.",
    activatingContinue: "Continue",
  },

  paste: {
    title: "Paste a merchant's link",
    label: "Plan link",
    placeholder: "https://…/subscribe?plan=…",
    open: "See the plan",
    invalid: "That is not a OneSign plan link.",
  },

  topUp: {
    title: "Add money",
    amount: "How much do you want to add?",
    inWallet: (amount: string) => `You have ${amount} in your wallet.`,
    tooMuch: "That is more than you have in your wallet.",
    notAnAmount: "Write an amount, for example 20.",
    noDollars: "Your wallet has no test dollars yet.",
    which: "Which test dollars?",
    feesNote: "A little ADA is added for the fees of your subscriptions.",
    confirm: (amount: string) => `You will move ${amount} from your wallet to your account.`,
    submit: (amount: string) => `Add ${amount}`,
    submitEmpty: "Add money",
    running: (amount: string) => `Adding ${amount}`,
    done: (amount: string) => `Done: you added ${amount}`,
    more: "More options",
    adaLabel: "ADA for fees (optional)",
    adaHint: "Leave it empty and we add what your account needs.",
  },

  send: {
    title: "Send",
    recipient: "To whom? (their wallet's address)",
    amount: "How much?",
    available: (amount: string) => `You have ${amount} in your account.`,
    tooMuch: "That is more than you have in your account.",
    notAnAmount: "Write an amount, for example 12.5.",
    notAnAddress: "That does not look like a Cardano wallet address.",
    notTestnet: "That address is not on the test network: it must start with addr_test1.",
    isAccount: "That is a OneSign account. To add money to it, its owner uses Add money.",
    isContract:
      "That address is not a wallet: whatever you send there is lost. Ask the person for their wallet's address.",
    confirm: (amount: string, to: string) => `You will send ${amount} to ${to}.`,
    submit: (amount: string) => `Send ${amount}`,
    submitEmpty: "Send",
    running: (amount: string) => `Sending ${amount}`,
    done: (amount: string) => `Done: you sent ${amount}`,
    more: "More options",
    adaLabel: "ADA (optional)",
    adaAvailable: (amount: string) => `Your account has ${amount}.`,
    recents: "Recent",
    recentLabel: (address: string) => `Send to ${address}`,
    to: (address: string) => `To ${address}`,
    change: "Change",
    keypad: "Keypad",
    erase: "Delete",
  },

  activity: {
    title: "Activity",
    empty: "There are no movements in your account yet.",
    emptyAction: "Add money",
    noAccount:
      "Every movement of your account will show here: what you add, what you're charged and what you send. Start by creating your account.",
    latest: (count: number) => `Your latest ${count} movements.`,
    error: "We could not read your movements.",
    kinds: {
      created: "You created your account",
      deposit: "You added money",
      charge: (name: string) => `${name} charged you`,
      payment: "You sent",
      paymentTo: (address: string) => `You sent to ${address}`,
      subscribed: (name: string) => `You subscribed to ${name}`,
      cancelled: (name: string) => `You cancelled ${name}`,
      other: "Movement of your account",
    },
    openTx: "View in the explorer",
    detail: "Details",
    status: { done: "Confirmed", pending: "Confirming", failed: "Did not go through" },
  },

  confirm: {
    slide: "Slide to confirm",
    slideLabel: (action: string) => `${action}: slide to confirm`,
    button: "Confirm",
  },

  success: {
    sent: (amount: string) => `${amount} sent`,
    sentTo: (to: string) => `To ${to}`,
    loaded: (amount: string) => `${amount} added`,
    loadedBody: "It is in your account now.",
    subscribed: (name: string) => `You subscribed to ${name}`,
    cancelled: "Subscription cancelled",
    cancelledBody: (name: string) => `${name} can no longer charge you.`,
    close: "Tap to close",
  },

  business: {
    title: "My business",
    subtitle: "Create a plan, share the link and get paid.",
    connect: "Connect your wallet to create plans and charge.",
    plans: {
      title: "My plans",
      add: { kicker: "Create", title: "New plan" },
      empty: "You have not created any plans yet.",
      name: "Plan name",
      namePlaceholder: "For example: Coffee of the month",
      price: "Price in dollars",
      frequency: "How often do you charge?",
      frequencies: {
        minute: "Every minute (demo)",
        fiveMinutes: "Every 5 minutes (demo)",
        day: "Every day",
        week: "Every week",
        month: "Every month",
      },
      money: "You charge in",
      create: "Create plan",
      created: "Plan created. Share the link with your customers.",
      nameMissing: "Give it a name.",
      nameTooLong: "Use 40 letters at most.",
      priceProblem: "Write a price above 0, for example 20.",
      share: "Link to share",
      shareBody: "Whoever opens this link sees your plan and subscribes with one button.",
      copyLink: "Copy link",
      qr: (name: string) => `QR code of the link of ${name}`,
      remove: "Delete this plan",
      removeConfirm: (name: string) =>
        `Delete ${name}? The link stops showing here, but whoever subscribed stays subscribed.`,
      demo: "Sample plan",
    },
    customers: {
      title: "My customers",
      empty: "When someone subscribes, ask for the link the app gives them and paste it here.",
      name: (id: string) => `Customer ${id}`,
      add: "Add customer",
      addTitle: "Add a customer",
      addLabel: "Link or data of the customer's account",
      addPlaceholder: "https://…/business?customer=…",
      addHelp: "The app gives your customer this link as soon as they subscribe.",
      added: "Customer added",
      invalid: "That is not a OneSign customer link.",
      conflict:
        "An account with this address and other data is already saved here. It was not replaced: ask your customer for the link again.",
      notInPlan: "This customer is not in any of your plans.",
      noSubscription: "This account has no subscription of yours.",
      charge: (amount: string) => `Charge now · ${amount}`,
      charging: (amount: string) => `Charging ${amount}`,
      charged: (amount: string) => `You charged ${amount}`,
      totalCharged: "Charged in total",
      plan: "Plan",
      status: {
        ready: "Ready to charge",
        charged: (when: string) => `Charged. Next: ${when}`,
        waiting: (when: string) => `You can charge ${when}`,
        activating: "Activating",
        cancelled: "Cancelled the subscription",
        ended: "The subscription has ended",
        noFunds: "Not enough balance",
      },
      reasons: {
        connect: "Connect your wallet to charge.",
        waiting: (when: string) => `Not yet: you can charge ${when}.`,
        activating: "Their subscription is activating: wait a minute.",
        noFunds: (held: string) => `They have ${held} left: not enough for this charge.`,
        noAda: "Their account is short of ADA for fees: they have to add money.",
        busy: "Another movement is in progress. Wait for it to finish.",
        ownAccount: "It is your own account: you cannot charge yourself.",
      },
      remove: "Remove this customer",
      removeConfirm: "Remove this customer from the list? Their subscription stays as it is.",
    },
  },

  account: {
    title: "Your account",
    backup: "Save a copy of my account",
    backupHint: "Save this copy: without it you cannot manage your account from another browser.",
    backupDone: "Copy saved in your downloads",
    import: "Import a copy",
    importTitle: "Import your account",
    importLabel: "Copy file, or its contents",
    importFile: "Choose file",
    importPlaceholder: '{ "owner": "…", … }',
    importSubmit: "Import",
    importDone: "Account imported",
    replaceConfirm: "You already have this account in this browser. Replace it with the copy?",
    remove: "Remove this account from this browser",
    removeConfirm:
      "Remove this account from this browser? Your balance and your subscriptions stay as they are, but you will need the copy to see it here again.",
    useDemo: "See the sample account",
    switch: "Switch account",
    addressWarning: "Do not send funds straight to this address: they are lost. To add money use Add money.",
    notFoundTitle: "We could not find this account",
    notFoundBody: "It may have been closed or be on another network. Try another copy.",
    errorTitle: "We could not read your account",
    stale: "We could not refresh. Showing what we read last.",
    updated: (ago: string) => `Updated ${ago}`,
    close: {
      button: "Close my account",
      title: "Close your account",
      body: "We return all your balance and the account's ADA to your wallet. It takes two confirmations.",
      blocked: "Before closing the account, cancel your subscriptions and wait for them to be removed.",
      submit: "Close my account",
      running: "Closing your account",
      done: "Account closed: your balance is back in your wallet",
    },
  },

  accountForm: {
    problems: {
      notJson: "That is not a copy of an account. Paste the whole file, from the first brace to the last.",
      notAnAccount: "That is not a copy of a OneSign account.",
      wrongNetwork: "That copy is from another network. This app uses the test network.",
      addressMismatch: "The data of that copy does not agree with itself: it may have been changed.",
      invalidParameters: "The data of that copy is not valid.",
      blueprintMissing: "This version of the app is incomplete. Reload the page.",
    },
  },

  stepper: {
    done: "Done",
    active: "In progress",
    pending: "Pending",
    failed: "Failed",
  },

  toasts: {
    region: "Notifications",
    dismiss: "Dismiss",
    technical: "Technical details",
  },

  tx: {
    phase: {
      preparing: "Preparing…",
      waitingChain: "Waiting for the network…",
      signing: "Confirm in your wallet…",
      submitting: "Sending…",
      confirming: "Confirming… (about 20 s)",
    },
    gate: {
      noProvider: "The app is not connected to the network.",
      connect: "Connect your wallet to confirm.",
      wrongNetwork: "Switch your wallet to Preprod.",
      noKey: "That wallet cannot confirm movements. Try another one.",
      notOwner: "This account belongs to another wallet. Connect yours.",
      busy: "Another movement is in progress. Wait for it to finish.",
    },
  },

  errors: {
    BLUEPRINT_MISSING: "This version of the app is incomplete. Reload the page.",
    ACCOUNT_NOT_FOUND: "We could not find that account on the test network.",
    UNEXPECTED_DATUM: "That account does not have the shape of a OneSign account, so we did not touch it.",
    CREDENTIAL_ALREADY_REGISTERED: "Another account was created at the same moment. Try again.",
    NO_SEED_UTXO: "Your wallet has no test ADA to create the account. Get test ADA and come back.",
    INVALID_PERMISSION: "That plan is not valid.",
    INSUFFICIENT_WALLET_ADA: (missing: string | null) =>
      missing === null
        ? "Your account is short of ADA for fees. Add money and try again."
        : `Your account is ${missing} ADA short for fees. Add money and try again.`,
    INSUFFICIENT_WALLET_FUNDS: "You do not have enough balance in your account.",
    NO_PERMISSION: "That wallet has no subscription in this account.",
    PERMISSION_NOT_STARTED: (countdown: string | null) =>
      countdown === null
        ? "The subscription has not started yet."
        : `The subscription has not started yet: it starts in ${countdown}.`,
    PERMISSION_ENDED: "The subscription has ended: it can no longer be charged.",
    PERIOD_ALREADY_CHARGED: (countdown: string | null) =>
      countdown === null
        ? "You already charged this time, and it was the last."
        : `You already charged this time. The next charge is in ${countdown}.`,
    PERIOD_ENDING: (countdown: string | null) =>
      countdown === null
        ? "There is no time left for this charge."
        : `There is no time left for this charge. The next one is in ${countdown}.`,
    NOT_A_MEMBER: "The subscription is activating: wait a minute.",
    MEMBERS_UNCHANGED: "There is nothing to change.",
    NO_PENDING_CHANGE: "There is nothing pending.",
    TOO_EARLY_TO_APPLY: (countdown: string | null) =>
      countdown === null ? "Not yet: wait a little." : `Not yet: ${countdown} left.`,
    EXCESSIVE_FEE:
      "The network fee came out higher than usual, so we did not ask you to confirm. Try again in a while.",
    INVALID_ARGUMENT: "Some of the data is not valid.",
    TERMS_MISMATCH:
      "This subscription does not match your plan (another price, frequency or destination). We did not charge it.",
    RECIPIENT_IS_SCRIPT:
      "That address is not a wallet: whatever you send there is lost. Ask the person for their wallet's address.",
    providerUnreachable: "We cannot reach the test network. Check your connection and try again.",
    providerRejectedKey: "The test network refused the app's access key. Whoever set it up has to check it.",
    providerRateLimited: "The test network is getting many requests. Wait a few seconds.",
    providerFailed: (status: number) => `The test network answered with an error (${status}). Try again.`,
    providerBehind: "The network does not show your last movement yet. Wait a few seconds and try again.",
    walletDeclined: "You declined the request in your wallet.",
    walletFailed: "Your wallet did not answer. Open it and try again.",
    signDeclined: "You cancelled the confirmation",
    missingSignatures: "The connected wallet is not the one that has to confirm this.",
    rejected: "The network refused the movement. Nothing changed.",
    rejectedBy: (who: string) => `${who} refused the movement. Nothing changed.`,
    rejectedByScript: "A rule of the account refused the movement. Nothing changed.",
    rejectedByRule: (rule: string) => `The network refused the movement (${rule}). Nothing changed.`,
    refusers: {
      pullPermissions: "The charging rule",
      ownerDeposit: "The deposit rule",
      smartWallet: "Your account",
      settings: "Your account's configuration",
      ledger: "The network",
    },
    ledger: {
      outsideValidity: "The movement arrived late and expired. Nothing changed: try again.",
      badInputs: "Your account changed while you confirmed (another movement got in first). Check and try again.",
    },
    submitFailed: "We could not send the movement. Try again: it is never paid twice.",
    txExpired: "The movement expired before it was confirmed. Nothing changed: try again.",
    txNotConfirmed:
      "Five minutes went by and the movement does not show yet. It may still get in: check the explorer before repeating it.",
    walletEmpty: "Your wallet has no funds on the test network. Check that it is on Preprod and get test ADA.",
    walletShort: (missing: string | null) =>
      missing === null ? "Your wallet does not have enough for this." : `Your wallet is ${missing} short for this.`,
    noCollateral:
      "Your wallet needs about 5 free test ADA as a network guarantee. Get test ADA and try again. In Lace it is turned on in its settings, in the option that sets those 5 ADA aside.",
    wouldBeRefused: "This movement cannot be made, so we did not ask you to confirm it.",
    wouldBeRefusedBy: (who: string) => `${who} does not allow this movement, so we did not ask you to confirm it.`,
    stateChanged: "Your account or your wallet just changed. Try again.",
    buildFailed: "We could not prepare the movement. Try again.",
    aborted: "It was interrupted.",
    unknown: "Something went wrong. Try again.",
  },

  errorActions: {
    topUp: "Add money",
    faucet: "Get test money",
    retry: "Try again",
    connect: "Connect wallet",
  },

  technical: {
    summary: "Technical details",
    merchantKey: "Merchant key (puller)",
    payee: "Payout address (payee)",
    asset: "Token (policy and name)",
    amount: "Amount per period, in base units",
    period: "Period",
    start: "Start of period 0",
    end: "End",
    noEnd: "No end",
    member: "Member of the account",
    memberYes: "Yes",
    memberNo: "No (apply pending)",
    account: "Smart Wallet (account address)",
    settings: "Settings",
    owner: "Owner (key hash)",
    lastTx: "Latest transaction (hash)",
    tx: "Transaction (hash)",
    errorCode: "Code",
    copy: (what: string) => `Copy: ${what.toLowerCase()}`,
    open: (what: string) => `View in the explorer: ${what.toLowerCase()}`,
    explorer: "View in the explorer",
    pendingMembers: "Pending change of members",
  },

  setup: {
    providerTitle: "How to read the chain is not set up",
    missingKey:
      "There is no provider key. Copy frontend/.env.example to frontend/.env.local, fill in VITE_PROVIDER_API_KEY with a preprod key and run just frontend again.",
    unknownProvider: (value: string) =>
      `VITE_PROVIDER says "${value}". The providers I know are demeter and blockfrost.`,
    wrongNetwork: 'The Blockfrost key is not for preprod: a preprod project id starts with "preprod".',
    blueprintTitle: "This version does not bring the validators",
    blueprintBody:
      "Without the on-chain blueprint I cannot derive an account's addresses. Run just build at the root of the repository and reload the page.",
  },
};
