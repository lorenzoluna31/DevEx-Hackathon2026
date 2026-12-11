// The whole flow of OneSign in a headless Chrome, against PREPROD, with real
// transactions. Run it with `just -f frontend/Justfile e2e-preprod`.
//
//   1. create an account            (USER signs two transactions)
//   2. deposit tUSDM                (USER)
//   3. subscribe to merchant C      (USER: three transactions and a wait)
//   4. C charges a period           (MERCHANT_C; first a signature it declines)
//   5. C tries to cheat             (MERCHANT_C: the node must refuse)
//   6. revoke C                     (USER: three transactions and a wait)
//   7. C charges after the revoke   (must fail)
//   8. pay a third party            (USER)
//
// One more step runs on request only, `--only demo`: merchant B charges the
// demo account of deployments/preprod.json once and tries the three attacks
// on it (it needs MNEMONIC_MERCHANT_B, and takes a charge out of that
// account).
//
// The page is the app as it is served by Vite, untouched. What stands in for
// a wallet extension is a CIP-30 provider injected by this script: an object
// under `window.cardano` whose every call is answered here, in Node, by a
// MeshJS `MeshWallet` made from a mnemonic of ../off-chain/.env. The mnemonics
// never leave this process: the page gets addresses, UTxOs and signatures.
// Nothing of this is part of the app or of its bundle.
//
// It needs: ./.env (the provider key), ../off-chain/.env (MNEMONIC_USER and
// MNEMONIC_MERCHANT_C, funded on preprod: `just -f off-chain/Justfile
// balances`; ONESIGN_E2E_SECRETS names another file), a blueprint
// (`just build`), and Google Chrome (or CHROME_PATH). It takes about twenty
// minutes, most of them waiting for blocks.
//
//   node e2e/preprod.mjs [--headed] [--fresh] [--only step,step] [--port n]
//                        [--url http://127.0.0.1:5173] [--shots folder]
//                        [--preview]
//
// --preview builds the app and serves the production bundle instead of the
// development server: what a person gets from a deployed site.
//
// --shots saves a WebP screenshot of the page at the moments worth seeing: the
// stepper while it waits, a charge being confirmed, the attacks refused.
//
// It starts the app's own development server, and stops it at the end. When
// one is already running for this folder it uses that one (Vite allows one
// per project); --url names a server to use without starting any.
//
// What it did is kept in e2e/.state/preprod.json (ignored by git: public chain
// data only), so that a run that stopped halfway goes on with the account it
// had made; --fresh starts over with a new account.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";

import { BlockfrostProvider, core, MeshWallet } from "@meshsdk/core";
import puppeteer from "puppeteer-core";

const here = dirname(fileURLToPath(import.meta.url));
const frontend = resolve(here, "..");
const stateFile = resolve(here, ".state", "preprod.json");

const { values: flags } = parseArgs({
  options: {
    headed: { type: "boolean", default: false },
    fresh: { type: "boolean", default: false },
    only: { type: "string" },
    port: { type: "string", default: "5179" },
    url: { type: "string" },
    shots: { type: "string" },
    preview: { type: "boolean", default: false },
  },
});
const shotsDir = flags.shots === undefined ? null : resolve(process.cwd(), flags.shots);
const port = Number(flags.port);
let base = (flags.url ?? `http://127.0.0.1:${port}`).replace(/\/+$/, "");

const MINUTE = 60_000;
/** How long one transaction may take to be confirmed, and then some. */
const TX_TIMEOUT = 6 * MINUTE;
const DEPOSIT_TUSDM = "50";
const PAYMENT_TUSDM = "5";

// ------------------------------------------------------------ configuration

function readEnv(path, what) {
  if (!existsSync(path)) {
    console.error(`${what} is missing: ${path}`);
    process.exit(1);
  }
  return parseEnv(readFileSync(path, "utf-8"));
}

const appEnv = readEnv(resolve(frontend, ".env"), "frontend/.env (see .env.example)");
const secrets = readEnv(
  process.env.ONESIGN_E2E_SECRETS ?? resolve(frontend, "..", "off-chain", ".env"),
  "The file with the test mnemonics (off-chain/.env, see off-chain/.env.example)",
);
const deployed = JSON.parse(
  readFileSync(resolve(frontend, "..", "deployments", "preprod.json"), "utf-8"),
);
const TUSDM_UNIT = deployed.tusdm.policyId + deployed.tusdm.assetName;
const DEMO_ADDRESS = deployed.wallet.address;

const apiKey = (appEnv.VITE_PROVIDER_API_KEY ?? "").trim();
if (apiKey === "") {
  console.error("VITE_PROVIDER_API_KEY is empty in frontend/.env");
  process.exit(1);
}
const providerKind = (appEnv.VITE_PROVIDER ?? "demeter").trim().toLowerCase() || "demeter";
// The same addresses the app reads through (off-chain/src/network.ts).
const provider = new BlockfrostProvider(
  providerKind === "blockfrost"
    ? apiKey
    : `https://${apiKey}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`,
);

/** A text that is safe to print: without the provider's key. */
const safe = (text) => String(text).split(apiKey).join("<key>");
/** A node's answer without the scripts and arguments it quotes, thousands of characters each. */
const brief = (text) =>
  String(text)
    .replace(/\\+/g, "")
    .replace(/[A-Za-z0-9+/=]{160,}/g, (blob) => `${blob.slice(0, 12)}…(${blob.length} characters)`);
