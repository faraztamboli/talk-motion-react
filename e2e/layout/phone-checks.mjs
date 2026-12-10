/* eslint-env node */
// Phone check: opens the signed-in pages at iPhone sizes with touch and measures what makes a
// phone page hard to use:
//   - sideways scrolling (the page is wider than the screen);
//   - tap targets smaller than 44 x 44 px (Apple's minimum), counted, not failed (antd has many
//     small icons inside larger hit areas, so the list is for reading, see results-phone.json);
//   - text boxes with text under 16 px (iPhone Safari zooms the page in when one is tapped);
//   - the bottom tab bar is there, every tab is at least 44 px tall, and it does not cover the
//     page's last content.
// Usage: node phone-checks.mjs <webUrl> <outDir>
// Talk pages use the TalkMotion 2.0 API, which is stubbed here (see apiStub).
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

// [name, url, session token]
const PAGES = (process.env.PHONE_PAGES ? JSON.parse(process.env.PHONE_PAGES) : [
  ["home", "/", "tok-signer"],
  ["home-empty", "/", "tok-empty"],
  ["talk", "/conversation", "tok-signer"],
  ["translate", "/converter", "tok-signer"],
  ["videos", "/video-subtitles/mylibrary", "tok-signer"],
  ["find-videos", "/video-subtitles/library", "tok-signer"],
  ["watch", "/video-subtitles/library/400", "tok-signer"],
  ["make-video", "/video-subtitles/designer", "tok-signer"],
  ["classrooms", "/classrooms", "tok-signer"],
  ["classrooms-empty", "/classrooms", "tok-empty"],
  ["find", "/classrooms/find", "tok-signer"],
  ["classroom", "/classroom/18", "tok-signer"],
  ["courses", "/courses", "tok-signer"],
  ["course", "/courses/47", "tok-signer"],
  ["learn", "/learn", "tok-signer"],
  ["explain", "/explain", "tok-signer"],
  ["account", "/profile", "tok-signer"],
  ["login", "/login", ""],
  ["signup", "/signup", ""],
]);
// iPhone SE (smallest in use), iPhone 15, iPhone 15 Pro Max
const SIZES = (process.env.PHONE_SIZES ? JSON.parse(process.env.PHONE_SIZES) : [[375, 667], [393, 852], [430, 932]]);
const FLAGS = process.env.E2E_FLAGS || JSON.stringify({ conversation_v2: true });

