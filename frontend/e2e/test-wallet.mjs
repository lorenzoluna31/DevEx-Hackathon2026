// The test wallet of the page, in a headless Chrome with no wallet extension,
// against the Vite development server this script starts on its own (or the
// app published at ONESIGN_URL). No transaction is made.
//
//   node e2e/test-wallet.mjs
//   ONESIGN_URL=https://onesign.pages.dev node e2e/test-wallet.mjs   # the published app
//
// It checks that step 1 offers "Use a test wallet in this browser" first and
// Lace and Eternl next to it; that the wallet it makes shows its address and
// the test-ADA step; that a reload opens the same wallet again; that a private
// window (another browser context) gets a wallet of its own; that the 24 words
// are shown behind a warning, and are in no request the page makes and on no
// line of its console; that deleting the wallet leaves the page disconnected;
// that with an extension the extension comes first and the test wallet last;
// that a person can change from the test wallet to an extension and back, and
// finds the same test wallet; that it all fits a phone; and that no console said the Content Security
// Policy refused something (against ONESIGN_URL, that the page has the policy
// as a header too).

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import puppeteer from "puppeteer-core";
import { createServer } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const WORDS_KEY = "onesign.testWallet.v1";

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

const server = process.env.ONESIGN_URL
  ? null
  : await createServer({ root: resolve(here, ".."), logLevel: "error", server: { port: 0, strictPort: false } });
await server?.listen();
const base = (process.env.ONESIGN_URL ?? server?.resolvedUrls.local[0] ?? "").replace(/\/+$/, "");
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });

/** Everything a page sent out and printed: each request's URL, headers and body, and each console line. */
const outgoing = [];

/** A page in a context of its own: a private window, with nothing kept from another. */
async function open(path, { context = null, width = 1440, height = 900, extension = false } = {}) {
  const ctx = context ?? (await browser.createBrowserContext());
  const page = await ctx.newPage();
  page.on("request", (request) => {
    outgoing.push(`${request.method()} ${request.url()} ${JSON.stringify(request.headers())} ${request.postData() ?? ""}`);
  });
  page.on("console", (message) => outgoing.push(`console ${message.type()} ${message.text()}`));
  page.on("pageerror", (error) => outgoing.push(`pageerror ${error.message}`));
  await page.evaluateOnNewDocument(() => localStorage.setItem("onesign.theme", "dark"));
  if (extension) {
    // A pretend extension that signs nothing. It refuses to connect (what
    // matters is that it is listed), or with extension: "connects" answers the
    // reading calls of CIP-30 with an address of its own and no ADA.
    await page.evaluateOnNewDocument((connects) => {
      const address = `00${"a3".repeat(28)}${"b3".repeat(28)}`;
      const answers = {
        getNetworkId: () => 0,
        getChangeAddress: () => address,
        getUsedAddresses: () => [address],
        getUnusedAddresses: () => [],
        getRewardAddresses: () => [`e0${address.slice(58)}`],
        getBalance: () => "00",
        getUtxos: () => [],
        getCollateral: () => [],
        getExtensions: () => [],
      };
      const refuse = async () => {
        throw { code: 2, info: "The pretend wallet signs nothing." };
      };
      window.cardano = window.cardano ?? {};
      window.cardano.pretend = {
        name: "Pretend Wallet",
        icon: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="#EC4899"/></svg>'),
        apiVersion: "1.0.0",
        supportedExtensions: [],
        isEnabled: async () => false,
        enable: async () => {
          if (!connects) throw { code: -3, info: "user canceled" };
          const api = { experimental: { getCollateral: async () => [] }, signTx: refuse, signData: refuse, submitTx: refuse };
          for (const [method, answer] of Object.entries(answers)) api[method] = async () => answer();
          return api;
        },
      };
    }, extension === "connects");
  }
  await page.setViewport({ width, height });
  await page.goto(`${base}${path}`, { waitUntil: "networkidle2", timeout: 60_000 });
  await page.waitForFunction(() => document.getElementById("splash") === null, { timeout: 10_000 });
  return { page, context: ctx };
}

const text = (page) => page.evaluate(() => document.body.innerText);
const waitForText = (page, words, timeout = 20_000) =>
  page.waitForFunction((needle) => document.body.innerText.includes(needle), { timeout }, words);
async function clickText(page, words, within = "body") {
  const handle = await page.waitForFunction(
    (needle, scope) =>
      [...document.querySelectorAll(`${scope} button, ${scope} a`)].find(
        (element) => element.textContent.trim() === needle && !element.disabled,
      ) ?? null,
    { timeout: 10_000 },
    words,
    within,
  );
  await handle.asElement().click();
}
const addressOf = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("main p")].map((p) => p.textContent.trim()).find((line) => line.startsWith("addr_test1")),
  );