const log = (...parts) => console.log(...parts.map(safe));

// ------------------------------------------------- the CIP-30 test provider

/** A CIP-30 error, as a wallet throws it: `{ code, info }`. */
const cip30Error = (code, info) => ({ code, info });

/**
 * One test wallet: a MeshJS wallet over a mnemonic, answering the CIP-30
 * calls of the page. It signs for real.
 */
async function testWallet(id, name, variable, { networkId = 0 } = {}) {
  const words = (secrets[variable] ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length < 12) {
    throw new Error(`${variable} is not set in off-chain/.env: run just -f off-chain/Justfile wallets`);
  }
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const backend = {
    id,
    name,
    address: await wallet.getChangeAddress(),
    /** How many transactions it signed. */
    signed: 0,
    /** Decline the next request to sign, as a person who presses Cancel. */
    declineNext: false,
    async call(method, args) {
      switch (method) {
        case "getNetworkId":
          return networkId;
        case "getChangeAddress":
          return wallet.getChangeAddressHex();
        case "getUsedAddresses":
          return wallet.getUsedAddressesHex();
        case "getUnusedAddresses":
          return wallet.getUnusedAddressesHex();
        case "getRewardAddresses":
          return wallet.getRewardAddressesHex();
        case "getBalance":
          return core.toValue(await wallet.getBalance()).toCbor();
        case "getUtxos":
          return wallet.getUtxosHex();
        case "getCollateral":
          return wallet.getCollateralHex();
        case "getExtensions":
          return [];
        case "signTx": {
          if (backend.declineNext) {
            backend.declineNext = false;
            throw cip30Error(2, "User declined to sign the transaction.");
          }
          const [tx, partialSign = false] = args;
          // The witness set alone, as CIP-30 says.
          const witnesses = await wallet.signTx(tx, partialSign, false);
          backend.signed += 1;
          return witnesses;
        }
        default:
          // The app submits through its provider, and signs no data.
          throw cip30Error(-2, `The test wallet does not implement ${method}`);
      }
    },
  };
  return backend;
}

/**
 * What runs in the page before any of its scripts: the wallets under
 * `window.cardano`, each method a call back into Node.
 */
function injectWallets(wallets) {
  const methods = [
    "getNetworkId",
    "getChangeAddress",
    "getUsedAddresses",
    "getUnusedAddresses",
    "getRewardAddresses",
    "getBalance",
    "getUtxos",
    "getCollateral",
    "getExtensions",
    "signTx",
    "signData",
    "submitTx",
  ];
  const icon =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="#EC4899"/></svg>',
    );
  window.cardano = window.cardano ?? {};
  for (const { id, name } of wallets) {
    const call = async (method, ...args) => {
      const answer = await window.__onesignE2eWallet(id, method, args);
      if (answer.ok) return answer.value;
      throw answer.error;
    };
    window.cardano[id] = {
      name,
      icon,
      apiVersion: "1.0.0",
      supportedExtensions: [],
      isEnabled: async () => true,
      enable: async () => {
        const api = { experimental: { getCollateral: () => call("getCollateral") } };
        for (const method of methods) api[method] = (...args) => call(method, ...args);
        return api;
      },
    };
  }
}

// ---------------------------------------------------------------- the chain

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** What an address holds of a unit, as the provider lists it now. */
async function holding(address, unit) {
  const utxos = await provider.fetchAddressUTxOs(address);
  return utxos
    .flatMap((utxo) => utxo.output.amount)
    .filter((asset) => asset.unit === unit)
    .reduce((sum, asset) => sum + BigInt(asset.quantity), 0n);
}

/** Whether a transaction is on chain, as far as the provider can tell. */
async function onChain(txHash) {
  try {
    return (await provider.fetchUTxOs(txHash)).length > 0;
  } catch {
    return false;
  }
}

const tusdm = (whole) => BigInt(whole) * 1_000_000n;

// ----------------------------------------------------------------- the page

/** A button of the open dialog, or of the page, by its exact text: enabled and on screen. */
async function button(page, text, { within, timeout = 20_000 } = {}) {
  const handle = await page.waitForFunction(
    (label, scope) => {
      const root =
        scope !== null
          ? document.querySelector(scope)
          : (document.querySelector("dialog[open]") ?? document);
      if (root === null) return false;
      return (
        [...root.querySelectorAll("button, a")].find(
          (each) =>
            each.textContent.trim() === label &&
            !each.disabled &&
            each.getClientRects().length > 0,
        ) ?? false
      );
    },
    { timeout, polling: 250 },
    text,
    within ?? null,
  );
  return handle.asElement();
}

async function click(page, text, options) {
  const found = await button(page, text, options);
  await found.click();
}

/** The field of the open dialog labelled `label`. */
async function field(page, label) {
  const handle = await page.waitForFunction(
    (text) => {
      const root = document.querySelector("dialog[open]") ?? document;
      const found = [...root.querySelectorAll("label")].find(
        (each) => each.textContent.trim() === text,
      );
      return found === undefined ? false : document.getElementById(found.htmlFor);
    },
    { timeout: 15_000 },
    label,
  );
  return handle.asElement();
}

async function fill(page, label, value) {
  const input = await field(page, label);
  await input.click({ clickCount: 3 });
  await input.type(value);
}

/** Wait until the page shows `text` somewhere on screen. */
async function seeText(page, text, timeout = 20_000) {
  await page.waitForFunction(
    (wanted) => document.body.innerText.includes(wanted),
    { timeout, polling: 500 },
    text,
  );
}

