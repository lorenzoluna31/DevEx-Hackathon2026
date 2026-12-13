// Someone who connects a wallet of their own, in a headless Chrome, against
// the Vite development server this script starts on its own. The wallet is a
// pretend one, in the page: it answers the reading calls of CIP-30 with an
// address of its own and a balance this script sets, and signs nothing.
//
//   node e2e/own-wallet.mjs
//   ONESIGN_URL=https://onesign.pages.dev node e2e/own-wallet.mjs   # the published app
//
// It checks that with no wallet the app shows the sample account, marked as
// such; that a wallet with no account here starts at zero, with nothing of the
// sample in it (no balance, plans, subscriptions or movements), and that the
// steps to an account ask first for test ADA, with the address to copy and the
// faucet; that the sample account is a look the person asks for, with a way
// back; that a change of wallet in the extension moves the view without a
// reload; and that the step gives way to "Create your account" once the ADA
// is there, read again on its own.

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import puppeteer from "puppeteer-core";
import { createServer } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FAUCET = "https://docs.cardano.org/cardano-testnets/tools/faucet";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const results = [];
async function check(name, run) {
  try {
    await run();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name}`);
  } catch (error) {
    results.push({ name, ok: false });
    console.log(`  ✗ ${name}: ${error.message}`);
  }
}
function expect(value, message) {
  if (!value) throw new Error(message);
}

/** Two wallets nobody has used: a base address on the test network each, as hex. */
const WALLET_A = `00${"a1".repeat(28)}${"b1".repeat(28)}`;
const WALLET_B = `00${"a2".repeat(28)}${"b2".repeat(28)}`;
/** A balance of no ADA and one of 50 ADA, as the CBOR of a value. */
const NO_ADA = "00";
const FIFTY_ADA = "1a02faf080";

/** Runs in the page before its scripts: a wallet under `window.cardano.test`, set from `window.__wallet`. */
function inject({ address, balance }) {
  window.__wallet = { address, balance };
  const answers = {
    getNetworkId: () => 0,
    getChangeAddress: () => window.__wallet.address,
    getUsedAddresses: () => [window.__wallet.address],
    getUnusedAddresses: () => [],
    getRewardAddresses: () => [`e0${window.__wallet.address.slice(58)}`],
    getBalance: () => window.__wallet.balance,
    getUtxos: () => [],
    getCollateral: () => [],
    getExtensions: () => [],
  };
  const refuse = async () => {
    throw { code: 2, info: "The pretend wallet signs nothing." };
  };
  window.cardano = window.cardano ?? {};
  window.cardano.test = {
    name: "Test wallet",
    icon: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="#EC4899"/></svg>'),
    apiVersion: "1.0.0",
    supportedExtensions: [],
    isEnabled: async () => true,
    enable: async () => {
      const api = { experimental: { getCollateral: async () => [] }, signTx: refuse, signData: refuse, submitTx: refuse };
      for (const [method, answer] of Object.entries(answers)) api[method] = async () => answer();
      return api;
    },
  };
  // The wallet of the last visit is connected again on its own.
  localStorage.setItem("onesign.wallet", "test");
}

// Against the app published at ONESIGN_URL, or a development server of its own.
const server = process.env.ONESIGN_URL
  ? null
  : await createServer({ root: resolve(here, ".."), logLevel: "error", server: { port: 0, strictPort: false } });
await server?.listen();
const base = (process.env.ONESIGN_URL ?? server?.resolvedUrls.local[0] ?? "").replace(/\/+$/, "");
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });

async function open(path, wallet, { width = 1440, height = 900 } = {}) {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => localStorage.setItem("onesign.theme", "dark"));
  if (wallet !== null) await page.evaluateOnNewDocument(inject, wallet);
  await page.setViewport({ width, height });
  await page.goto(`${base}${path}`, { waitUntil: "networkidle2", timeout: 60_000 });
  await page.waitForFunction(() => document.getElementById("splash") === null, { timeout: 10_000 });
  return page;
}

const text = (page) => page.evaluate(() => document.querySelector("main")?.innerText ?? "");
const waitForText = (page, words, timeout = 15_000) =>
  page.waitForFunction((needle) => (document.querySelector("main")?.innerText ?? "").includes(needle), { timeout }, words);
async function clickText(page, words) {
  const handle = await page.waitForFunction(
    (needle) =>
      [...document.querySelectorAll("main button, main a")].find((element) => element.textContent.trim() === needle) ?? null,
    { timeout: 10_000 },
    words,
  );
  await handle.asElement().click();
}
async function goTo(page, section) {
  const link = await page.waitForSelector(`nav a[href="${section}"]`, { timeout: 10_000 });
  await link.click();
  await wait(700);
}
const SAMPLE = ["Demo API Pro", "Demo Analytics"];

try {
  console.log(`Own-wallet checks against ${base}`);

  await check("with no wallet, the app shows the sample account, marked as such, in English", async () => {
    const page = await open("/", null);
    await waitForText(page, "You're looking at the sample account");
    expect((await page.evaluate(() => document.documentElement.lang)) === "en", "the page is not in English");
    await page.close();
  });

  const page = await open("/", { address: WALLET_A, balance: NO_ADA });

  await check("a wallet with no account starts at zero, with the steps to an account", async () => {
    await waitForText(page, "To start you need test ADA (it's free)");
    const seen = await text(page);
    expect(seen.includes("$0.00"), "no $0.00 on the home page");
    expect(seen.includes("Your account starts at zero"), "the home page does not say it starts at zero");
    expect(!seen.includes("You're looking at the sample account"), "the sample account is shown as the person's");
    for (const word of SAMPLE) expect(!seen.includes(word), `${word} is on the home page`);
  });

  await check("the test-ADA step has the address to copy and the faucet, set to choose Preprod", async () => {
    const seen = await text(page);
    expect(seen.includes("Copy my address"), "no button to copy the address");
    expect(seen.includes("choose Preprod and paste your address"), "the faucet's steps are missing");
    const faucet = await page.$$eval("main a", (links) => links.map((link) => link.href));
    expect(faucet.includes(FAUCET), `no link to the faucet: ${faucet.join(", ")}`);
    const address = await page.evaluate(() =>
      [...document.querySelectorAll("main p")].map((p) => p.textContent).find((line) => line.startsWith("addr_test1")),
    );
    expect(address !== undefined, "the wallet's address is not shown");
  });

  await check("subscriptions, activity and the business are empty, with nothing of the sample", async () => {
    await goTo(page, "/subscriptions");
    let seen = await text(page);
    expect(seen.includes("You have no subscriptions yet."), "subscriptions are not empty");
    for (const word of SAMPLE) expect(!seen.includes(word), `${word} is among the subscriptions`);
    await goTo(page, "/activity");
    seen = await text(page);
    expect(seen.includes("Every movement of your account will show here"), "activity has no friendly empty state");
    await goTo(page, "/business");
    seen = await text(page);
    for (const word of SAMPLE) expect(!seen.includes(word), `${word} is in My business`);
    await goTo(page, "/");
  });

  await check("the sample account is a look the person asks for, with a way back", async () => {
    await clickText(page, "See the sample account");
    await waitForText(page, "You're looking at the sample account");
    await clickText(page, "Back to my account");
    await waitForText(page, "To start you need test ADA (it's free)");
  });

  await check("a change of wallet in the extension moves the view, with no reload", async () => {
    const addressOf = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("main p")].map((p) => p.textContent).find((line) => line.startsWith("addr_test1")),
      );
    const before = await addressOf();
    await clickText(page, "See the sample account");
    await waitForText(page, "You're looking at the sample account");
    await page.evaluate((address) => {
      window.__marker = "same page";
      window.__wallet.address = address;
      // Back from the extension's popup, the page has the focus again.
      window.dispatchEvent(new Event("focus"));
    }, WALLET_B);
    await waitForText(page, "To start you need test ADA (it's free)");
    const after = await addressOf();
    expect(after !== undefined && after !== before, `the address did not change: ${before} → ${after}`);
    expect((await page.evaluate(() => window.__marker)) === "same page", "the page was reloaded");
  });

  await check("once the test ADA is there, the step gives way to creating the account, on its own", async () => {
    await page.evaluate((balance) => {
      window.__wallet.balance = balance;
    }, FIFTY_ADA);
    // No focus and no click: the step reads the wallet again by itself.
    await waitForText(page, "Create your account", 20_000);
    expect(!(await text(page)).includes("To start you need test ADA"), "the test-ADA step is still there");
  });

  await check("on a phone, the zero view fits the screen", async () => {
    const phone = await open("/", { address: WALLET_A, balance: NO_ADA }, { width: 375, height: 812 });
    await waitForText(phone, "To start you need test ADA (it's free)");
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow <= 0, `the page is ${overflow}px wider than the screen`);
    await phone.close();
  });
  await page.close();
} finally {
  await browser.close();
  await server?.close();
}

const failed = results.filter((each) => !each.ok);
console.log(`${results.length - failed.length} of ${results.length} own-wallet checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