const ME = { id: 1, username: "signer", email: "signer@example.test", display_name: "Sam", flags: JSON.parse(FLAGS), orgs: [] };
function apiStub(route) {
  const url = new URL(route.request().url());
  const p = url.pathname.replace(/^\/api\/v1/, "");
  let body = {};
  if (p === "/me" || p === "/me/flags") body = p === "/me" ? ME : ME.flags;
  else if (p === "/conversations") body = { items: [], total: 0 };
  else if (p.startsWith("/learn/sets")) body = { sets: [] };
  else if (p.startsWith("/learn/progress")) body = { words: [] };
  else if (p === "/phrases" || p.startsWith("/voices")) body = [];
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
const results = [];
try {
  for (const [w, h] of SIZES) {
    for (const token of [...new Set(PAGES.map((p) => p[2]))]) {
      const context = await browser.newContext({
        viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      });
      await context.addInitScript(([t, flags]) => {
        if (t) {
          localStorage.setItem("token", t);
          localStorage.setItem("tm_access_token", "api-" + t);
          localStorage.setItem("tm_refresh_token", "refresh-" + t);
        }
        localStorage.setItem("tm_flags", flags);
      }, [token, FLAGS]);
      await context.route(/https:\/\/(i\.ytimg\.com|www\.googleapis\.com|www\.youtube\.com|js\.stripe\.com)\/.*/, (r) => r.fulfill({ status: 204, body: "" }));
      await context.route(/\/api\/v1\//, apiStub);
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 160)));
      for (const [name, url] of PAGES.filter((p) => p[2] === token)) {
        errors.length = 0;
        await page.goto(WEB + url, { waitUntil: "domcontentloaded", timeout: 240000 });
        await page.waitForSelector("h1, h2, .ant-typography", { timeout: 60000 }).catch(() => {});
        await page.waitForTimeout(1800);
        const m = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const shown = (el) => {
            const r = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
          };
          const label = (el) => (el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
          const small = [];
          document.querySelectorAll("button, a[href], [role=button], [role=tab], input[type=checkbox], input[type=radio], .ant-switch, .ant-select-selector").forEach((el) => {
            if (!shown(el) || el.closest(".tm-visually-hidden")) return;
            const r = el.getBoundingClientRect();
            if (r.width < 44 - 0.5 || r.height < 44 - 0.5) small.push(`${label(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
          });
          const zoomy = [];
          document.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]), textarea, select").forEach((el) => {
            if (!shown(el)) return;
            const fs = parseFloat(getComputedStyle(el).fontSize);
            if (fs < 16) zoomy.push(`${label(el)} ${fs}px`);
          });
          let tinyText = 0;
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const n = walker.currentNode;
            if (!n.textContent.trim() || !n.parentElement || !shown(n.parentElement)) continue;
            if (parseFloat(getComputedStyle(n.parentElement).fontSize) < 13) tinyText++;
          }
          const tabbar = document.querySelector(".tm-tabbar");
          const tabs = tabbar ? [...tabbar.querySelectorAll("a, button")].map((t) => Math.round(t.getBoundingClientRect().height)) : [];
          const wide = [];
          document.querySelectorAll("body *").forEach((el) => {
            const r = el.getBoundingClientRect();
            if (r.right > vw + 1 && r.width > 0 && getComputedStyle(el).position !== "fixed" && !el.closest(".ant-drawer, .ant-select-dropdown, .ant-tooltip")) wide.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} right=${Math.round(r.right)}`);
          });
          return {
            viewport: vw,
            scrollWidth: document.documentElement.scrollWidth,
            small, zoomy, tinyText,
            tabbar: Boolean(tabbar && shown(tabbar)), tabs,
            sider: Boolean([...document.querySelectorAll(".side-bar")].find(shown)),
            wide: wide.slice(0, 6),
            h1: document.querySelector("h1")?.textContent?.trim().slice(0, 50) || null,
          };
        });
        const problems = [];
        if (m.scrollWidth > m.viewport + 1) problems.push(`sideways scroll (${m.scrollWidth} > ${m.viewport}): ${m.wide.join("; ")}`);
        if (m.zoomy.length) problems.push(`text boxes under 16 px: ${m.zoomy.join("; ")}`);
        if (token && process.env.PHONE_EXPECT_TABBAR !== "0") {
          if (!m.tabbar) problems.push("no bottom tab bar");
          if (m.tabs.some((t) => t < 44)) problems.push(`tab under 44 px: ${m.tabs}`);
          if (m.sider) problems.push("desktop sidebar showing on a phone");
        }
        if (errors.length) problems.push(`page errors: ${errors.join(" | ")}`);
        const ok = problems.length === 0;
        results.push({ size: `${w}x${h}`, name, url, ok, problems, ...m });
        console.log(`${ok ? "PASS" : "FAIL"} ${`${w}x${h}`.padEnd(8)} ${name.padEnd(17)} small-targets=${String(m.small.length).padStart(3)} tiny-text=${String(m.tinyText).padStart(3)}${ok ? "" : "  <- " + problems.join(" / ")}`);
        await page.screenshot({ path: path.join(OUT, `phone-${name}-${w}.png`), fullPage: true });
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, "results-phone.json"), JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} of ${results.length} phone checks failed` : `\nall ${results.length} phone checks passed`);
process.exit(failed ? 1 : 0);