/** The toasts on screen: their kind, and everything each one says. */
function toasts(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("[data-kind]")].map((toast) => ({
      kind: toast.getAttribute("data-kind"),
      text: toast.innerText.replace(/\s+/g, " ").trim(),
    })),
  );
}

/** Close every toast, so that the next step reads only its own. */
async function clearToasts(page) {
  await page.evaluate(() => {
    for (const close of document.querySelectorAll("[data-kind] button[aria-label]")) close.click();
  });
}

/**
 * Wait for what was just asked for to succeed: `done` turns true. An error
 * toast in the meantime is a failure, said in the app's own words.
 */
async function outcome(page, done, { timeout = TX_TIMEOUT, what = "the operation" } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    if (await done()) return;
    const failed = (await toasts(page)).find((toast) => toast.kind === "error");
    if (failed !== undefined) throw new Error(`${what} failed: ${failed.text}`);
    if (Date.now() > deadline) throw new Error(`${what} did not finish in ${timeout / 1000} s`);
    await wait(1_000);
  }
}

const dialogOpen = (page) => page.evaluate(() => document.querySelector("dialog[open]") !== null);

/** Save what the page shows, when screenshots were asked for. Never fails a step. */
async function shot(page, name, { whole = false } = {}) {
  if (shotsDir === null) return;
  try {
    mkdirSync(shotsDir, { recursive: true });
    const viewport = page.viewport();
    if (whole) {
      // The sidebar and the background are fixed: the window grows instead.
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewport({ ...viewport, height: Math.min(height, 3_200) });
      await wait(600);
    }
    await page.screenshot({ path: resolve(shotsDir, `${name}.webp`), type: "webp", quality: 80 });
    if (whole) await page.setViewport(viewport);
  } catch (error) {
    log(`    (no screenshot of ${name}: ${error.message})`);
  }
}

/** Take a screenshot once the page says `text`, without holding up the step. */
function shotWhen(page, text, name, timeout = 10 * MINUTE) {
  if (shotsDir === null) return;
  void seeText(page, text, timeout).then(
    () => shot(page, name),
    () => {},
  );
}

/** Go to a view as a person does: by its link in the navigation. */
async function goTo(page, path) {
  await page.evaluate((href) => {
    const link = [...document.querySelectorAll("nav a")].find(
      (each) => each.getAttribute("href") === href,
    );
    if (link === undefined) throw new Error(`No link to ${href}`);
    link.click();
  }, path);
  await page.waitForFunction((href) => window.location.pathname === href, {}, path);
}

/** Disconnect whatever wallet is connected, and connect `wallet`. */
async function connect(page, wallet) {
  const connected = await page.evaluate(
    () => document.querySelector('header button[aria-haspopup="dialog"]')?.textContent ?? "",
  );
  if (!connected.includes("Conectar wallet")) {
    await page.click('header button[aria-haspopup="dialog"]');
    await click(page, "Desconectar");
    await page.waitForFunction(() => document.querySelector("dialog[open]") === null);
  }
  await clearToasts(page);
  await click(page, "Conectar wallet", { within: "header" });
  await click(page, wallet.name);
  await seeText(page, `Wallet conectada: ${wallet.name}`);
  await page.waitForFunction(() => document.querySelector("dialog[open]") === null);
  await clearToasts(page);
}

// ---------------------------------------------------------------- the state

function loadState() {
  if (flags.fresh || !existsSync(stateFile)) return { account: null, steps: {} };
  return JSON.parse(readFileSync(stateFile, "utf-8"));
}

function saveState(state) {
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);
}

// ----------------------------------------------------------------- the run

/**
 * The app, served: by the server `--url` names, else by one started here.
 * Returns the way to stop what was started.
 */
