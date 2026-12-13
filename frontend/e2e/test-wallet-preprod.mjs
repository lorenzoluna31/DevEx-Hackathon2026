// Two people with no wallet extension, each in a private window of a headless
// Chrome with the test wallet of the page, against PREPROD, with real
// transactions:
//
//   the customer makes a test wallet, gets test ADA, creates an account,
//   gets test money and puts it in, and subscribes to a plan that
//   the merchant, a second test wallet in another private window, made in My
//   business; the merchant adds the customer with the link the app gave the
//   customer, and charges; the customer cancels.
//
//   node e2e/test-wallet-preprod.mjs [--headed] [--shots folder]
//   ONESIGN_URL=https://onesign.pages.dev node e2e/test-wallet-preprod.mjs   # the published app
//
// The test ADA is sent by the team wallet of ../off-chain/.env
// (`just -f ../off-chain/Justfile send-ada team <address> <ada>`), as the
// faucet would: this script never reads a mnemonic, and the two test wallets
// are made by the pages themselves. Neither the demo account nor the team's
// wallets are the customer or the merchant. Every signature is the test
// wallet's, given after a "Slide to confirm": the operation's own slider, or
// the test wallet's sheet. About 15 minutes of real time. Not part of `test`.

import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import puppeteer from "puppeteer-core";
import { createServer } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const args = process.argv.slice(2);
const headed = args.includes("--headed");
const shotsAt = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : null;
if (shotsAt !== null) mkdirSync(shotsAt, { recursive: true });

const MINUTE = 60_000;
const CUSTOMER_ADA = "60";
const MERCHANT_ADA = "25";
const PLAN_NAME = `Prueba 6k ${new Date().toISOString().slice(11, 16)}`;
const PLAN_PRICE = "5";
const DEPOSIT = "50";
/** How many times one button may be pressed in a step before the run stops. */
const MAX_TRIES = 2;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const log = (line) => console.log(line);
/** The provider's host carries its key: it is never printed. */
const safe = (text) => String(text).replace(/[a-z0-9-]+\.(?:[a-z0-9-]+\.)*demeter\.run/gi, "<provider>");

// ONESIGN_URL: the published app instead of a development server of its own.
const server = process.env.ONESIGN_URL
  ? null
  : await createServer({ root: resolve(here, ".."), logLevel: "error", server: { port: 0, strictPort: false } });
await server?.listen();
const base = (process.env.ONESIGN_URL ?? server?.resolvedUrls.local[0] ?? "").replace(/\/+$/, "");
const browser = await puppeteer.launch({ executablePath: CHROME, headless: !headed });

/** Every transaction the pages submitted, by who sent it. */
const submitted = [];
const report = [];

