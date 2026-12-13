// The whole flow of OneSign in a headless Chrome, against PREPROD, with real
// transactions. Run it with `just -f frontend/Justfile e2e-preprod`.
//
//   0. a wallet on mainnet           (told to switch; nothing can be sent)
//   1. C makes a plan                (MERCHANT_C, in "Mi negocio": the link)
//   2. USER opens the link           (no account: create, keep the copy,
//                                     put money in, subscribe; counts clicks)
//   3. C charges                     (MERCHANT_C; first a confirmation it declines)
//   4. USER cancels                  (three clicks, then the optional clean-up)
//   5. C charges after the cancel    (must be refused)
//   6. the faucet                    (USER: 100 tTEST into the wallet)
//   7. USER sends money              (refused to a OneSign account, then to a
//                                     third party)
//
// The three attacks the node refuses are a command of the off-chain CLI:
// `just -f off-chain/Justfile attack <double|over|elsewhere>`.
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
// plan's link, the subscription confirming, a charge, the cancellation.
//
// It starts the app's own development server, and stops it at the end. When
// one is already running for this folder it uses that one (Vite allows one
// per project); --url names a server to use without starting any.
//
// What it did is kept in e2e/.state/preprod.json (ignored by git: public chain
// data only), so that a run that stopped halfway goes on with the account it
// and the plan it had made; --fresh starts over with new ones.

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
const DEPOSIT_TUSDM = "30";
const PLAN_PRICE = "10";
const PLAN_NAME = "Café E2E";
const PAYMENT_TUSDM = "5";

// ------------------------------------------------------------ configuration

function readEnv(path, what) {
  if (!existsSync(path)) {
    console.error(`${what} is missing: ${path}`);
    process.exit(1);
  }
  return parseEnv(readFileSync(path, "utf-8"));
}

// As Vite reads them: frontend/.env.local, when there is one, over frontend/.env.
const appEnv = {
  ...readEnv(resolve(frontend, ".env"), "frontend/.env (see .env.example)"),
  ...(existsSync(resolve(frontend, ".env.local"))
    ? parseEnv(readFileSync(resolve(frontend, ".env.local"), "utf-8"))
    : {}),
};
const secrets = readEnv(
  process.env.ONESIGN_E2E_SECRETS ?? resolve(frontend, "..", "off-chain", ".env"),
  "The file with the test mnemonics (off-chain/.env, see off-chain/.env.example)",
);
const deployed = JSON.parse(
  readFileSync(resolve(frontend, "..", "deployments", "preprod.json"), "utf-8"),
);
const TUSDM_UNIT = deployed.tusdm.policyId + deployed.tusdm.assetName;

