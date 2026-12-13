// Draws the app's icons and its social preview from the logo, with the same
// headless Chrome the browser tests use. Run it after changing the logo:
//
//   node scripts/icons.mjs
//
// It writes public/icons/icon-192.png, icon-512.png, icon-maskable-512.png,
// apple-touch-icon.png and public/og-image.png. The font is the app's own.

import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import puppeteer from "puppeteer-core";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pub = join(root, "public");
mkdirSync(join(pub, "icons"), { recursive: true });

const CHROME =
  process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const font = `data:font/woff2;base64,${readFileSync(join(pub, "fonts", "PlusJakartaSans-latin-wght.woff2")).toString("base64")}`;

/** The logo's mark (favicon.svg without its tile), in a 32-unit box. */
const MARK = `
  <circle cx="13.8" cy="16" r="6.4" fill="none" stroke="#fff" stroke-width="3.6"/>
  <path d="M13.8 7.8H26.4L24.5 11.4H13.8z" fill="#fff"/>`;

const GRADIENT = "linear-gradient(135deg, #0033AD 0%, #BE185D 100%)";

/** A square icon: `inset` is the share of the side the mark leaves free around it. */
const icon = (rounded, inset) => `<!doctype html>
<html><head><meta charset="utf-8"></head><body style="margin:0;background:transparent">
<div style="width:100vw;height:100vh;background:${GRADIENT};border-radius:${rounded ? "22%" : "0"};
  display:grid;place-items:center">
  <svg viewBox="0 0 32 32" style="width:${100 - inset * 2}%;height:${100 - inset * 2}%">${MARK}</svg>
</div></body></html>`;

const og = `<!doctype html>
<html><head><meta charset="utf-8"><style>
@font-face { font-family: Jakarta; src: url("${font}") format("woff2"); font-weight: 200 800; }
body { margin: 0; width: 1200px; height: 630px; font-family: Jakarta, system-ui, sans-serif;
  background: #080b14; color: #f4f6fb; overflow: hidden; position: relative; }
.glow { position: absolute; inset: -30% -10% auto auto; width: 900px; height: 900px; border-radius: 50%;
  background: radial-gradient(circle, rgba(190,24,93,.55), rgba(0,51,173,.35) 45%, transparent 70%); filter: blur(10px); }
.wrap { position: relative; padding: 84px 96px; display: flex; flex-direction: column; height: 100%; box-sizing: border-box; }
.brand { display: flex; align-items: center; gap: 22px; font-size: 44px; font-weight: 750; letter-spacing: -.02em; }
.tile { width: 84px; height: 84px; border-radius: 22px; background: ${GRADIENT}; display: grid; place-items: center; }
h1 { font-size: 76px; line-height: 1.04; letter-spacing: -.035em; margin: auto 0 22px; font-weight: 780; max-width: 940px; }
p { font-size: 34px; margin: 0; color: #c3c9da; font-weight: 500; }
</style></head><body>
<div class="glow"></div>
<div class="wrap">
  <div class="brand"><div class="tile"><svg viewBox="0 0 32 32" width="60" height="60">${MARK}</svg></div>OneSign</div>
  <h1>Suscripciones que nunca te cobran de más.</h1>
  <p>Cancelás cuando quieras. · Subscriptions that never overcharge you.</p>
</div></body></html>`;

const shots = [
  { file: "icons/icon-192.png", size: 192, html: icon(false, 14) },
  { file: "icons/icon-512.png", size: 512, html: icon(false, 14) },
  // A maskable icon keeps its mark inside the middle 80%: the launcher crops the rest.
  { file: "icons/icon-maskable-512.png", size: 512, html: icon(false, 24) },
  { file: "icons/apple-touch-icon.png", size: 180, html: icon(false, 16) },
  { file: "og-image.png", width: 1200, height: 630, html: og },
];

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
try {
  const page = await browser.newPage();
  for (const shot of shots) {
    const width = shot.width ?? shot.size;
    const height = shot.height ?? shot.size;
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    await page.goto(`data:text/html;base64,${Buffer.from(shot.html).toString("base64")}`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(pub, shot.file), omitBackground: true, type: "png" });
    console.log(`${shot.file}  ${width}×${height}  ${readFileSync(join(pub, shot.file)).length} bytes`);
  }
} finally {
  await browser.close();
}
