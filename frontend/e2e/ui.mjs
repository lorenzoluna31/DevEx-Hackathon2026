// The navigation and the slide to confirm, in a headless Chrome, against the
// Vite development server this script starts on its own. No wallet, no
// network: the sidebar is the same on every page, and the slider is tried on
// the playground (`/playground`), where it confirms against a pretend chain.
//
//   node e2e/ui.mjs
//
// It checks that the splash shows OneSign's mark from the first paint and
// goes once the app has drawn itself, at once for whoever asks for less
// motion; that the sidebar opens with the keyboard's focus and closes with
// Escape, opens for a mouse that rests on it and closes once it leaves; that a
// change of tab moves only the page that comes in, under the navigation, and
// within the screen's width; that a phone has the floating pill, and an
// activity sheet that opens over the whole screen, top bar included; and that
// the slider confirms with Enter, does not confirm when let go early, and
// shows the success screen.

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import puppeteer from "puppeteer-core";
import { createServer } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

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

const server = await createServer({ root: resolve(here, ".."), logLevel: "error", server: { port: 0, strictPort: false } });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/+$/, "");
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });

async function open(path, { width = 1440, height = 900, mobile = false } = {}) {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem("onesign.locale", "es");
    localStorage.setItem("onesign.theme", "dark");
  });
  await page.setViewport({ width, height, isMobile: mobile, hasTouch: mobile });
  await page.goto(`${base}${path}`, { waitUntil: "networkidle2", timeout: 60_000 });
  // The splash of index.html covers the app until it has drawn itself.
  await page.waitForFunction(() => document.getElementById("splash") === null, { timeout: 10_000 });
  return page;
}

/** When the splash left the page, in ms from its start, and how it looked at first. */
async function splashOf({ reduced = false } = {}) {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem("onesign.locale", "es");
    localStorage.setItem("onesign.theme", "dark");
    new MutationObserver((records, observer) => {
      for (const { target } of records) {
        // The moment it starts to leave: how it leaves.
        if (target.id === "splash" && target.classList.contains("splash-out")) {
          window.__splashLeaves = getComputedStyle(target).animationName;
        }
      }
      if (document.body !== null && document.getElementById("splash") === null) {
        window.__splashGone = performance.now();
        observer.disconnect();
      }
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  });
  if (reduced) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const first = await page.evaluate(() => {
    const splash = document.getElementById("splash");
    return splash === null
      ? null
      : { mark: splash.querySelector("svg") !== null, opacity: getComputedStyle(splash).opacity };
  });
  await page.waitForFunction(() => window.__splashGone !== undefined, { timeout: 10_000 });
  const gone = await page.evaluate(() => window.__splashGone);
  const fades = await page.evaluate(() => window.__splashLeaves === "splash-out");
  await page.close();
  return { first, gone, fades };
}