const apiKey = (appEnv.VITE_PROVIDER_API_KEY ?? "").trim();
if (apiKey === "") {
  console.error("VITE_PROVIDER_API_KEY is empty in frontend/.env and frontend/.env.local");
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

/**
 * A button of the open dialog, or of the page, by its text: exactly `text`,
 * or `{ starts }` / `{ includes }`. Enabled and on screen.
 */
async function button(page, text, { within, timeout = 20_000 } = {}) {
  const handle = await page.waitForFunction(
    (wanted, scope) => {
      const root =
        scope !== null
          ? document.querySelector(scope)
          : (document.querySelector("dialog[open]") ?? document);
      if (root === null) return false;
      const fits = (got) =>
        typeof wanted === "string"
          ? got === wanted
          : wanted.starts !== undefined
            ? got.startsWith(wanted.starts)
            : got.includes(wanted.includes);
      return (
        [...root.querySelectorAll("button, a")].find(
          (each) => fits(each.textContent.trim()) && !each.disabled && each.getClientRects().length > 0,
        ) ?? false
      );
    },
    { timeout, polling: 250 },
    text,
    within ?? null,
  );
  return handle.asElement();
}

/** The same, or null when there is none within `timeout`. */
function buttonOn(page, text, timeout = 1_000) {
  return button(page, text, { timeout }).catch(() => null);
}

/** Clicks a person makes, counted. */
function counter() {
  return {
    count: 0,
    add() {
      this.count += 1;
    },
    async click(page, text, options) {
      await click(page, text, options);
      this.count += 1;
    },
  };
}

async function click(page, text, options) {
  const found = await button(page, text, options);
  await found.click();
}

/**
 * "Deslizá para confirmar": the slider whose name starts with `action`
 * ("Enviar ", "Sí, cancelar", "Suscribirme"), confirmed with Enter, as the
 * keyboard does.
 */
async function slide(page, action, { within = "" } = {}) {
  const knob = await page.waitForFunction(
    (name, root) =>
      [...(root === "" ? document : document.querySelector(root) ?? document).querySelectorAll('[role="slider"]')].find(
        (each) => (each.getAttribute("aria-label") ?? "").startsWith(name) && !each.hasAttribute("aria-disabled"),
      ) ?? false,
    { timeout: 15_000 },
    action,
    within,
  );
  await knob.asElement().focus();
  await page.keyboard.press("Enter");
}

/** Closes the screen of a confirmed transaction ("Tocá para cerrar"), when one is up. */
async function closeSuccess(page, timeout = 5_000) {
  const shown = await page
    .waitForSelector(".success-dialog[open] .success-close", { timeout })
    .catch(() => null);
  if (shown === null) return false;
  await shown.click();
  await page.waitForFunction(() => document.querySelector(".success-dialog[open]") === null);
  return true;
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
  // Whatever the field holds goes first: a prefilled amount, an earlier try.
  await input.click();
  await input.evaluate((element) => element.select());
  await page.keyboard.press("Backspace");
  await input.type(value);
  const typed = await input.evaluate((element) => element.value);
  if (typed !== value) throw new Error(`The field "${label}" holds "${typed}", not "${value}"`);
}

/** Wait until the page shows `text` somewhere on screen. */
/** The splash of index.html covers the app, and its clicks, until it has drawn itself. */
async function splashGone(page) {
  await page.waitForFunction(() => document.getElementById("splash") === null, { timeout: 10_000 });
}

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

const MENU = 'header button[aria-label="Tu cuenta y tu wallet"]';

/** Disconnect the wallet that is connected, if any. */
async function disconnect(page) {
  if ((await page.$(MENU)) === null) return;
  await page.click(MENU);
  await click(page, "Desconectar");
  await page.waitForFunction(() => document.querySelector("dialog[open]") === null);
  await page.waitForSelector(MENU, { hidden: true });
}

/** Connect `wallet`, from the header, unless it is the one connected. */
async function connect(page, wallet) {
  const connected = await page.evaluate((menu) => document.querySelector(menu)?.textContent ?? null, MENU);
  if (connected !== null && connected.includes(wallet.name)) {
    await clearToasts(page);
    return;
  }
  await disconnect(page);
  await clearToasts(page);
  await click(page, { includes: "Conectar wallet" }, { within: "header" });
  await click(page, wallet.name);
  await seeText(page, `Wallet conectada: ${wallet.name}`);
  await page.waitForFunction(() => document.querySelector("dialog[open]") === null);
  await clearToasts(page);
}

// ---------------------------------------------------------------- the state

function loadState() {
  if (flags.fresh || !existsSync(stateFile)) return { account: null, plan: null, business: null, steps: {} };
  return { plan: null, business: null, ...JSON.parse(readFileSync(stateFile, "utf-8")) };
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
    args: ["--window-size=1600,1000"],
    defaultViewport: { width: 1600, height: 1000 },
  });
  const report = [];
  /** Every transaction the page handed to the provider, as it answered. */
  const submissions = [];

  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(30_000);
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
    // The steps find buttons by their Spanish words; the app's default is English.
    await page.evaluateOnNewDocument(() => {
      if (window.localStorage.getItem("onesign.locale") === null) window.localStorage.setItem("onesign.locale", "es");
    });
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
    // And the merchant's plans, as the browser that made them kept them.
    if (state.business !== null) {
      await page.evaluateOnNewDocument((business) => {
        if (window.localStorage.getItem("onesign.business.v1") !== null) return;
        window.localStorage.setItem("onesign.business.v1", business);
      }, state.business);
    }
    // A copy of the account is a download: it goes to e2e/.state.
    const cdp = await page.createCDPSession();
    await cdp.send("Browser.setDownloadBehavior", {
      behavior: "allow",
      downloadPath: dirname(stateFile),
    });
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
    await splashGone(page);
    await seeText(page, "Red de prueba · En línea", 60_000);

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
        // What the page showed when the step stopped.
        const shown = await page
          .evaluate(() => (document.querySelector("main") ?? document.body).innerText.replace(/\s+/g, " "))
          .catch(() => "");
        log(`    the page said: ${safe(shown).slice(0, 700)}`);
        await shot(page, `failed-${name}`);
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
    /** The page's own modules, which the development server serves one by one. */
    const ttestUnit = () =>
      page.evaluate(async () => (await import("/src/config/network.ts")).TTEST.unit);

    // 0. A wallet on another network cannot send anything.
    await step("network", "A wallet on mainnet is told to switch to the test network", async () => {
      await connect(page, mainnet);
      await seeText(page, "Tu wallet está en otra red. Cambiala a Preprod.");
      await goTo(page, "/");
      await click(page, "Cargar saldo");
      await seeText(page, "Cambiá tu wallet a Preprod.");
      const enabled = await page.evaluate(() =>
        [...document.querySelectorAll("dialog[open] button")].some(
          (each) => each.textContent.trim().startsWith("Cargar") && !each.disabled,
        ),
      );
      if (enabled) throw new Error("A top-up is offered to a wallet on mainnet");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector("dialog[open]") === null);
      return 'the top-up is disabled, with "Cambiá tu wallet a Preprod."';
    });

    // 1. Task 3, first half: the merchant makes a plan and gets its link.
    await step("plan", `MERCHANT C makes a plan: ${PLAN_PRICE} USDM every minute`, async () => {
      if (state.plan !== null) return `kept from an earlier run: ${state.plan.url}`;
      await connect(page, merchantC);
      const clicks = counter();
      await goTo(page, "/business");
      clicks.add();
      await clicks.click(page, "Nuevo plan");
      await fill(page, "Nombre del plan", PLAN_NAME);
      await fill(page, "Precio en dólares", PLAN_PRICE);
      await clicks.click(page, "Cada minuto (demo)");
      await clicks.click(page, "USDM de prueba");
      await clicks.click(page, "Crear plan");
      await seeText(page, "Link para compartir");
      const url = await page.evaluate(
        () => document.querySelector("dialog[open] p.font-mono")?.textContent.trim() ?? "",
      );
      if (!url.includes("/subscribe?plan=")) throw new Error(`The link shown is "${url}"`);
      await shot(page, "plan-share");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.querySelector("dialog[open]") === null);
      state.plan = { name: PLAN_NAME, url };
      state.business = await page.evaluate(() => window.localStorage.getItem("onesign.business.v1"));
      saveState(state);
      // "Mi negocio", "Nuevo plan", the frequency, the money, "Crear plan";
      // the link is on screen, and "Copiar link" would be the next.
      return `${clicks.count} clicks to the link: ${url}`;
    });

    // 2. Task 1: someone opens the link with no account, and ends subscribed.
    await step("subscribe", "USER opens the link with no account and subscribes", async () => {
      if (state.plan === null) throw new Error("No plan: run the plan step first");
      await disconnect(page);
      if (state.account === null) {
        // The newcomer's browser knows no account: not even the sample one,
        // which USER's key owns.
        await page.evaluate(() =>
          window.localStorage.setItem(
            "onesign.accounts.v1",
            JSON.stringify({ accounts: [], selected: { wallet: null, merchant: null } }),
          ),
        );
      }
      await page.goto(state.plan.url, { waitUntil: "networkidle2" });
      await splashGone(page);
      await seeText(page, PLAN_NAME);
      const clicks = counter();
      const signedBefore = user.signed;
      const done = () =>
        page.evaluate((name) => document.body.innerText.includes(`¡Listo! Te suscribiste a ${name}`), PLAN_NAME);
      if (!(await done()) && (await buttonOn(page, "Ver mis suscripciones", 3_000)) !== null) {
        return "already subscribed";
      }
      await clicks.click(page, "Suscribirme");
      shotWhen(page, "Confirmación", "subscribe-stepper", 30 * MINUTE);
      // Whatever the page asks for next, as a person would: the wallet, the
      // account, its copy, money, and the plan's button again.
      const deadline = Date.now() + 8 * TX_TIMEOUT;
      const did = [];
      while (!(await done())) {
        if (Date.now() > deadline) throw new Error(`Not subscribed in time; did ${did.join(", ")}`);
        await closeSuccess(page, 100);
        const failed = (await toasts(page)).find((toast) => toast.kind === "error");
        if (failed !== undefined) throw new Error(`Subscribing failed: ${failed.text}`);
        if (state.account === null) {
          state.account = await page.evaluate(() => {
            const stored = JSON.parse(window.localStorage.getItem("onesign.accounts.v1") ?? "null");
            return stored?.accounts?.[0] ?? null;
          });
          if (state.account !== null) saveState(state);
        }
        const next = await page.evaluate((walletName) => {
          const enabled = (text, starts = false) =>
            [...document.querySelectorAll("main button")].some(
              (each) =>
                (starts ? each.textContent.trim().startsWith(text) : each.textContent.trim() === text) &&
                !each.disabled &&
                each.getClientRects().length > 0,
            );
          if (enabled(walletName)) return "wallet";
          if (enabled("Crear mi cuenta")) return "create";
          if (enabled("Guardar copia y seguir")) return "backup";
          if (enabled("Cargar ", true) && document.body.innerText.includes("¿Cuánto querés cargar?")) return "fund";
          if (enabled("Suscribirme")) return "subscribe";
          if (document.querySelector('main [role="slider"]:not([aria-disabled])') !== null) return "slide";
          return null;
        }, user.name);
        if (next === "wallet") await clicks.click(page, user.name);
        else if (next === "create") await clicks.click(page, "Crear mi cuenta");
        else if (next === "backup") await clicks.click(page, "Guardar copia y seguir");
        else if (next === "fund") {
          await fill(page, "¿Cuánto querés cargar?", DEPOSIT_TUSDM);
          await clicks.click(page, { starts: "Cargar " });
        } else if (next === "subscribe") await clicks.click(page, "Suscribirme");
        else if (next === "slide") {
          await slide(page, "", { within: "main" });
          clicks.add();
        }
        if (next !== null) {
          did.push(next);
          log(`    ${next}`);
          await wait(1_500);
        } else {
          await wait(1_000);
        }
      }
      await shot(page, "subscribed-screen");
      await closeSuccess(page, 10_000);
      await shot(page, "subscribed");
      if (state.account === null) throw new Error("The new account was not kept");
      state.business = await page.evaluate(() => window.localStorage.getItem("onesign.business.v1"));
      saveState(state);
      const held = await balance();
      return `${clicks.count} clicks (Suscribirme, ${did.join(", ")}), ${user.signed - signedBefore} signatures; the account holds ${held / 1_000_000n} tUSDM`;
    });

    /** "Cobrar ahora" on the customer's card of the plan, once it can be pressed. */
    const chargeButton = (timeout) =>
      page
        .waitForFunction(
          (name) => {
            const card = [...document.querySelectorAll("article")].find(
              (each) =>
                each.innerText.includes(name) &&
                [...each.querySelectorAll("button")].some((b) => b.textContent.trim().startsWith("Cobrar ahora")),
            );
            const found = card
              ? [...card.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith("Cobrar ahora"))
              : undefined;
            return found !== undefined && !found.disabled ? found : false;
          },
          { timeout, polling: 500 },
          PLAN_NAME,
        )
        .then((handle) => handle.asElement());

    const asMerchant = async () => {
      await connect(page, merchantC);
      await goTo(page, "/business");
      await seeText(page, PLAN_NAME);
    };

    const LATE = /venció|Ya no queda tiempo|Ya cobraste esta vez/;

    // 3. Task 3, second half: the merchant charges. First it declines a signature.
    await step("decline", "MERCHANT C declines a confirmation", async () => {
      await asMerchant();
      let said;
      for (let attempt = 1; said === undefined; attempt++) {
        await clearToasts(page);
        merchantC.declineNext = true;
        await (await chargeButton(8 * MINUTE)).click();
        const deadline = Date.now() + 3 * MINUTE;
        while (said === undefined && Date.now() < deadline) {
          const shown = await toasts(page);
          said = shown.find((toast) => toast.text.includes("Cancelaste la confirmación"));
          if (said === undefined && shown.some((toast) => toast.kind === "error")) break;
          await wait(500);
        }
        if (said === undefined && attempt >= 5) throw new Error("The wallet was never asked to confirm");
      }
      if (said.kind === "error") throw new Error("A declined confirmation is shown as an error");
      if (/Error|stack|at \w+ \(/.test(said.text)) throw new Error(`The toast shows internals: ${said.text}`);
      merchantC.declineNext = false;
      return `the toast says: "${said.text}"`;
    });

    await step("charge", `MERCHANT C charges ${PLAN_PRICE} USDM`, async () => {
      await asMerchant();
      const before = await balance();
      for (let attempt = 1; attempt <= 8; attempt++) {
        await clearToasts(page);
        const pressed = await chargeButton(6 * MINUTE);
        await shot(page, "business");
        await pressed.click();
        try {
          await outcome(
            page,
            async () => (await toasts(page)).some((toast) => toast.text.includes("Cobraste")),
            { what: "the charge" },
          );
          const after = await balance();
          if (before - after !== tusdm(PLAN_PRICE)) {
            throw new Error(`The account went from ${before} to ${after} base units`);
          }
          return `the account went from ${before / 1_000_000n} to ${after / 1_000_000n} tUSDM (attempt ${attempt})`;
        } catch (error) {
          // A period of one minute is short for preprod: a charge that no
          // block took before the period closed is tried in the next one.
          const text = String(error.message);
          if (!LATE.test(text)) throw error;
          log(`    attempt ${attempt}: ${text}`);
        }
      }
      throw new Error("No charge landed in 8 periods");
    });

    // 4. Task 2: the person cancels, in three clicks.
    await step("cancel", "USER cancels the subscription", async () => {
      await connect(page, user);
      const clicks = counter();
      await goTo(page, "/subscriptions");
      clicks.add();
      const signedBefore = user.signed;
      const offered = await buttonOn(page, "Cancelar suscripción", 30_000);
      if (offered !== null) {
        await clicks.click(page, "Cancelar suscripción");
        await slide(page, "Sí, cancelar", { within: "dialog[open]" });
        clicks.add();
        await outcome(
          page,
          async () => (await toasts(page)).some((toast) => toast.text.includes("ya no te puede cobrar")),
          { what: "cancelling" },
        );
        await closeSuccess(page, 10_000);
      }
      await shot(page, "cancelled");
      // What is left of the merchant in the account is optional to take out.
      const leftover = await buttonOn(page, "Borrarlo del todo", 60_000);
      let note = "";
      if (leftover !== null) {
        await clearToasts(page);
        await click(page, "Borrarlo del todo");
        await outcome(
          page,
          async () => (await toasts(page)).some((toast) => toast.text.includes("ya no figura en tu cuenta")),
          { timeout: 4 * TX_TIMEOUT, what: "taking the merchant out of the account" },
        );
        note = ', then "Borrarlo del todo"';
      }
      return `${offered === null ? "already cancelled" : `${clicks.count} clicks`}${note}: ${user.signed - signedBefore} signatures`;
    });

    // 5. After the cancellation the merchant has nothing to charge.
    await step("charge-after-cancel", "MERCHANT C tries to charge after the cancellation", async () => {
      await asMerchant();
      const before = await balance();
      const why = await page
        .waitForFunction(
          (name) => {
            // A customer's card: once its subscription is gone it no longer names the plan.
            const card = [...document.querySelectorAll("article")].find(
              (each) => each.innerText.includes("Cliente ") && !each.innerText.includes("Plan de ejemplo"),
            );
            if (card === undefined) return false;
            return (
              [
                "Esta cuenta no tiene una suscripción tuya.",
                "Canceló la suscripción",
                "La suscripción terminó",
              ].find((text) => card.innerText.includes(text)) ?? false
            );
          },
          { timeout: 60_000, polling: 500 },
          PLAN_NAME,
        )
        .then((found) => found.jsonValue());
      const offered = await page.evaluate(() =>
        [...document.querySelectorAll("article button")].some(
          (each) => each.textContent.trim().startsWith("Cobrar ahora") && !each.disabled,
        ),
      );
      if (offered) throw new Error("The merchant is still offered a charge");
      await shot(page, "charge-after-cancel");
      if (flags.preview) return `no charge is offered: "${why}"`;
      // The charge itself, as the button would run it, with the page's own
      // modules and the merchant's wallet: what a screen that had not caught
      // up with the cancellation would come to. It refuses before building.
      const attempt = await page.evaluate(
        async ({ address, wallet, settings, name }) => {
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
          const business = JSON.parse(window.localStorage.getItem("onesign.business.v1"));
          const plan = business.plans.find((each) => each.name === name);
          const session = await tx.openTxSession({
            chain: onesign.openChain(providers.createProvider(settings)),
            wallet: await wallets.enableWallet(wallet),
            onProgress() {},
            signal: new AbortController().signal,
          });
          try {
            await actions.charge(session, record, () => Date.now(), {
              payee: plan.payee,
              asset: onesign.assetOfUnit(plan.unit),
              amount: BigInt(plan.amount),
              periodMs: plan.periodMs,
            });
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
          name: PLAN_NAME,
        },
      );
      if (attempt.charged || attempt.code !== "NO_PERMISSION") {
        throw new Error(`A charge after the cancellation came to ${JSON.stringify(attempt)}`);
      }
      const after = await balance();
      if (after !== before) throw new Error(`The account went from ${before} to ${after} base units`);
      return `no charge is offered ("${why}"), and the charge itself refuses with ${attempt.code}: "${attempt.said}"; the account still holds ${after / 1_000_000n} tUSDM`;
    });

    // 6. Test money from the faucet, into the wallet.
    await step("faucet", "USER gets test money from the faucet", async () => {
      await connect(page, user);
      const unit = flags.preview ? null : await ttestUnit();
      const before = unit === null ? 0n : await holding(user.address, unit);
      await click(page, "Conseguir saldo de prueba");
      await outcome(
        page,
        async () => (await toasts(page)).some((toast) => toast.text.includes("Listo: tenés $100 de prueba")),
        { what: "the faucet" },
      );
      if (unit === null) return "the toast says the money arrived";
      const after = await holding(user.address, unit);
      if (after <= before) throw new Error(`The wallet went from ${before} to ${after} base units of tTEST`);
      return `the wallet went from ${before} to ${after} base units of tTEST`;
    });

    // 7. The owner sends money to a third party; never to a OneSign account (OS-01).
    await step("send", `USER sends ${PAYMENT_TUSDM} USDM to a third party`, async () => {
      await connect(page, user);
      await goTo(page, "/");
      const before = await balance();
      await click(page, "Enviar");
      await fill(page, "¿A quién? (dirección de su wallet)", accountAddress());
      await seeText(page, "Esa es una cuenta OneSign.");
      await fill(page, "¿A quién? (dirección de su wallet)", thirdPartyAddress);
      // Whom, then how much: the amount is the second step.
      await click(page, "Continuar");
      await fill(page, "¿Cuánto?", PAYMENT_TUSDM);
      await slide(page, "Enviar ", { within: "dialog[open]" });
      await outcome(
        page,
        async () => (await toasts(page)).some((toast) => toast.text.includes("Listo: enviaste")),
        { what: "the payment" },
      );
      await shot(page, "sent-screen");
      await closeSuccess(page, 10_000);
      await outcome(page, async () => !(await dialogOpen(page)), { what: "the payment" });
      const after = await balance();
      const received = await holding(thirdPartyAddress, TUSDM_UNIT);
      if (before - after !== tusdm(PAYMENT_TUSDM) || received !== tusdm(PAYMENT_TUSDM)) {
        throw new Error(`The account went from ${before} to ${after}; the third party holds ${received}`);
      }
      await clearToasts(page);
      await goTo(page, "/activity");
      await wait(2_000);
      await shot(page, "activity", { whole: true });
      return `a OneSign account is refused as a recipient; ${thirdPartyAddress.slice(0, 24)}… received ${PAYMENT_TUSDM}; the account holds ${after / 1_000_000n}`;
    });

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
