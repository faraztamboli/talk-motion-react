/* eslint-env node */
// Theme check (Deaf-first WP2): opens signed-in pages with the theme_choice flag on, in the light,
// dark and high-contrast themes, at 320-1440 px, and for each one:
//   - takes a screenshot (theme-<theme>-<page>-<width>.png);
//   - counts visible text whose colour against the background behind it is under 4.5:1 (3:1 for
//     large text), walking up to the first element with an opaque background and blending any
//     semi-transparent backgrounds on the way (a dark badge over a thumbnail) and semi-transparent
//     text over the result; disabled controls and text clipped out of view are skipped. This is an
//     approximation: it ignores images and gradients behind text, so read the screenshots too.
// Simulated in desktop Chrome (device emulation for the phone widths), not real phones.
// Usage: node theme-checks.mjs <webUrl> <outDir>    (or: node run.mjs themes)
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const [WEB, OUT] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error("Google Chrome not found. Install it or set CHROME_PATH.");
  return found;
}

const PAGES = process.env.THEME_PAGES ? JSON.parse(process.env.THEME_PAGES) : [
  ["home", "/"],
  ["talk", "/conversation"],
  ["translate", "/converter"],
  ["explain", "/explain"],
  ["account", "/profile"],
];
const WIDTHS = process.env.THEME_WIDTHS ? JSON.parse(process.env.THEME_WIDTHS) : [
  [320, 568], [375, 667], [390, 844], [430, 932], [768, 1024], [1024, 768], [1440, 900],
];
const THEMES = process.env.THEME_THEMES ? JSON.parse(process.env.THEME_THEMES) : ["light", "dark", "high-contrast"];
// legacy_models_visible: the store and My sign models are checked too (WP2 part 2).
// THEME_FLAGS adds flags, e.g. '{"preferences":true}' to sweep /me/accessibility (WP3).
const FLAGS = {
  conversation_v2: true,
  theme_choice: true,
  legacy_models_visible: true,
  ...(process.env.THEME_FLAGS ? JSON.parse(process.env.THEME_FLAGS) : {}),
};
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

// Runs in the page: low-contrast visible text, measured against the first opaque background.
function measure() {
  const parse = (c) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return { r, g, b, a };
  };
  const lum = ({ r, g, b }) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const over = (top, under) => ({
    r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1,
  });
  const backgroundOf = (el) => {
    const layers = []; // semi-transparent backgrounds between the text and the first opaque one
    let base = null;
    for (let n = el; n && !base; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundImage && s.backgroundImage !== "none") return null; // picture or gradient: skip
      const c = parse(s.backgroundColor);
      if (c && c.a >= 0.95) base = c;
      else if (c && c.a > 0) layers.push(c);
    }
    base = base || parse(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
    return layers.reduceRight((under, top) => over(top, under), base);
  };
  // Text scrolled or slid out of a clipping box (an antd switch keeps its other label there).
  const clipped = (el, r) => {
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (!/hidden|clip/.test(`${s.overflow} ${s.overflowX} ${s.overflowY}`)) continue;
      const p = n.getBoundingClientRect();
      if (r.right <= p.left + 1 || r.left >= p.right - 1 || r.bottom <= p.top + 1 || r.top >= p.bottom - 1) return true;
    }
    return false;
  };
  const seen = new Set();
  const low = [];
  let checked = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement;
    if (!el || seen.has(el) || !walker.currentNode.textContent.trim()) continue;
    seen.add(el);
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0 || s.visibility === "hidden" || s.display === "none" || Number(s.opacity) === 0) continue;
    if (el.closest("video, canvas, .tm-visually-hidden, .sr-only, [aria-hidden=true]")) continue;
    if (clipped(el, r)) continue;
    // Disabled controls are exempt from contrast minimums (WCAG 1.4.3).
    if (el.closest("[disabled], [aria-disabled=true], .ant-btn-disabled, .ant-select-disabled, .ant-input-disabled")) continue;
    const raw = parse(s.color);
    const bg = backgroundOf(el);
    if (!raw || !bg) continue;
    // Semi-transparent text (antd draws secondary text that way): blend it over the background.
    const fg = { r: raw.r * raw.a + bg.r * (1 - raw.a), g: raw.g * raw.a + bg.g * (1 - raw.a), b: raw.b * raw.a + bg.b * (1 - raw.a) };
    checked++;
    const size = parseFloat(s.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
    const need = large ? 3 : 4.5;
    const got = ratio(fg, bg);
    if (got < need) low.push(`${el.textContent.trim().replace(/\s+/g, " ").slice(0, 30)} ${got.toFixed(2)}`);
  }
  return {
    theme: document.documentElement.dataset.theme,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    checked,
    low,
    scrollWidth: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  };
}