const storedWords = (page) =>
  page.evaluate((key) => (localStorage.getItem(key) ?? "").split(" ").filter(Boolean), WORDS_KEY);

/** The header's button of the wallet connected, to open the wallet dialog. */
async function openWalletDialog(page, name = "Test wallet") {
  const handle = await page.waitForFunction(
    (needle) => [...document.querySelectorAll("header button")].find((button) => button.textContent.includes(needle)) ?? null,
    { timeout: 10_000 },
    name,
  );
  await handle.asElement().click();
  await page.waitForSelector("dialog[open]", { timeout: 5_000 });
}

try {
  console.log(`Test-wallet checks against ${base}`);
  const first = await open("/start");
  const { page } = first;
  let address = "";
  let words = [];

  await check("with no extension, step 1 offers the test wallet first, then Lace and Eternl", async () => {
    await waitForText(page, "Use a test wallet in this browser");
    const order = await page.evaluate(() =>
      [...document.querySelectorAll("main button, main a")]
        .map((element) => element.textContent.trim())
        .filter((label) => ["Use a test wallet in this browser", "Install Lace", "Install Eternl"].includes(label)),
    );
    expect(
      JSON.stringify(order) === JSON.stringify(["Use a test wallet in this browser", "Install Lace", "Install Eternl"]),
      `the order is ${order.join(", ")}`,
    );
    expect((await storedWords(page)).length === 0, "a wallet was made before it was asked for");
  });

  await check("'Use a test wallet' makes a wallet, shows its address and the test-ADA step", async () => {
    await clickText(page, "Use a test wallet in this browser", "main");
    await waitForText(page, "To start you need test ADA (it's free)");
    address = (await addressOf(page)) ?? "";
    expect(address.startsWith("addr_test1q"), `no address of the test network: ${address}`);
    words = await storedWords(page);
    expect(words.length === 24, `${words.length} words kept`);
    const header = await page.evaluate(() => document.querySelector("header")?.innerText ?? "");
    expect(header.includes("Test wallet"), "the header does not name the test wallet");
  });

  await check("a reload opens the same wallet again, connected", async () => {
    await page.reload({ waitUntil: "networkidle2" });
    await page.waitForFunction(() => document.getElementById("splash") === null, { timeout: 10_000 });
    await waitForText(page, "To start you need test ADA (it's free)");
    const again = await addressOf(page);
    expect(again === address, `the address changed: ${address} → ${again}`);
  });

  await check("a private window gets a test wallet of its own", async () => {
    const other = await open("/start");
    await clickText(other.page, "Use a test wallet in this browser", "main");
    await waitForText(other.page, "To start you need test ADA (it's free)");
    const otherAddress = await addressOf(other.page);
    expect(otherAddress?.startsWith("addr_test1q") && otherAddress !== address, `the same address: ${otherAddress}`);
    await other.context.close();
  });

  await check("the dialog says what the wallet is, and shows the 24 words behind a warning", async () => {
    await openWalletDialog(page);
    await waitForText(page, "Test wallet kept in this browser. Test network only: never use real money with it.");
    await clickText(page, "Show the 24 words", "dialog[open]");
    await waitForText(page, "anyone who sees them can use it");
    const before = await page.evaluate(() => document.querySelectorAll("dialog[open] ol li").length);
    expect(before === 0, "the words were shown before the warning was accepted");
    await clickText(page, "Show them", "dialog[open]");
    await page.waitForSelector("dialog[open] ol li", { timeout: 5_000 });
    const shown = await page.evaluate(() =>
      [...document.querySelectorAll("dialog[open] ol li")].map((li) => li.textContent.replace(/^\d+\.\s*/, "").trim()),
    );
    expect(JSON.stringify(shown) === JSON.stringify(words), "the words shown are not the wallet's");
    await clickText(page, "Hide the words", "dialog[open]");
  });

  await check("the words are in no request the pages made and on no line of their consoles", async () => {
    expect(outgoing.length > 0, "nothing was recorded");
    const secrets = [words.join(" "), ...words.slice(0, -2).map((_, i) => words.slice(i, i + 3))].flatMap((each) =>
      typeof each === "string" ? [each] : [each.join(" "), each.join("%20"), each.join("+"), each.join(","), JSON.stringify(each).slice(1, -1)],
    );
    const leaks = outgoing.filter((line) => secrets.some((secret) => line.includes(secret)));
    expect(leaks.length === 0, `${leaks.length} line(s) carry the words`);
    const requests = outgoing.filter((line) => !line.startsWith("console") && !line.startsWith("pageerror"));
    console.log(`    (${requests.length} requests and ${outgoing.length - requests.length} console lines read)`);
  });

  await check("'Delete this test wallet' asks first, then leaves the page disconnected", async () => {
    await clickText(page, "Delete this test wallet", "dialog[open]");
    await waitForText(page, "without this wallet you cannot sign for the account");
    await clickText(page, "Delete it", "dialog[open]");
    await waitForText(page, "Test wallet deleted");
    expect((await storedWords(page)).length === 0, "the words are still kept");
    await page.reload({ waitUntil: "networkidle2" });
    await page.waitForFunction(() => document.getElementById("splash") === null, { timeout: 10_000 });
    await waitForText(page, "Use a test wallet in this browser");
    const header = await page.evaluate(() => document.querySelector("header")?.innerText ?? "");
    expect(header.includes("Connect wallet"), "the header does not ask to connect a wallet");
  });
  await first.context.close();

  await check("with an extension, the extension comes first and the test wallet last", async () => {
    const withExtension = await open("/start", { extension: true });
    await waitForText(withExtension.page, "Pretend Wallet");
    const order = await withExtension.page.evaluate(() =>
      [...document.querySelectorAll("main li button")].map((button) => button.textContent.trim()),
    );
    expect(order.length === 2 && order[0] === "Pretend Wallet" && order[1] === "Use a test wallet in this browser", `the options are ${order.join(", ")}`);
    expect((await text(withExtension.page)).includes("Or use a test wallet in this browser"), "no line before the test wallet");
    await withExtension.context.close();
  });

  await check("a person can change from the test wallet to an extension and back, and finds the same test wallet", async () => {
    const both = await open("/start", { extension: "connects" });
    const { page: tab } = both;
    const addressOtherThan = (other) =>
      tab.waitForFunction(
        (old) =>
          [...document.querySelectorAll("main p")]
            .map((p) => p.textContent.trim())
            .find((line) => line.startsWith("addr_test1") && line !== old) ?? null,
        { timeout: 20_000 },
        other,
      ).then((handle) => handle.jsonValue());
    const headerSays = (name) =>
      tab.waitForFunction((needle) => (document.querySelector("header")?.innerText ?? "").includes(needle), { timeout: 20_000 }, name);

    await clickText(tab, "Use a test wallet in this browser", "main");
    await headerSays("Test wallet");
    const testAddress = await addressOtherThan("");
    const kept = await storedWords(tab);
    expect(testAddress.startsWith("addr_test1q") && kept.length === 24, `the test wallet is ${testAddress}, with ${kept.length} words`);

    await openWalletDialog(tab, "Test wallet");
    await clickText(tab, "Disconnect", "dialog[open]");
    await clickText(tab, "Pretend Wallet", "main");
    await headerSays("Pretend Wallet");
    const extensionAddress = await addressOtherThan(testAddress);
    expect(extensionAddress.startsWith("addr_test1"), `the extension shows ${extensionAddress}`);

    await openWalletDialog(tab, "Pretend Wallet");
    await clickText(tab, "Disconnect", "dialog[open]");
    await clickText(tab, "Use a test wallet in this browser", "main");
    await headerSays("Test wallet");
    const back = await addressOtherThan(extensionAddress);
    expect(back === testAddress, `the test wallet came back as ${back}, not ${testAddress}`);
    expect(JSON.stringify(await storedWords(tab)) === JSON.stringify(kept), "the test wallet's words changed");
    await both.context.close();
  });

  await check("on a phone (375 px), the test wallet and its test-ADA step fit the screen", async () => {
    const phone = await open("/start", { width: 375, height: 812 });
    await clickText(phone.page, "Use a test wallet in this browser", "main");
    await waitForText(phone.page, "To start you need test ADA (it's free)");
    const overflow = await phone.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow <= 0, `the page is ${overflow}px wider than the screen`);
    if (process.env.ONESIGN_SHOTS) {
      await phone.page.screenshot({ path: `${process.env.ONESIGN_SHOTS}/test-wallet-375.webp`, type: "webp", quality: 80 });
    }
    await phone.context.close();
  });

  await check("no page had something refused by its Content Security Policy", async () => {
    const refused = outgoing.filter(
      (line) =>
        (line.startsWith("console") || line.startsWith("pageerror")) &&
        /Content Security Policy|Refused to (load|connect|execute|apply|frame|evaluate|create)/i.test(line),
    );
    expect(refused.length === 0, `${refused.length} line(s), the first: ${refused[0]?.slice(0, 300)}`);
    if (process.env.ONESIGN_URL) {
      // The published page brings its policy as a header (dist/_headers).
      const response = await fetch(`${base}/`);
      expect((response.headers.get("content-security-policy") ?? "").length > 0, "the published page has no Content-Security-Policy header");
    }
  });
} finally {
  await browser.close();
  await server?.close();
}

const failed = results.filter((each) => !each.ok);
console.log(`${results.length - failed.length} of ${results.length} test-wallet checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
