/* eslint-env node */
// Launcher check (Deaf-first WP4): with the launcher flag on, signed in, at a phone and a desktop
// width:
//   - Ctrl+K (desktop) or the header Search button (phone) opens "What do you want to do?";
//   - each of the owner's example sentences, typed and confirmed with Enter, lands on the page of
//     the feature it should (the URL after Enter);
//   - screenshots of the open dialog in light, dark and high contrast.
// Simulated in desktop Chrome (device emulation for the phone), not real phones.
// Usage: node launcher-checks.mjs <webUrl> <outDir>    (or: node run.mjs launcher)
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const [WEB, OUT] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const found = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
  ].find((p) => fs.existsSync(p));
  if (!found) throw new Error("Google Chrome not found. Install it or set CHROME_PATH.");
  return found;
}

// [sentence, the path Enter must land on]
const EXAMPLES = [
  ["Someone is talking to me", "/conversation"],
  ["Make captions bigger", "/conversation"],
  ["My phone needs to speak", "/conversation/speaking"],
  ["I need an interpreter", "/conversation"],
  ["Understand this letter", "/explain"],
  ["Learn the sign for coffee", "/learn"],
  ["Find a signed video", "/video-subtitles/library"],
  ["Join a classroom", "/classrooms/find"],
  ["Find my saved phrases", "/conversation/speaking"],
];
const FLAGS = { conversation_v2: true, theme_choice: true, launcher: true };
const ME = { id: 1, username: "signer", email: "signer@example.test", display_name: "Sam", flags: FLAGS, orgs: [] };

function apiStub(route) {
  const p = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, "");
  let body = {};
  if (p === "/me") body = ME;
  else if (p === "/me/flags") body = FLAGS;
  else if (p === "/conversations") body = { items: [], total: 0 };
  else if (p.startsWith("/learn/sets")) body = { sets: [] };
  else if (p.startsWith("/learn/progress")) body = { words: [] };
  else if (p === "/phrases" || p.startsWith("/voices")) body = [];
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

const SIZES = [[390, 844, true], [1440, 900, false]];
const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
const results = [];
try {
  for (const [w, h, phone] of SIZES) {
    for (const theme of ["light", "dark", "high-contrast"]) {
      const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
      await context.addInitScript(([t, flags]) => {
        localStorage.setItem("token", "tok-signer");
        localStorage.setItem("tm_access_token", "api-tok-signer");
        localStorage.setItem("tm_refresh_token", "refresh-tok-signer");
        localStorage.setItem("tm_flags", flags);
        localStorage.setItem("tm_theme", t);
        // As the app writes it (src/theme/startupTheme.js): the theme, and whose it is. In the older form
        // it was not read, and every page of a returning person began light and then changed colour.
        let owner = null;
        try {
          owner = JSON.parse(atob(localStorage.getItem("tm_refresh_token").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub || null;
        } catch {
          // no session, or a token that names nobody
        }
        localStorage.setItem("tm_theme_resolved", JSON.stringify({ t: t, u: owner }));
      }, [theme, JSON.stringify(FLAGS)]);
      await context.route(/https:\/\/(i\.ytimg\.com|www\.googleapis\.com|www\.youtube\.com|js\.stripe\.com|fonts\.googleapis\.com)\/.*/, (r) => r.fulfill({ status: 204, body: "" }));
      await context.route(/\/api\/v1\//, apiStub);
      const page = await context.newPage();
      const examples = theme === "light" ? EXAMPLES : EXAMPLES.slice(0, 1); // all sentences once per size
      for (const [sentence, want] of examples) {
        await page.goto(WEB + "/dashboard", { waitUntil: "domcontentloaded", timeout: 240000 });
        try {
          await page.waitForSelector(".tm-launcher-btn", { timeout: 180000 });
        } catch (ex) {
          await page.screenshot({ path: path.join(OUT, `launcher-missing-${theme}-${w}.png`) });
          throw ex;
        }
        if (phone) await page.click(".tm-launcher-btn");
        else await page.keyboard.press("Control+K");
        const box = page.getByRole("combobox", { name: "Say what you need, in your own words" });
        await box.waitFor({ timeout: 10000 });
        await box.fill(sentence);
        await page.waitForTimeout(200);
        const first = (await page.getByRole("option").first().textContent()) || "";
        if (sentence === EXAMPLES[0][0]) await page.screenshot({ path: path.join(OUT, `launcher-${theme}-${w}.png`) });
        await box.press("Enter");
        await page.waitForTimeout(500);
        const got = new URL(page.url()).pathname;
        const ok = got === want;
        results.push({ size: w, theme, sentence, want, got, first: first.trim().slice(0, 60), ok });
        console.log(`${ok ? "PASS" : "FAIL"} ${String(w).padStart(4)} ${theme.padEnd(13)} "${sentence}" -> ${got}${ok ? "" : ` (wanted ${want})`}  [${first.trim().slice(0, 40)}]`);
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, "results-launcher.json"), JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} of ${results.length} launcher checks failed` : `\nall ${results.length} launcher checks passed`);
process.exit(failed ? 1 : 0);
