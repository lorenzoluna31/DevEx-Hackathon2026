// The screenshots of docs/screenshots, taken from the app as the Vite
// development server serves it, reading preprod. Nothing is signed: the
// wallets this script injects refuse every signature.
//
//   node e2e/screenshots.mjs [--url http://localhost:5173] [--out ../docs/screenshots] [--only name]
//   node e2e/screenshots.mjs --motion [--url …] [--out …]
//
// Each view is taken in the dark and the light theme, at 375 px (a phone) and
// at 1280 px (a desktop), as WebP:
//
//   home         Inicio, with the wallet of the demo account's owner connected
//   subscriptions  Suscripciones, the same
//   subscribe    the page of a plan's link, with no wallet connected
//   business     Mi negocio, with merchant B's wallet connected
//   onboarding   the first step of creating an account, with no wallet connected
//
// and a few states of the home, in both themes:
//
//   sidebar-closed / sidebar-open   the desktop's sidebar, at rest and open
//   send         "Enviar" on a phone: the amount, typed with its keypad, to a
//                made-up address (nothing is sent)
//   activity-sheet  the activity sheet, opened over a phone's screen
//
// With --motion it records instead the motion of the home on a phone, as
// motion-375.gif (12 frames a second, under 2 MB): the activity sheet up and
// down, a card of the wallet flying to its subscription, the pill bringing the
// home back, and "Enviar" with its keypad, ending with the slider let go before
// its end, so that nothing is sent. Chrome records it and ffmpeg, which has to
// be installed, makes the GIF.
//
// What stands in for a wallet is the CIP-30 provider of e2e/preprod.mjs, cut
// down to reading: addresses, balance and UTxOs, answered in Node by a
// MeshWallet made from a mnemonic of ../off-chain/.env (MNEMONIC_USER and
// MNEMONIC_MERCHANT_B). The mnemonics never leave this process.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";

import { BlockfrostProvider, core, MeshWallet } from "@meshsdk/core";
import puppeteer from "puppeteer-core";

const here = dirname(fileURLToPath(import.meta.url));
const frontend = resolve(here, "..");

const { values: flags } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:5173" },
    out: { type: "string", default: resolve(frontend, "..", "docs", "screenshots") },
    // Only the screenshots whose name starts so: "activity-sheet", "home".
    only: { type: "string", default: "" },
    motion: { type: "boolean", default: false },
  },
});
const base = flags.url.replace(/\/+$/, "");
const out = resolve(process.cwd(), flags.out);
mkdirSync(out, { recursive: true });

const readEnv = (path) => (existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {});
const appEnv = { ...readEnv(resolve(frontend, ".env")), ...readEnv(resolve(frontend, ".env.local")) };
const secrets = readEnv(process.env.ONESIGN_E2E_SECRETS ?? resolve(frontend, "..", "off-chain", ".env"));

const apiKey = (appEnv.VITE_PROVIDER_API_KEY ?? "").trim();
if (apiKey === "") {
  console.error("VITE_PROVIDER_API_KEY is empty in frontend/.env and frontend/.env.local");
  process.exit(1);
}
const providerKind = (appEnv.VITE_PROVIDER ?? "demeter").trim().toLowerCase() || "demeter";
const provider = new BlockfrostProvider(
  providerKind === "blockfrost"
    ? apiKey
    : `https://${apiKey}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`,
);

/** A wallet that answers the reading calls of CIP-30, and refuses to sign. */
async function readingWallet(variable) {
  const words = (secrets[variable] ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length < 12) throw new Error(`${variable} is not set in off-chain/.env`);
  const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
  await wallet.init();
  return async (method) => {
    switch (method) {
      case "getNetworkId":
        return 0;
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
      default:
        throw { code: 2, info: "The screenshot wallet signs nothing." };
    }
  };
}