async function serve() {
  if (flags.url !== undefined) {
    if (!(await fetch(base)).ok) throw new Error(`Nothing answers at ${base}`);
    return () => {};
  }
  const viteBin = resolve(frontend, "node_modules", "vite", "bin", "vite.js");
  const listen = ["--port", String(port), "--strictPort", "--host", "127.0.0.1"];
  if (flags.preview) {
    log("Building the production bundle ...");
    const built = spawnSync(process.execPath, [viteBin, "build"], { cwd: frontend, encoding: "utf-8" });
    if (built.status !== 0) throw new Error(`The build failed:\n${safe(built.stdout + built.stderr)}`);
  }
  const vite = spawn(
    process.execPath,
    flags.preview ? [viteBin, "preview", ...listen] : [viteBin, ...listen],
    { cwd: frontend, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  vite.stdout.on("data", (chunk) => (output += chunk));
  vite.stderr.on("data", (chunk) => (output += chunk));
  for (let attempt = 0; attempt < 60; attempt++) {
    if (vite.exitCode !== null) {
      // Vite allows one development server per project: use the one there is.
      const running = /Found another Vite dev process for this project at (\S+?)\/? \(/.exec(output);
      if (running === null) throw new Error(`Vite stopped:\n${safe(output)}`);
      base = running[1];
      log(`Using the development server already running at ${base}`);
      return () => {};
    }
    try {
      if ((await fetch(base)).ok) return () => vite.kill();
    } catch {
      // Not up yet.
    }
    await wait(500);
  }
  vite.kill();
  throw new Error(`Vite did not answer at ${base}:\n${safe(output)}`);
}

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  const found = candidates.find((candidate) => existsSync(candidate));
  if (found === undefined) {
    throw new Error("No Chrome found. Set CHROME_PATH to a Chrome or Chromium binary.");
  }
  return found;
}

async function main() {
  const state = loadState();
  const only = flags.only === undefined ? null : new Set(flags.only.split(","));
  const user = await testWallet("onesigne2euser", "E2E USER", "MNEMONIC_USER");
  const merchantC = await testWallet("onesigne2emerchantc", "E2E MERCHANT C", "MNEMONIC_MERCHANT_C");
  // The same key as the user's, said to be on mainnet: for the network check.
  const mainnet = await testWallet("onesigne2emainnet", "E2E MAINNET", "MNEMONIC_USER", {
    networkId: 1,
  });
  const wallets = [user, merchantC, mainnet];
  // Someone with nothing to do with the account: where the payment goes.
  const thirdParty = new MeshWallet({
    networkId: 0,
    key: { type: "mnemonic", words: MeshWallet.brew() },
  });
  await thirdParty.init();
  const thirdPartyAddress = await thirdParty.getChangeAddress();

  log(`USER        ${user.address}`);
  log(`MERCHANT C  ${merchantC.address}`);

  const stopServer = await serve();
  const browser = await puppeteer.launch({
    executablePath: chromePath(),
    headless: !flags.headed,
    args: ["--window-size=1440,1000"],
    defaultViewport: { width: 1440, height: 1000 },
  });
  const report = [];
  /** Every transaction the page handed to the provider, as it answered. */
  const submissions = [];

  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(30_000);
    // The light theme, whatever the system of the machine that runs this prefers.
    await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
    await page.exposeFunction("__onesignE2eWallet", async (id, method, args) => {
      const wallet = wallets.find((each) => each.id === id);
      try {
        return { ok: true, value: await wallet.call(method, args) };
      } catch (error) {
        const known = typeof error === "object" && error !== null && "code" in error;
        return { ok: false, error: known ? error : cip30Error(-2, String(error?.message ?? error)) };
      }
    });
    await page.evaluateOnNewDocument(
      injectWallets,
      wallets.map(({ id, name }) => ({ id, name })),
    );
    // An account made by an earlier run is loaded as a person would paste it.
    if (state.account !== null) {
      await page.evaluateOnNewDocument((account) => {
        if (window.localStorage.getItem("onesign.accounts.v1") !== null) return;
        window.localStorage.setItem(
          "onesign.accounts.v1",
          JSON.stringify({
            accounts: [account],
            selected: { wallet: account.address, merchant: account.address },
          }),
        );
      }, state.account);
    }
    page.on("response", async (response) => {
      const request = response.request();
      if (request.method() !== "POST" || !response.url().endsWith("/tx/submit")) return;
      const body = await response.text().catch(() => "");
      submissions.push({
        status: response.status(),
        // The provider answers a transaction it took with its hash.
        txHash: response.ok() ? body.replace(/"/g, "").trim() : null,
        body: response.ok() ? "" : body,
      });
    });
    page.on("pageerror", (error) => log(`  [page error] ${error.message}`));

    await page.goto(base, { waitUntil: "networkidle2" });
    await seeText(page, "Preprod · En vivo", 60_000);

    /** Run a step, unless it is not asked for; keep what it did. */
    const step = async (name, title, run) => {
      if (only !== null && !only.has(name)) return;
      const before = submissions.length;
      const started = Date.now();
      log(`\n▶ ${title}`);
      const entry = { step: name, title, ok: false, txs: [], refused: [], note: "" };
      try {
        entry.note = (await run()) ?? "";
        entry.ok = true;
      } catch (error) {
        entry.note = safe(error instanceof Error ? error.message : String(error));
      }
      const sent = submissions.slice(before);
      entry.txs = sent.filter((each) => each.txHash !== null).map((each) => each.txHash);
      entry.refused = sent.filter((each) => each.txHash === null).map((each) => each.status);
      entry.seconds = Math.round((Date.now() - started) / 1000);
      report.push(entry);
      state.steps[name] = entry;
      saveState(state);
      log(`  ${entry.ok ? "✓" : "✗"} ${entry.note} (${entry.seconds} s)`);
      for (const txHash of entry.txs) log(`    tx ${txHash}`);
      if (!entry.ok) {
        // What the node said of each transaction it refused, in its own words.
        for (const each of sent.filter((one) => one.txHash === null)) {
          log(`    refused (${each.status}): ${brief(each.body).slice(0, 1_500)}`);
        }
      }
      if (!entry.ok) throw new Error(`Step "${name}" failed: ${entry.note}`);
    };

    const accountAddress = () => state.account.address;
    const balance = () => holding(accountAddress(), TUSDM_UNIT);

    // 0. A wallet on another network cannot send anything.
    await step("network", "A wallet on mainnet is told to switch to Preprod", async () => {
      await connect(page, mainnet);
      await seeText(page, "Esa wallet está en mainnet");
      await click(page, "Depositar");
      await seeText(page, "Cambiá tu wallet a Preprod");
      const enabled = await page.evaluate(() =>
        [...document.querySelectorAll("dialog[open] footer button")].some(
          (each) => each.textContent.trim() === "Depositar" && !each.disabled,
        ),
      );
      if (enabled) throw new Error("The Deposit button is enabled for a wallet on mainnet");
      await click(page, "Cancelar");
      return 'the button is disabled, with "Cambiá tu wallet a Preprod"';
    });

    // 1. Create the account: two transactions, the second after the first.
    await step("create", "USER creates an account", async () => {
      await connect(page, user);
      if (state.account !== null) return `kept from an earlier run: ${state.account.address}`;
      await click(page, "Usar otra cuenta");
      await click(page, "Crear cuenta");
      const signedBefore = user.signed;
      await click(page, "Crear cuenta");
      await outcome(
        page,
        () =>
          page.evaluate((demo) => {
            const stored = JSON.parse(window.localStorage.getItem("onesign.accounts.v1") ?? "null");
            const shown = stored?.selected?.wallet ?? null;
            return shown !== null && shown !== demo;
          }, DEMO_ADDRESS),
        { timeout: 2 * TX_TIMEOUT, what: "creating the account" },
      );
      state.account = await page.evaluate(() => {
        const stored = JSON.parse(window.localStorage.getItem("onesign.accounts.v1"));
        return stored.accounts.find((each) => each.address === stored.selected.wallet);
      });
      saveState(state);
      await seeText(page, "Cuenta creada");
      if ((await provider.fetchAddressUTxOs(accountAddress())).length === 0) {
        throw new Error("The new wallet address holds nothing on chain");
      }
      return `account ${accountAddress()}, ${user.signed - signedBefore} signatures`;
    });

    // 2. Deposit.
    await step("deposit", `USER deposits ${DEPOSIT_TUSDM} tUSDM`, async () => {
      await connect(page, user);
      await goTo(page, "/");
      const before = await balance();
      await click(page, "Depositar");
      await fill(page, "Monto en tUSDM", DEPOSIT_TUSDM);
      await click(page, "Depositar");
      await outcome(page, async () => !(await dialogOpen(page)), { what: "the deposit" });
      await seeText(page, "Depósito confirmado");
      const after = await balance();
      if (after - before !== tusdm(DEPOSIT_TUSDM)) {
        throw new Error(`The account went from ${before} to ${after} base units`);
      }
      return `the account holds ${after / 1_000_000n} tUSDM`;
    });

    // 3. Subscribe to merchant C: its plan has the shortest period, a minute.
    await step("subscribe", "USER subscribes to merchant C (10 tUSDM every minute)", async () => {
      await connect(page, user);
      await goTo(page, "/");
      // The plan's card: the one with the button that subscribes.
      const opened = await page
        .waitForFunction(() => {
          // A plan that is active says so and has no button to press.
          const card = [...document.querySelectorAll("li[data-plan-stage]")].find(
            (each) =>
              each.querySelector("p")?.textContent.trim() === "Demo Analytics" &&
              (each.dataset.planStage === "done" ||
                [...each.querySelectorAll("button")].some((b) =>
                  ["Suscribirme", "Continuar"].includes(b.textContent.trim()),
                )),
          );
          return card ?? false;
        })
        .then((card) =>
          card.asElement().evaluate((li) => {
            if (li.dataset.planStage === "done") return false;
            const open = [...li.querySelectorAll("button")].find((b) =>
              ["Suscribirme", "Continuar"].includes(b.textContent.trim()),
            );
            if (open.disabled) return false;
            open.click();
            return true;
          }),
        );
      // An earlier run finished it: the plan is active.
      if (!opened) return "already subscribed";
      await seeText(page, "Suscribirte a Demo Analytics");
      const signedBefore = user.signed;
      await page.evaluate(() => {
        const begin = [...document.querySelectorAll("dialog[open] footer button")].find((each) =>
          ["Empezar", "Continuar"].includes(each.textContent.trim()),
        );
        if (begin === undefined || begin.disabled) {
          throw new Error(`Cannot start: ${document.querySelector("dialog[open] footer").innerText}`);
        }
        begin.click();
      });
      shotWhen(page, "Se aplica en", "subscribe-stepper");
      await outcome(
        page,
        () => page.evaluate(() => document.body.innerText.includes("Suscripción activa")),
        { timeout: 4 * TX_TIMEOUT, what: "subscribing" },
      );
      await click(page, "Cerrar");
      return `${user.signed - signedBefore} signatures`;
    });

    /** The merchant's view of the account, with merchant C connected. */
    const asMerchant = async () => {
      await connect(page, merchantC);
      await goTo(page, "/merchant");
      await page.waitForSelector("select");
      await page.select("select", accountAddress());
    };

    /** Press "Charge" when the period allows it; true once a charge is confirmed. */
    const chargeOnce = async (attempts = 8) => {
      for (let attempt = 1; attempt <= attempts; attempt++) {
        await clearToasts(page);
        // The button is enabled only while a charge can land in the period.
        await (await button(page, "Cobrar 10 tUSDM", { timeout: 6 * MINUTE })).hover();
        await shot(page, "merchant");
        shotWhen(page, "Confirmando…", "charge-confirming", TX_TIMEOUT);
        await click(page, "Cobrar 10 tUSDM", { timeout: 6 * MINUTE });
        try {
          await outcome(
            page,
            async () => (await toasts(page)).some((toast) => toast.text.includes("Cobro confirmado")),
            { what: "the charge" },
          );
          return attempt;
        } catch (error) {
          // A period of one minute is short for preprod: a charge that no
          // block took before the period closed is tried again in the next.
          const text = String(error.message);
          if (!/no entró en un bloque|le queda muy poco|fuera de su ventana/.test(text)) throw error;
          log(`    attempt ${attempt}: ${text}`);
        }
      }
      throw new Error(`No charge landed in ${attempts} periods`);
    };

    // 4. The merchant charges. First it declines a signature.
    await step("decline", "MERCHANT C declines a signature", async () => {
      await asMerchant();
      let said;
      for (let attempt = 1; said === undefined; attempt++) {
        await clearToasts(page);
        merchantC.declineNext = true;
        await click(page, "Cobrar 10 tUSDM", { timeout: 8 * MINUTE });
        // The wallet is asked once the charge is built; a period that closes
        // first is said so, and the next one is tried.
        const deadline = Date.now() + 3 * MINUTE;
        while (said === undefined && Date.now() < deadline) {
          const shown = await toasts(page);
          said = shown.find((toast) => toast.text.includes("Cancelaste la firma"));
          if (said === undefined && shown.some((toast) => toast.kind === "error")) break;
          await wait(500);
        }
        if (said === undefined && attempt >= 5) throw new Error("The wallet was never asked to sign");
      }
      if (said.kind === "error") throw new Error("A declined signature is shown as an error");
      if (/Error|stack|at \w+ \(/.test(said.text)) throw new Error(`The toast shows internals: ${said.text}`);
      return `the toast says: "${said.text}"`;
    });

    await step("charge", "MERCHANT C charges a period", async () => {
      await asMerchant();
      const before = await balance();
      const attempts = await chargeOnce();
      const after = await balance();
      if (before - after !== tusdm(10)) {
        throw new Error(`The account went from ${before} to ${after} base units`);
      }
      return `the account went from ${before / 1_000_000n} to ${after / 1_000_000n} tUSDM (attempt ${attempts})`;
    });

    // 5. The attacks of the security view: real transactions the node refuses.
    const cheat = async (id) => {
      await clearToasts(page);
      const sentBefore = submissions.length;
      const selector = `[data-cheat-button="${id}"]`;
      await page.waitForFunction(
        (css) => document.querySelector(css) !== null && !document.querySelector(css).disabled,
        { timeout: 8 * MINUTE, polling: 500 },
        selector,
      );
      await page.click(selector);
      await page.waitForSelector(`li[data-cheat="${id}"]`, { timeout: 2 * MINUTE });
      const result = await page.evaluate((css) => {
        const item = document.querySelector(css);
        return {
          verdict: item.getAttribute("data-verdict"),
          text: item.innerText.replace(/\s+/g, " ").trim(),
        };
      }, `li[data-cheat="${id}"]`);
      const toast = (await toasts(page)).find((each) => each.kind === "refused");
      const sent = submissions.slice(sentBefore);
      return { ...result, toast: toast?.text ?? null, sent };
    };

    await step("cheat", "MERCHANT C tries to cheat, and the node refuses", async () => {
      await asMerchant();
      await goTo(page, "/security");
      const before = await balance();
      const notes = [];
      for (const id of ["charge25", "chargeElsewhere"]) {
        const result = await cheat(id);
        if (result.verdict !== "refused") throw new Error(`${id} was ${result.verdict}: ${result.text}`);
        if (result.sent.length !== 1 || result.sent[0].status !== 400) {
          throw new Error(`${id}: the provider answered ${JSON.stringify(result.sent.map((each) => each.status))}`);
        }
        if (result.toast === null) throw new Error(`${id}: no toast said that it was refused`);
        log(`    ${id}: ${result.text}`);
        log(`      toast: ${result.toast}`);
        log(`      node: ${brief(result.sent[0].body).slice(0, 900)}`);
        notes.push(`${id}: ${result.toast}`);
      }
      const after = await balance();
      if (after !== before) throw new Error(`The account went from ${before} to ${after} base units`);
      await page.evaluate(() =>
        document.querySelector("[data-cheat-button]")?.scrollIntoView({ block: "start" }),
      );
      await wait(400);
      await shot(page, "security-cheat");
      return `${notes.join(" | ")} | the account still holds ${after / 1_000_000n} tUSDM`;
    });

    // The third attack needs a period that was just charged: a charge, and
    // then the same charge again while the period lasts. With periods of one
    // minute there is little of it left once the charge is in a block, so the
    // page is on the security view by then, and the attack follows at once.
    // It is tried in two periods, and said when neither left the time.
    await step("cheat-twice", "MERCHANT C charges, then charges the same period again", async () => {
      const twice = '[data-cheat-button="chargeTwice"]';
      let note = "";
      for (let attempt = 1; attempt <= 2; attempt++) {
        await asMerchant();
        const before = await balance();
        await clearToasts(page);
        await click(page, "Cobrar 10 tUSDM", { timeout: 6 * MINUTE });
        // The charge goes on while the page changes view.
        await goTo(page, "/security");
        try {
          await outcome(
            page,
            async () => (await toasts(page)).some((toast) => toast.text.includes("Cobro confirmado")),
            { what: "the charge" },
          );
        } catch (error) {
          const text = String(error.message);
          if (!/no entró en un bloque|le queda muy poco|fuera de su ventana/.test(text)) throw error;
          note = `attempt ${attempt}: ${text}`;
          continue;
        }
        const ready = await page
          .waitForFunction(
            (css) => document.querySelector(css) !== null && !document.querySelector(css).disabled,
            { timeout: 6_000, polling: 200 },
            twice,
          )
          .then(
            () => true,
            () => false,
          );
        if (!ready) {
          const why = await page.evaluate(
            (css) => document.querySelector(css)?.parentElement?.innerText ?? "",
            twice,
          );
          note = `charged, but the period closed before the second charge could be tried: ${why.replace(/\s+/g, " ")}`;
          log(`    attempt ${attempt}: ${note}`);
          continue;
        }
        const result = await cheat("chargeTwice");
        if (result.verdict !== "refused") throw new Error(`chargeTwice was ${result.verdict}: ${result.text}`);
        const after = await balance();
        if (before - after !== tusdm(10)) {
          throw new Error(`The account went from ${before} to ${after} base units`);
        }
        log(`    chargeTwice: ${result.text}`);
        log(`      node: ${brief(result.sent[0]?.body ?? "").slice(0, 900)}`);
        return `${result.toast} | one charge only: ${before / 1_000_000n} → ${after / 1_000_000n} tUSDM`;
      }
      return note;
    });

    // 6. Revoke. The permission dies with the first transaction.
    await step("revoke", "USER revokes merchant C", async () => {
      await connect(page, user);
      await goTo(page, "/");
      const row = await page
        .waitForFunction(
          () =>
            [...document.querySelectorAll("li")].find((each) =>
              [...each.querySelectorAll("button")].some((b) => b.textContent.trim() === "Revocar"),
            ) ?? false,
          { timeout: 30_000 },
        )
        .catch(() => null);
      const signedBefore = user.signed;
      if (row !== null) {
        await row.asElement().evaluate((li) => {
          [...li.querySelectorAll("button")].find((b) => b.textContent.trim() === "Revocar").click();
        });
        await click(page, "Revocar");
      } else {
        // An earlier run revoked it: what is left is taken out of the members.
        await click(page, "Sacarlo de los miembros");
        await click(page, "Continuar");
      }
      await seeText(page, "Revocado. El comercio ya no puede cobrar.", TX_TIMEOUT);
      await shot(page, "revoke");
      await outcome(
        page,
        () =>
          page.evaluate(() =>
            [...document.querySelectorAll("dialog[open] footer button")].some(
              (each) => each.textContent.trim() === "Cerrar",
            ),
          ),
        { timeout: 4 * TX_TIMEOUT, what: "taking the merchant out of the members" },
      );
      await click(page, "Cerrar");
      return `"Revocado. El comercio ya no puede cobrar.", then out of the members: ${user.signed - signedBefore} signatures`;
    });

    // 7. After the revocation the merchant has nothing to charge.
    await step("charge-after-revoke", "MERCHANT C tries to charge after the revocation", async () => {
      await asMerchant();
      const before = await balance();
      // The merchant's view says why there is nothing to charge: this wallet
      // holds no permission here, or the account gave none to anyone.
      const why = await page
        .waitForFunction(
          () =>
            [
              "Esta wallet no tiene un permiso en esta cuenta",
              "Esta cuenta todavía no le dio un permiso a nadie",
            ].find((text) => document.body.innerText.includes(text)) ?? false,
          { timeout: 30_000, polling: 500 },
        )
        .then((found) => found.jsonValue());
      // The button is there and cannot be pressed, with the reason next to it.
      const offered = await page.evaluate(() =>
        [...document.querySelectorAll("button")].some(
          (each) => each.textContent.includes("Cobrar") && !each.disabled,
        ),
      );
      if (offered) throw new Error("The merchant is still offered a charge");
      // The history says who took the permission away, once it is read.
      await seeText(page, "El cliente revocó tu permiso", 30_000).catch(() => {});
      await shot(page, "charge-after-revoke");
      if (flags.preview) {
        // The production bundle has no modules to call one by one.
        return `no charge is offered: "${why}"`;
      }
      // The charge itself, as the button would run it, with the page's own
      // modules and the merchant's wallet: what a screen that had not caught
      // up with the revocation would come to. It refuses before building.
      const attempt = await page.evaluate(
        async ({ address, wallet, settings }) => {
          const [actions, tx, onesign, providers, wallets, errors, words] = await Promise.all([
            import("/src/lib/actions.ts"),
            import("/src/lib/tx.ts"),
            import("/src/lib/onesign.ts"),
            import("/src/lib/provider.ts"),
            import("/src/lib/wallet.ts"),
            import("/src/lib/errors.ts"),
            import("/src/i18n/es.ts"),
          ]);
          const stored = JSON.parse(window.localStorage.getItem("onesign.accounts.v1"));
          const record = stored.accounts.find((each) => each.address === address);
          const session = await tx.openTxSession({
            chain: onesign.openChain(providers.createProvider(settings)),
            wallet: await wallets.enableWallet(wallet),
            onProgress() {},
            signal: new AbortController().signal,
          });
          try {
            await actions.charge(session, record, () => Date.now());
            return { charged: true };
          } catch (error) {
            return {
              charged: false,
              code: error?.code ?? null,
              said: errors.humanizeError(error, words.es, Date.now()).message,
            };
          }
        },
        {
          address: accountAddress(),
          wallet: { id: merchantC.id, name: merchantC.name },
          settings: { kind: providerKind, apiKey },
        },
      );
      if (attempt.charged || attempt.code !== "NO_PERMISSION") {
        throw new Error(`A charge after the revocation came to ${JSON.stringify(attempt)}`);
      }
      const after = await balance();
      if (after !== before) throw new Error(`The account went from ${before} to ${after} base units`);
      return `no charge is offered ("${why}"), and the charge itself refuses with ${attempt.code}: "${attempt.said}"; the account still holds ${after / 1_000_000n} tUSDM`;
    });

    // 8. The owner pays a third party.
    await step("pay", `USER pays ${PAYMENT_TUSDM} tUSDM to a third party`, async () => {
      await connect(page, user);
      await goTo(page, "/");
      const before = await balance();
      await click(page, "Pagar a alguien");
      await fill(page, "Dirección de destino", thirdPartyAddress);
      await fill(page, "Monto en tUSDM", PAYMENT_TUSDM);
      await click(page, "Pagar");
      await outcome(page, async () => !(await dialogOpen(page)), { what: "the payment" });
      await seeText(page, "Pago confirmado");
      const after = await balance();
      const received = await holding(thirdPartyAddress, TUSDM_UNIT);
      if (before - after !== tusdm(PAYMENT_TUSDM) || received !== tusdm(PAYMENT_TUSDM)) {
        throw new Error(`The account went from ${before} to ${after}; the third party holds ${received}`);
      }
      await clearToasts(page);
      // The history is read again once the account is: wait for its new row.
      await seeText(page, "Pago a ", 30_000).catch(() => {});
      await shot(page, "wallet-after", { whole: true });
      return `${thirdPartyAddress.slice(0, 24)}… received ${PAYMENT_TUSDM} tUSDM; the account holds ${after / 1_000_000n}`;
    });

    // On request only (--only demo): merchant B charges the DEMO account of
    // deployments/preprod.json once, and then tries the three attacks on it.
    // Its plan has periods of five minutes, so a second charge of the period
    // can always be tried. It takes one charge out of the demo account, which
    // is why it is not part of a run that names no step.
    if (only !== null && only.has("demo")) {
      const merchantB = await testWallet("onesigne2emerchantb", "E2E MERCHANT B", "MNEMONIC_MERCHANT_B");
      wallets.push(merchantB);
      await step("demo", "MERCHANT B charges the demo account, then tries the three attacks", async () => {
        // The wallet is injected when a document loads: load it again.
        await page.evaluateOnNewDocument(injectWallets, [{ id: merchantB.id, name: merchantB.name }]);
        await page.reload({ waitUntil: "networkidle2" });
        await seeText(page, "Preprod · En vivo", 60_000);
        await connect(page, merchantB);
        await goTo(page, "/merchant");
        await page.waitForSelector("select");
        const listed = await page.evaluate((demo) => {
          const stored = JSON.parse(window.localStorage.getItem("onesign.accounts.v1") ?? "null");
          return stored?.accounts?.some((each) => each.address === demo) ?? false;
        }, DEMO_ADDRESS);
        if (!listed) {
          // A browser that kept other accounts: the demo's is pasted in, as a person would.
          await page.evaluate((text) => {
            const area = document.querySelector("textarea");
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
            setter.call(area, text);
            area.dispatchEvent(new Event("input", { bubbles: true }));
          }, JSON.stringify(deployed));
          await click(page, "Leer cuenta");
        }
        await page.select("select", DEMO_ADDRESS);
        const held = () => holding(DEMO_ADDRESS, TUSDM_UNIT);
        const before = await held();
        await clearToasts(page);
        await click(page, "Cobrar 20 tUSDM", { timeout: 6 * MINUTE });
        await outcome(
          page,
          async () => (await toasts(page)).some((toast) => toast.text.includes("Cobro confirmado")),
          { what: "the charge of the demo account" },
        );
        const charged = await held();
        if (before - charged !== tusdm(20)) {
          throw new Error(`The demo account went from ${before} to ${charged} base units`);
        }
        await goTo(page, "/security");
        const notes = [];
        for (const id of ["chargeTwice", "charge25", "chargeElsewhere"]) {
          const result = await cheat(id);
          if (result.verdict !== "refused") throw new Error(`${id} was ${result.verdict}: ${result.text}`);
          log(`    ${id}: ${result.text}`);
          log(`      node: ${brief(result.sent[0]?.body ?? "").slice(0, 700)}`);
          notes.push(`${id}: ${result.text}`);
        }
        const after = await held();
        if (after !== charged) throw new Error(`The demo account went from ${charged} to ${after}`);
        await page.evaluate(() =>
          document.querySelector("[data-cheat-button]")?.scrollIntoView({ block: "start" }),
        );
        await wait(400);
        await shot(page, "security-cheat-demo");
        return `charged once (${before / 1_000_000n} → ${charged / 1_000_000n} tUSDM); ${notes.join(" | ")}`;
      });
    }

    // Every transaction the app said was confirmed is on chain.
    for (const entry of report) {
      for (const txHash of entry.txs) {
        if (!(await onChain(txHash))) log(`  ! ${txHash} (${entry.step}) is not on chain`);
      }
    }
  } finally {
    await browser.close().catch(() => {});
    stopServer();
    log("\nWhat was done:");
    for (const entry of report) {
      log(`  ${entry.ok ? "✓" : "✗"} ${entry.step.padEnd(20)} ${entry.note}`);
      for (const txHash of entry.txs) log(`      https://preprod.cexplorer.io/tx/${txHash}`);
      if (entry.refused.length > 0) log(`      refused by the node: ${entry.refused.length}`);
    }
    if (state.account !== null) log(`\nAccount: ${state.account.address}`);
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(`\n${safe(error instanceof Error ? error.message : String(error))}`);
    process.exit(1);
  },
);