try {
  console.log(`UI checks against ${base}`);

  await check("the splash shows OneSign's mark from the first paint, and goes once the app is drawn", async () => {
    const seen = await splashOf();
    expect(seen.first?.mark === true && seen.first.opacity === "1", `at first: ${JSON.stringify(seen.first)}`);
    expect(seen.fades, "it went without fading");
    // Long enough for its mark to come in, never a flash.
    expect(seen.gone >= 600, `it went after ${Math.round(seen.gone)} ms`);
  });

  await check("whoever asks for less motion gets the app with no fade", async () => {
    const seen = await splashOf({ reduced: true });
    expect(seen.first?.mark === true, "no splash at first");
    expect(!seen.fades, "it faded");
  });
  const desk = await open("/");
  const isOpen = () =>
    desk.evaluate(() => {
      const value = document.querySelector("nav.sb")?.getAttribute("data-open");
      return value === undefined || value === null ? null : value === "true";
    });

  await check("the sidebar starts collapsed", async () => {
    expect((await isOpen()) === false, "it is open, or missing");
  });

  await check("the sidebar opens with the keyboard's focus", async () => {
    // From the top of the page: the skip link, then the sidebar's logo.
    for (let presses = 0; presses < 4; presses++) {
      await desk.keyboard.press("Tab");
      if (await desk.evaluate(() => document.querySelector("nav.sb")?.contains(document.activeElement))) break;
    }
    expect(await desk.evaluate(() => document.querySelector("nav.sb").contains(document.activeElement)), "the focus never reached it");
    await wait(50);
    expect((await isOpen()) === true, "it stayed collapsed");
  });

  await check("the sidebar closes with Escape", async () => {
    await desk.keyboard.press("Escape");
    await wait(50);
    expect((await isOpen()) === false, "it is still open");
  });

  await check("the sidebar opens for a mouse that rests on it, and closes once it leaves", async () => {
    await desk.evaluate(() => document.activeElement?.blur());
    await desk.mouse.move(700, 450);
    await desk.mouse.move(40, 300, { steps: 4 });
    await wait(60);
    expect((await isOpen()) === false, "it opened before the mouse rested");
    await wait(250);
    expect((await isOpen()) === true, "it did not open");
    await desk.mouse.move(700, 450, { steps: 4 });
    await wait(120);
    expect((await isOpen()) === true, "it closed at once");
    await wait(400);
    expect((await isOpen()) === false, "it did not close");
  });

  await check("the current page is marked in the sidebar", async () => {
    const current = await desk.evaluate(() => document.querySelector('nav.sb [aria-current="page"]')?.getAttribute("href"));
    expect(current === "/", `aria-current is on ${current}`);
  });

  // A view transition drew both pages as one picture above the whole screen,
  // the open sidebar included: a change of tab now moves the page itself.
  await check("a change of tab moves only the page that comes in, with no picture over the sidebar", async () => {
    const seen = await desk.evaluate(async () => {
      document.querySelector('nav.sb a[href="/subscriptions"]').click();
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const names = document.getAnimations().map((each) => each.animationName ?? "");
      return {
        way: document.documentElement.dataset.navWay ?? null,
        coming: names.includes("page-in-right"),
        picture: names.some((name) => name.startsWith("-ua-view-transition")),
      };
    });
    expect(seen.way === "forward" && seen.coming && !seen.picture, JSON.stringify(seen));
    await desk.waitForFunction(() => document.documentElement.dataset.navWay === undefined, { timeout: 3_000 });
  });
  await desk.close();

  const phone = await open("/", { width: 375, height: 812, mobile: true });
  await check("a phone has the floating pill instead of the sidebar", async () => {
    const shown = await phone.evaluate(() => ({
      pill: getComputedStyle(document.querySelector("nav.mnav")).display !== "none",
      sidebar: getComputedStyle(document.querySelector("nav.sb")).display !== "none",
      links: document.querySelectorAll("nav.mnav a[aria-label]").length,
    }));
    expect(shown.pill && !shown.sidebar && shown.links === 4, JSON.stringify(shown));
  });

  await check("the activity sheet opens over the whole screen, above the top bar, and Escape closes it", async () => {
    await phone.waitForSelector(".sheet-handle", { timeout: 20_000 });
    await phone.evaluate(() => document.querySelector(".sheet-handle").click());
    await phone.waitForSelector(".sheet[data-expanded]", { timeout: 3_000 });
    await wait(700);
    const covered = await phone.evaluate(() => {
      const head = document.querySelector(".sheet-head").getBoundingClientRect();
      const hit = document.elementFromPoint(head.left + head.width / 2, head.top + head.height / 2);
      return hit?.closest(".sheet") === null ? (hit?.tagName ?? "nothing") : null;
    });
    expect(covered === null, `its head is under ${covered}`);
    await phone.keyboard.press("Escape");
    await phone.waitForFunction(() => document.querySelector(".sheet[data-expanded]") === null, { timeout: 3_000 });
  });

  await check("on a phone the page that comes in stays within the screen's width", async () => {
    const widths = await phone.evaluate(async () => {
      document.querySelector('nav.mnav a[href="/activity"]').click();
      const seen = [];
      for (let frame = 0; frame < 12; frame += 1) {
        await new Promise((done) => requestAnimationFrame(done));
        seen.push(document.documentElement.scrollWidth);
      }
      return seen;
    });
    expect(widths.every((width) => width <= 375), `the page was ${Math.max(...widths)} px wide`);
  });
  await phone.close();

  const play = await open("/playground", { width: 375, height: 812, mobile: true });
  const slider = (index) =>
    play.evaluate((at) => {
      const track = document.querySelectorAll(".slide")[at];
      const knob = track.querySelector('[role="slider"]');
      return { held: track.hasAttribute("data-held"), value: Number(knob.getAttribute("aria-valuenow")) };
    }, index);

  await check("the slider does not confirm when it is let go early", async () => {
    await play.evaluate(() => document.querySelectorAll(".slide")[0].scrollIntoView({ block: "center" }));
    await wait(200);
    const box = await play.evaluate(() => {
      const knob = document.querySelectorAll(".slide-knob")[0].getBoundingClientRect();
      const track = document.querySelectorAll(".slide")[0].getBoundingClientRect();
      return { x: knob.x + knob.width / 2, y: knob.y + knob.height / 2, width: track.width };
    });
    await play.mouse.move(box.x, box.y);
    await play.mouse.down();
    await play.mouse.move(box.x + box.width * 0.4, box.y, { steps: 8 });
    const dragged = await slider(0);
    expect(dragged.value > 20, `the knob did not follow (${dragged.value})`);
    await play.mouse.up();
    await wait(600);
    const after = await slider(0);
    expect(!after.held && after.value === 0, `after letting go: ${JSON.stringify(after)}`);
  });

  await check("the slider confirms with Enter, and the success screen follows", async () => {
    await play.focus(".slide-knob");
    await play.keyboard.press("Enter");
    await wait(50);
    expect((await slider(0)).held, "Enter did not confirm");
    await play.waitForSelector(".success-dialog[open]", { timeout: 5_000 });
    const title = await play.evaluate(() => document.querySelector(".success-title")?.textContent);
    expect(title === "$20,00 enviados", `the screen says "${title}"`);
    await play.keyboard.press("Escape");
    await play.waitForFunction(() => document.querySelector(".success-dialog[open]") === null, { timeout: 3_000 });
  });

  await check('the keyboard reaches a visible "Confirmar" button', async () => {
    await play.focus(".slide-knob");
    await play.keyboard.press("Tab");
    const focused = await play.evaluate(() => {
      const element = document.activeElement;
      const box = element.getBoundingClientRect();
      return { text: element.textContent, width: box.width, height: box.height };
    });
    expect(focused.text === "Confirmar" && focused.width > 40 && focused.height >= 40, JSON.stringify(focused));
  });

  await check("a slider that fails comes back to its start", async () => {
    await play.evaluate(() => document.querySelectorAll(".slide-knob")[1].focus());
    await play.keyboard.press("Enter");
    await wait(50);
    expect((await slider(1)).held, "Enter did not confirm");
    await wait(1_900);
    const after = await slider(1);
    expect(!after.held && after.value === 0, `after the failure: ${JSON.stringify(after)}`);
  });
  await play.close();
} finally {
  await browser.close();
  await server.close();
}

const failed = results.filter((each) => !each.ok);
console.log(`${results.length - failed.length} of ${results.length} UI checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