/** Runs in the page before its scripts: one wallet under `window.cardano.test`. */
function inject() {
  const methods = ["getNetworkId", "getChangeAddress", "getUsedAddresses", "getUnusedAddresses",
    "getRewardAddresses", "getBalance", "getUtxos", "getCollateral", "getExtensions", "signTx", "signData", "submitTx"];
  const call = async (method, ...args) => {
    const answer = await window.__onesignShotWallet(method, args);
    if (answer.ok) return answer.value;
    throw answer.error;
  };
  window.cardano = window.cardano ?? {};
  window.cardano.test = {
    name: "Test wallet",
    icon: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="4" fill="#EC4899"/></svg>'),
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

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const wallets = {
  owner: await readingWallet("MNEMONIC_USER"),
  merchant: await readingWallet("MNEMONIC_MERCHANT_B"),
};

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
// A made-up wallet address of the test network, nobody's: the recipient of
// "Enviar" in the screenshot and the GIF, which send nothing.
const NOBODY = "addr_test1vq9nq4t6nlzwjr3ntp7693lvzym9hq99eth3gw27sw5vmusd7f3r7";

/** --motion: the GIF of the home's motion on a phone. */
async function recordMotion(file) {
  const page = await browser.newPage();
  await page.exposeFunction("__onesignShotWallet", async (method, args) => {
    try {
      return { ok: true, value: await wallets.owner(method, args) };
    } catch (error) {
      return { ok: false, error: error?.code !== undefined ? error : { code: -1, info: String(error) } };
    }
  });
  await page.evaluateOnNewDocument(inject);
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem("onesign.theme", "dark");
    localStorage.setItem("onesign.locale", "es");
    localStorage.setItem("onesign.wallet", "test");
  });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
  await page.setViewport({ width: 375, height: 812, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(`${base}/`, { waitUntil: "networkidle2", timeout: 60_000 });
  await page.waitForFunction(
    () => document.body.innerText.includes("Saldo disponible") && document.querySelector(".sheet-handle") !== null,
    { timeout: 45_000 },
  );
  // Let the balances and the history of the chain land.
  await wait(4_000);
  const click = (selector) => page.evaluate((wanted) => document.querySelector(wanted).click(), selector);
  const video = resolve(tmpdir(), `onesign-motion-${process.pid}.webm`);
  const recorder = await page.screencast({ path: video, fps: 30, quality: 20 });
  await wait(1_100);
  // The activity sheet, up over the screen and down.
  await click(".sheet-handle");
  await wait(1_500);
  await page.keyboard.press("Escape");
  await wait(1_100);
  // A card of the wallet flies to its subscription; the pill brings the home back.
  await click(".lw-card");
  await wait(1_700);
  await click('nav.mnav a[href="/"]');
  await wait(1_400);
  // "Enviar": whom, then how much, with the keypad.
  await click(".lw-pill--dark");
  await wait(900);
  await page.focus("dialog[open] input");
  await page.keyboard.type(NOBODY);
  await wait(500);
  await page.evaluate(() =>
    [...document.querySelectorAll("dialog[open] button")].find((each) => each.textContent === "Continuar").click(),
  );
  await wait(1_000);
  for (const key of ["2", "0", ",", "5"]) {
    await page.evaluate((wanted) => [...document.querySelectorAll(".keypad-key")].find((each) => each.textContent === wanted).click(), key);
    await wait(330);
  }
  await wait(700);
  // The slider, let go before its end: it springs back, and nothing is sent.
  const knob = await page.evaluate(() => {
    const box = document.querySelector("dialog[open] .slide-knob").getBoundingClientRect();
    const track = document.querySelector("dialog[open] .slide").getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: track.width };
  });
  await page.mouse.move(knob.x, knob.y);
  await page.mouse.down();
  await page.mouse.move(knob.x + knob.width * 0.55, knob.y, { steps: 18 });
  await wait(250);
  await page.mouse.up();
  await wait(1_300);
  await page.keyboard.press("Escape");
  await wait(1_000);
  await recorder.stop();
  const frames = "fps=12,scale=330:-1:flags=lanczos";
  const made = spawnSync(
    "ffmpeg",
    ["-v", "error", "-y", "-i", video, "-lavfi",
      `${frames},split[a][b];[a]palettegen=max_colors=112:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
      "-loop", "0", file],
    { stdio: "inherit" },
  );
  rmSync(video, { force: true });
  if (made.status !== 0) throw new Error("ffmpeg could not make the GIF");
  console.log(`${file}: ${Math.round(statSync(file).size / 1024)} KB`);
}

if (flags.motion) {
  try {
    await recordMotion(resolve(out, "motion-375.gif"));
  } finally {
    await browser.close();
  }
  process.exit(0);
}

const taken = [];
try {
  // The link of a plan that is not the visitor's: merchant C's demo plan.
  const probe = await browser.newPage();
  await probe.goto(`${base}/`, { waitUntil: "networkidle2" });
  const planCode = await probe.evaluate(async () => {
    const { PLANS } = await import("/src/config/plans.ts");
    const { TUSDM } = await import("/src/config/network.ts");
    const { encodePlan } = await import("/src/lib/planLink.ts");
    const plan = PLANS.find((each) => each.id === "demo-analytics") ?? PLANS[PLANS.length - 1];
    return encodePlan({ name: plan.name, amount: plan.amount, unit: TUSDM.unit, periodMs: plan.periodMs, merchantKeyHash: plan.merchantKeyHash, payee: plan.payee });
  });
  await probe.close();

  const views = [
    { name: "home", path: "/", wallet: "owner", ready: "Saldo disponible" },
    { name: "subscriptions", path: "/subscriptions", wallet: "owner", ready: "Cancelar suscripción" },
    { name: "subscribe", path: `/subscribe?plan=${planCode}`, wallet: null, ready: "Suscribirme" },
    { name: "business", path: "/business", wallet: "merchant", ready: "Mis clientes" },
    { name: "onboarding", path: "/start", wallet: null, ready: "Conectá tu wallet" },
  ];
  const sizes = [
    { tag: "375", width: 375, height: 812, mobile: true },
    { tag: "desktop", width: 1280, height: 860, mobile: false },
  ];
  const home = { path: "/", wallet: "owner", ready: "Saldo disponible" };
  const states = [
    { ...home, name: "sidebar-closed", size: "desktop", act: async (page) => page.mouse.move(900, 500) },
    {
      ...home,
      name: "sidebar-open",
      size: "desktop",
      act: async (page) => {
        await page.mouse.move(900, 500);
        await page.mouse.move(40, 320, { steps: 4 });
        await page.waitForSelector('nav.sb[data-open="true"]', { timeout: 5_000 });
      },
    },
    {
      ...home,
      name: "send",
      size: "375",
      act: async (page) => {
        await page.click(".lw-pill--dark");
        await page.waitForSelector("dialog[open] input", { timeout: 5_000 });
        await page.focus("dialog[open] input");
        await page.keyboard.type(NOBODY);
        await page.evaluate(() =>
          [...document.querySelectorAll("dialog[open] button")].find((each) => each.textContent === "Continuar").click(),
        );
        await page.waitForSelector(".keypad", { timeout: 5_000 });
        for (const key of ["2", "0"]) {
          await page.evaluate((wanted) => [...document.querySelectorAll(".keypad-key")].find((each) => each.textContent === wanted).click(), key);
        }
      },
    },
    {
      ...home,
      name: "activity-sheet",
      size: "375",
      act: async (page) => {
        await page.click(".sheet-handle");
        await page.waitForSelector(".sheet[data-expanded]", { timeout: 5_000 });
      },
    },
  ];

  const shots = [
    ...views.flatMap((view) => sizes.map((size) => ({ view, size, file: `${view.name}-THEME-${size.tag}.webp` }))),
    ...states.map((view) => ({
      view,
      size: sizes.find((size) => size.tag === view.size),
      file: view.size === "desktop" ? `${view.name}-THEME.webp` : `${view.name}-THEME-${view.size}.webp`,
    })),
  ];
  for (const theme of ["dark", "light"]) {
    for (const { view, size, file: pattern } of shots.filter((shot) => shot.view.name.startsWith(flags.only))) {
      const page = await browser.newPage();
      await page.exposeFunction("__onesignShotWallet", async (method, args) => {
        try {
          const answer = view.wallet === null ? null : await wallets[view.wallet](method, args);
          if (view.wallet === null) return { ok: false, error: { code: -3, info: "No wallet" } };
          return { ok: true, value: answer };
        } catch (error) {
          return { ok: false, error: error?.code !== undefined ? error : { code: -1, info: String(error) } };
        }
      });
      if (view.wallet !== null) await page.evaluateOnNewDocument(inject);
      await page.evaluateOnNewDocument(
        (theme, connected) => {
          localStorage.setItem("onesign.theme", theme);
          localStorage.setItem("onesign.locale", "es");
          if (connected) localStorage.setItem("onesign.wallet", "test");
          else localStorage.removeItem("onesign.wallet");
        },
        theme,
        view.wallet !== null,
      );
      await page.emulateMediaFeatures([
        { name: "prefers-color-scheme", value: theme },
        { name: "prefers-reduced-motion", value: "reduce" },
      ]);
      await page.setViewport({ width: size.width, height: size.height, deviceScaleFactor: 2, isMobile: size.mobile, hasTouch: size.mobile });
      await page.goto(`${base}${view.path}`, { waitUntil: "networkidle2", timeout: 60_000 });
      await page
        .waitForFunction((text) => document.body.innerText.includes(text), { timeout: 45_000 }, view.ready)
        .catch(() => console.warn(`  ${view.name}: "${view.ready}" did not show; taking it as it is`));
      // Let the balances and the history of the chain land.
      await new Promise((done) => setTimeout(done, 2_500));
      if (view.act !== undefined) {
        await view.act(page);
        await new Promise((done) => setTimeout(done, 600));
      }
      const file = pattern.replace("THEME", theme);
      await page.screenshot({ path: resolve(out, file), type: "webp", quality: 82 });
      taken.push(file);
      console.log(file);
      await page.close();
    }
  }
} finally {
  await browser.close();
}
console.log(`${taken.length} screenshots in ${out}`);