const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
const results = [];
try {
  for (const theme of THEMES) {
    for (const [w, h] of WIDTHS) {
      const phone = w < 768;
      const context = await browser.newContext({
        viewport: { width: w, height: h }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone,
      });
      await context.addInitScript(([t, flags]) => {
        localStorage.setItem("token", "tok-signer");
        localStorage.setItem("tm_access_token", "api-tok-signer");
        localStorage.setItem("tm_refresh_token", "refresh-tok-signer");
        localStorage.setItem("tm_flags", flags);
        localStorage.setItem("tm_theme", t);
        // The stub refresh token is not a JWT, so the first-paint record belongs to no account.
        localStorage.setItem("tm_theme_resolved", JSON.stringify({ t, u: null }));
      }, [theme, JSON.stringify(FLAGS)]);
      await context.route(/https:\/\/(i\.ytimg\.com|www\.googleapis\.com|www\.youtube\.com|js\.stripe\.com|fonts\.googleapis\.com)\/.*/, (r) => r.fulfill({ status: 204, body: "" }));
      await context.route(/\/api\/v1\//, apiStub);
      const page = await context.newPage();
      for (const [name, url] of PAGES) {
        await page.goto(WEB + url, { waitUntil: "domcontentloaded", timeout: 240000 });
        await page.waitForSelector("h1, h2, .ant-typography", { timeout: 60000 }).catch(() => {});
        await page.waitForTimeout(1500);
        const m = await page.evaluate(measure);
        const problems = [];
        if (m.theme !== theme) problems.push(`data-theme is ${m.theme}`);
        if (m.scrollWidth > m.viewport + 1) problems.push(`sideways scroll ${m.scrollWidth} > ${m.viewport}`);
        const ok = problems.length === 0;
        results.push({ theme, width: w, name, url, ok, problems, ...m });
        console.log(`${ok ? "PASS" : "FAIL"} ${theme.padEnd(13)} ${String(w).padStart(4)} ${name.padEnd(10)} text=${String(m.checked).padStart(3)} low-contrast=${String(m.low.length).padStart(2)}${m.low.length ? "  " + m.low.slice(0, 3).join(" | ") : ""}${ok ? "" : "  <- " + problems.join(" / ")}`);
        await page.screenshot({ path: path.join(OUT, `theme-${theme}-${name}-${w}.png`), fullPage: true });
      }
      // The phone More sheet, where the Screen colours switch lives.
      if (w === 390) {
        const more = page.locator(".tm-tabbar__tab", { hasText: "More" });
        if (await more.count()) {
          await more.first().click();
          await page.waitForTimeout(800);
          const m = await page.evaluate(measure);
          results.push({ theme, width: w, name: "more-sheet", url: "/ (More)", ok: true, problems: [], ...m });
          console.log(`PASS ${theme.padEnd(13)} ${String(w).padStart(4)} more-sheet text=${String(m.checked).padStart(3)} low-contrast=${String(m.low.length).padStart(2)}${m.low.length ? "  " + m.low.slice(0, 3).join(" | ") : ""}`);
          await page.screenshot({ path: path.join(OUT, `theme-${theme}-more-sheet-${w}.png`) });
        }
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, "results-themes.json"), JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.ok).length;
const low = results.reduce((n, r) => n + r.low.length, 0);
console.log(`\n${results.length} pages: ${failed} failed; ${low} low-contrast text items in total (see results-themes.json)`);
process.exit(failed ? 1 : 0);