/** A private window: a browser context of its own, its own localStorage, its own test wallet. */
async function privateWindow(who) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.evaluateOnNewDocument(() => {
    if (localStorage.getItem("onesign.locale") === null) localStorage.setItem("onesign.locale", "es");
    localStorage.setItem("onesign.theme", "dark");
  });
  const cdp = await page.createCDPSession();
  await cdp.send("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath: resolve(here, ".state"),
    browserContextId: context.id,
  });
  page.on("response", async (response) => {
    const request = response.request();
    if (request.method() !== "POST" || !response.url().endsWith("/tx/submit")) return;
    const body = await response.text().catch(() => "");
    submitted.push({ who, ok: response.ok(), txHash: response.ok() ? body.replace(/"/g, "").trim() : null, body: response.ok() ? "" : body });
  });
  page.on("pageerror", (error) => log(`  [${who} page error] ${safe(error.message)}`));
  return { context, page };
}

const bodyText = (page) => page.evaluate(() => document.body.innerText);
const seeText = (page, words, timeout = 30_000) =>
  page.waitForFunction((needle) => document.body.innerText.includes(needle), { timeout, polling: 500 }, words);
async function splashGone(page) {
  await page.waitForFunction(() => document.getElementById("splash") === null, { timeout: 15_000 });
}
async function goTo(page, path) {
  await page.goto(path.startsWith("http") ? path : `${base}${path}`, { waitUntil: "networkidle2", timeout: 60_000 });
  await splashGone(page);
}
/** A button or link whose text is `label` (or starts with it), enabled and on screen. */
function buttonOn(page, label, { within = "body", starts = false, timeout = 20_000 } = {}) {
  return page
    .waitForFunction(
      (text, scope, prefix) =>
        [...document.querySelectorAll(`${scope} button, ${scope} a`)].find((each) => {
          const own = each.textContent.trim();
          return (prefix ? own.startsWith(text) : own === text) && !each.disabled && each.getClientRects().length > 0;
        }) ?? false,
      { timeout, polling: 500 },
      label,
      within,
      starts,
    )
    .then((handle) => handle.asElement())
    .catch(() => null);
}
async function click(page, label, options) {
  const found = await buttonOn(page, label, options);
  if (found === null) throw new Error(`No button "${label}"`);
  await found.click();
}
async function fill(page, label, value) {
  const input = await page.waitForFunction(
    (name) => {
      const found = [...document.querySelectorAll("label")].find((each) => each.textContent.trim().startsWith(name));
      const id = found?.getAttribute("for");
      return (id ? document.getElementById(id) : found?.querySelector("input")) ?? false;
    },
    { timeout: 10_000 },
    label,
  );
  // The amount field draws its digits over the input, so a triple click does
  // not select them: select the input's own text, then type over it.
  const field = input.asElement();
  await field.focus();
  await field.evaluate((element) => element.select());
  await page.keyboard.press("Backspace");
  await field.type(value);
  const now = await field.evaluate((element) => element.value);
  if (now.replace(/\D/g, "") !== value.replace(/\D/g, "")) throw new Error(`"${label}" holds "${now}", not "${value}"`);
}
/** "Slide to confirm" whose name starts with `action`, confirmed with Enter, as the keyboard does. */
async function slide(page, action, within = "body", timeout = 20_000) {
  const knob = await page.waitForFunction(
    (name, scope) =>
      [...document.querySelectorAll(`${scope} [role="slider"]`)].find(
        (each) => (each.getAttribute("aria-label") ?? "").startsWith(name) && !each.hasAttribute("aria-disabled"),
      ) ?? false,
    { timeout, polling: 300 },
    action,
    within,
  );
  await knob.asElement().focus();
  await page.keyboard.press("Enter");
}
/** The test wallet's sheet, when it is up: "Firmar", slid. */
const sheetUp = (page) =>
  page.evaluate(() => document.querySelector('dialog[open] [role="slider"][aria-label^="Firmar"]') !== null);
async function closeSuccess(page) {
  const shown = await page.$(".success-dialog[open] .success-close");
  if (shown !== null) await shown.click().catch(() => {});
}
async function shot(page, name) {
  if (shotsAt === null) return;
  await page.screenshot({ path: `${shotsAt}/${name}.webp`, type: "webp", quality: 80 }).catch(() => {});
}
const toasts = (page) =>
  page.evaluate(() => [...document.querySelectorAll("[data-kind]")].map((each) => each.innerText.replace(/\s+/g, " ").trim()));

/** `send-ada` from the team wallet to a test wallet of a page, through the off-chain CLI. */
function fund(address, ada) {
  const output = execFileSync("just", ["-f", resolve(here, "../../off-chain/Justfile"), "send-ada", "team", address, ada], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const hash = output.match(/\b[0-9a-f]{64}\b/)?.[0] ?? null;
  return { hash, said: safe(output.trim().split("\n").slice(-3).join(" | ")) };
}

/** A step: its title, what it did, its transactions and how long it took. */
async function step(title, run) {
  const before = submitted.length;
  const started = Date.now();
  log(`\n▶ ${title}`);
  const entry = { title, ok: false, note: "", txs: [] };
  try {
    entry.note = (await run()) ?? "";
    entry.ok = true;
  } catch (error) {
    entry.note = safe(error instanceof Error ? error.message : String(error));
  }
  const sent = submitted.slice(before);
  entry.txs = sent.filter((each) => each.txHash !== null).map((each) => `${each.who}: ${each.txHash}`);
  entry.seconds = Math.round((Date.now() - started) / 1000);
  report.push(entry);
  log(`  ${entry.ok ? "✓" : "✗"} ${entry.note} (${entry.seconds} s)`);
  for (const tx of entry.txs) log(`    tx ${tx}`);
  for (const refused of sent.filter((each) => each.txHash === null)) log(`    refused: ${safe(refused.body).slice(0, 1_200)}`);
  if (!entry.ok) throw new Error(`"${title}" failed: ${entry.note}`);
}

/**
 * Whatever the page asks for next, as a person would, until `done` holds: the
 * test wallet's sheet first, then the buttons of `actions`, in order.
 */
async function follow(page, who, done, actions, { timeout = 15 * MINUTE } = {}) {
  const deadline = Date.now() + timeout;
  const did = [];
  const seen = new Set();
  while (!(await done())) {
    if (Date.now() > deadline) throw new Error(`Not done in time; did ${did.join(", ")}`);
    for (const toast of await toasts(page)) {
      // Without the clock a toast runs while it waits, so each is logged once.
      const said = toast.replace(/\s*\b\d{2}:\d{2}\b\s*/g, " ").trim();
      if (seen.has(said)) continue;
      seen.add(said);
      log(`    ${who} sees: ${safe(said).slice(0, 200)}`);
    }
    // A button pressed again and again means the page keeps failing: stop
    // before it spends more test ADA.
    const again = actions.find((action) => did.filter((name) => name === action.name).length > MAX_TRIES);
    if (again !== undefined) throw new Error(`"${again.name}" did not go through in ${MAX_TRIES} tries; the page said: ${[...seen].join(" / ")}`);
    await closeSuccess(page);
    const shown = await bodyText(page);
    const failed = /No se hizo|no se pudo|falló/i.exec(shown);
    if (failed !== null && (await toasts(page)).some((each) => /No se hizo|no se pudo|falló/i.test(each))) {
      throw new Error(`The page says: ${(await toasts(page)).join(" / ")}`);
    }
    if (await sheetUp(page)) {
      await slide(page, "Firmar", "dialog[open]");
      did.push("sheet");
      log(`    ${who}: slid "Firmar" on the test wallet's sheet`);
      await wait(1_500);
      continue;
    }
    let acted = false;
    for (const action of actions) {
      if (action.slider !== undefined) {
        // The operation's own "Slide to confirm", in the page.
        const ready = await page.evaluate(
          (scope) => document.querySelector(`${scope} [role="slider"]:not([aria-disabled])`) !== null,
          action.slider,
        );
        if (!ready) continue;
        await slide(page, "", action.slider);
        did.push(action.name);
        log(`    ${who}: ${action.name}`);
        acted = true;
        await wait(2_000);
        break;
      }
      const found = await buttonOn(page, action.label, { within: action.within ?? "main", starts: action.starts ?? false, timeout: 300 });
      if (found === null) continue;
      if (action.before !== undefined) await action.before();
      await found.click();
      if (action.slide !== undefined) await slide(page, action.slide, action.slideWithin ?? "body");
      did.push(action.name);
      log(`    ${who}: ${action.name}`);
      acted = true;
      await wait(2_000);
      break;
    }
    if (!acted) await wait(1_500);
  }
  return did;
}

let customer;
let merchant;
let customerAddress = "";
let merchantAddress = "";
let planUrl = "";
let customerLink = "";

try {
  log(`Test wallets on preprod, against ${base}`);
  customer = await privateWindow("customer");
  merchant = await privateWindow("merchant");

  await step("Each private window makes its test wallet", async () => {
    for (const [who, window] of [
      ["customer", customer],
      ["merchant", merchant],
    ]) {
      await goTo(window.page, "/start");
      await click(window.page, "Usar una wallet de prueba en este navegador", { within: "main" });
      await seeText(window.page, "Para empezar necesitás ADA de prueba (es gratis)");
      const address = await window.page.evaluate(() =>
        [...document.querySelectorAll("main p")].map((p) => p.textContent.trim()).find((line) => line.startsWith("addr_test1")),
      );
      if (address === undefined) throw new Error(`No address for the ${who}`);
      if (who === "customer") customerAddress = address;
      else merchantAddress = address;
    }
    await shot(customer.page, "1-test-ada-step");
    return `customer ${customerAddress}, merchant ${merchantAddress}`;
  });

  await step(`The team wallet sends ${CUSTOMER_ADA} and ${MERCHANT_ADA} test ADA, as the faucet would`, async () => {
    const one = fund(customerAddress, CUSTOMER_ADA);
    const two = fund(merchantAddress, MERCHANT_ADA);
    report.push({ title: "funding", ok: true, note: "", txs: [`team→customer: ${one.hash}`, `team→merchant: ${two.hash}`], seconds: 0 });
    log(`    team→customer ${one.hash}\n    team→merchant ${two.hash}`);
    // The step gives way to "Crear tu cuenta" on its own once the ADA is there.
    await seeText(customer.page, "Crear mi cuenta", 5 * MINUTE);
    return "the customer's page moved on by itself to creating the account";
  });

  await step("The customer creates the account, keeps its copy, gets test money and puts it in", async () => {
    const page = customer.page;
    const did = await follow(
      page,
      "customer",
      async () => /Listo: cargaste/.test((await toasts(page)).join(" ")) || !(await bodyText(page)).includes("Paso "),
      [
        { name: "create", label: "Crear mi cuenta" },
        { name: "backup", label: "Guardar copia y seguir" },
        {
          name: "fund",
          label: "Cargar ",
          starts: true,
          before: async () => {
            if ((await bodyText(page)).includes("¿Cuánto querés cargar?")) await fill(page, "¿Cuánto querés cargar?", DEPOSIT);
          },
        },
      ],
    );
    await shot(page, "2-funded");
    return `did ${did.join(", ")}`;
  });

  await step(`The merchant makes a plan in My business: $${PLAN_PRICE} every 5 minutes`, async () => {
    const page = merchant.page;
    await goTo(page, "/business");
    await click(page, "Nuevo plan");
    await fill(page, "Nombre del plan", PLAN_NAME);
    await fill(page, "Precio en dólares", PLAN_PRICE);
    await click(page, "Cada 5 minutos (demo)", { within: "dialog[open]" });
    await click(page, "TEST de prueba", { within: "dialog[open]" });
    await click(page, "Crear plan", { within: "dialog[open]" });
    await seeText(page, "Link para compartir");
    planUrl = await page.evaluate(() => document.querySelector("dialog[open] p.font-mono")?.textContent.trim() ?? "");
    if (!planUrl.includes("/subscribe?plan=")) throw new Error(`The link shown is "${planUrl}"`);
    await page.keyboard.press("Escape");
    return planUrl.slice(0, 80) + "…";
  });

  await step("The customer opens the plan's link and subscribes, with Slide to confirm", async () => {
    const page = customer.page;
    await goTo(page, planUrl);
    await seeText(page, PLAN_NAME);
    const did = await follow(
      page,
      "customer",
      () => page.evaluate((name) => document.body.innerText.includes(`¡Listo! Te suscribiste a ${name}`), PLAN_NAME),
      [
        { name: "slide to subscribe", slider: "main" },
        { name: "subscribe", label: "Suscribirme" },
      ],
    );
    await closeSuccess(page);
    // The app hands the customer the merchant's link by copying it ("Copiar
    // link"); what it copies is what the customer would paste to the merchant.
    await page.evaluate(() => {
      window.copiedForTheMerchant = null;
      Object.defineProperty(navigator.clipboard, "writeText", {
        configurable: true,
        value: async (text) => {
          window.copiedForTheMerchant = text;
        },
      });
    });
    await click(page, "Copiar link", { within: "main" });
    customerLink =
      (await page
        .waitForFunction(() => window.copiedForTheMerchant, { timeout: 10_000 })
        .then((handle) => handle.jsonValue())
        .catch(() => null)) ?? "";
    if (!customerLink.includes("/business?customer=")) throw new Error(`The app copied "${customerLink.slice(0, 80)}", not a customer's link`);
    await shot(page, "3-subscribed");
    return `did ${did.join(", ")}`;
  });

  await step("The merchant adds the customer from the link and charges, in My business", async () => {
    const page = merchant.page;
    await goTo(page, customerLink);
    await seeText(page, PLAN_NAME);
    const LATE = /venció|Ya no queda tiempo|Ya cobraste esta vez/;
    for (let attempt = 1; attempt <= 4; attempt++) {
      const charge = await buttonOn(page, "Cobrar ahora", { starts: true, timeout: 8 * MINUTE });
      if (charge === null) throw new Error("No 'Cobrar ahora' to press");
      await charge.click();
      const deadline = Date.now() + 6 * MINUTE;
      while (Date.now() < deadline) {
        if (await sheetUp(page)) {
          await slide(page, "Firmar", "dialog[open]");
          log(`    merchant: slid "Firmar" on the test wallet's sheet`);
        }
        const said = (await toasts(page)).join(" / ");
        if (/Cobraste/.test(said)) {
          await shot(page, "4-charged");
          return `charged on attempt ${attempt}: ${said.slice(0, 120)}`;
        }
        if (LATE.test(said)) break;
        if (/No se hizo|no se pudo/i.test(said)) throw new Error(`The page says: ${said}`);
        await wait(1_000);
      }
      log(`    merchant: attempt ${attempt} did not land, trying the next period`);
    }
    throw new Error("No charge landed");
  });

  await step("The customer cancels the subscription, with Slide to confirm", async () => {
    const page = customer.page;
    await goTo(page, "/subscriptions");
    // Every error toast the page shows from here on, counted as it comes.
    await page.evaluate(() => {
      window.errorToasts = 0;
      new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof Element && (node.matches('[data-kind="error"]') || node.querySelector('[data-kind="error"]') !== null)) {
              window.errorToasts += 1;
            }
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    await click(page, "Cancelar suscripción", { timeout: 60_000 });
    await slide(page, "Sí, cancelar", "dialog[open]");
    log("    customer: slid \"Sí, cancelar\"");
    let tries = 1;
    let handled = 0;
    const seen = new Set();
    const deadline = Date.now() + 10 * MINUTE;
    while (Date.now() < deadline) {
      if (await sheetUp(page)) await slide(page, "Firmar", "dialog[open]");
      const shown = await toasts(page);
      for (const toast of shown) {
        const said = toast.replace(/\s*\b\d{2}:\d{2}\b\s*/g, " ").trim();
        if (seen.has(said)) continue;
        seen.add(said);
        log(`    customer sees: ${safe(said).slice(0, 200)}`);
      }
      const said = shown.join(" / ");
      if (/ya no te puede cobrar/.test(said)) {
        await closeSuccess(page);
        await shot(page, "5-cancelled");
        return `on try ${tries}: ${said.slice(0, 120)}`;
      }
      const errors = await page.evaluate(() => window.errorToasts);
      if (errors > handled) {
        handled = errors;
        // The node refused it (another movement got in first: the merchant's
        // charge, read late by the provider). The slider is back at its start
        // and the page says to try again: a person slides once more.
        if (tries >= 3) throw new Error(`The page says: ${said}`);
        tries += 1;
        await wait(5_000);
        await slide(page, "Sí, cancelar", "dialog[open]", 60_000);
        log(`    customer: slid "Sí, cancelar" again (try ${tries})`);
      }
      await wait(1_000);
    }
    throw new Error("The cancellation did not land in time");
  });
} catch (error) {
  log(`\nStopped: ${safe(error.message)}`);
  for (const [who, window] of [
    ["customer", customer],
    ["merchant", merchant],
  ]) {
    if (window === undefined) continue;
    const shown = await bodyText(window.page).catch(() => "");
    log(`  the ${who}'s page said: ${safe(shown.replace(/\s+/g, " ")).slice(0, 600)}`);
    await shot(window.page, `failed-${who}`);
  }
} finally {
  await browser.close();
  await server?.close();
}

log("\nTransactions:");
for (const entry of report) for (const tx of entry.txs) log(`  ${entry.title.slice(0, 50)} · ${tx}`);
const failed = report.filter((entry) => !entry.ok);
log(`${report.length - failed.length} of ${report.length} steps passed`);
process.exit(failed.length === 0 && report.length >= 7 ? 0 : 1);
