/* eslint-env node */
// Layout check for the signed-in pages. At a laptop size, a wide desktop and an ultrawide window
// (about the 3,800 px window seen in production screenshots on 2026-11-29), every page must:
//   - sit centered in the area right of the sidebar, without sideways overflow;
//   - for Teach and learn pages, be exactly min(max-width, available width) wide, so the title
//     and left edge stay put when moving between pages (before the fix the page shrank to its
//     content: an empty "Classrooms" page was a narrow column).
// Usage: node checks.mjs <webUrl> <outDir>
// E2E_FLAGS='{"conversation_v2":true}' sets developer flag overrides (dev server only).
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
const PAGES = [
  ["home", "/", "tok-signer"],
  ["classrooms", "/classrooms", "tok-signer"],
  ["home-empty", "/", "tok-empty"],
  ["classrooms-empty", "/classrooms", "tok-empty"],
  ["find", "/classrooms/find", "tok-signer"],
  ["courses", "/courses", "tok-signer"],
  ["courses-empty", "/courses", "tok-empty"],
  ["videos", "/video-subtitles/mylibrary", "tok-signer"],
  ["videos-empty", "/video-subtitles/mylibrary", "tok-empty"],
];
const SIZES = [[1440, 900], [2576, 1363], [3800, 1363]];
const CENTER_TOLERANCE = 24; // px between the left and right gaps
const TEACH_MAX = { "tm-teach": 1100, "tm-teach--narrow": 760 };

const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
const results = [];
try {
  for (const [w, h] of SIZES) {
    for (const token of ["tok-signer", "tok-empty"]) {
      const context = await browser.newContext({ viewport: { width: w, height: h } });
      await context.addInitScript(([t, flags]) => {
        localStorage.setItem("token", t);
        if (flags) localStorage.setItem("tm_flags", flags);
      }, [token, process.env.E2E_FLAGS || ""]);
      await context.route(/https:\/\/(i\.ytimg\.com|www\.googleapis\.com|www\.youtube\.com)\/.*/, (r) => r.fulfill({ status: 204, body: "" }));
      const page = await context.newPage();
      for (const [name, url] of PAGES.filter((p) => p[2] === token)) {
        await page.goto(WEB + url, { waitUntil: "domcontentloaded", timeout: 240000 });
        await page.waitForSelector("#main-content h1, #main-content h2, #main-content .ant-typography", { timeout: 60000 });
        await page.waitForTimeout(1500);
        const m = await page.evaluate(() => {
          const r = (el) => (el ? el.getBoundingClientRect() : null);
          const inner = document.querySelector("#main-content .site-layout");
          const pageEl = inner?.firstElementChild;
          const content = r(pageEl);
          return {
            siderRight: Math.round(r(document.querySelector(".side-bar"))?.right ?? 0),
            viewport: document.documentElement.clientWidth,
            scrollWidth: document.documentElement.scrollWidth,
            pageClass: String(pageEl?.className || pageEl?.tagName).trim(),
            content: content && { left: Math.round(content.left), right: Math.round(content.right), width: Math.round(content.width) },
          };
        });
        const problems = [];
        if (!m.content) problems.push("no page element");
        const leftGap = m.content ? m.content.left - m.siderRight : null;
        const rightGap = m.content ? m.viewport - m.content.right : null;
        if (m.content && (leftGap < 0 || Math.abs(leftGap - rightGap) > CENTER_TOLERANCE)) problems.push("not centered");
        if (m.scrollWidth > m.viewport + 1) problems.push("sideways overflow");
        const teachKey = m.pageClass.includes("tm-teach--narrow") ? "tm-teach--narrow" : m.pageClass.includes("tm-teach") ? "tm-teach" : null;
        if (teachKey && m.content) {
          const expected = Math.min(TEACH_MAX[teachKey], m.viewport - m.siderRight);
          if (Math.abs(m.content.width - expected) > 1) problems.push(`width ${m.content.width}, expected ${expected}`);
        }
        const ok = problems.length === 0;
        results.push({ size: `${w}x${h}`, name, ok, problems, leftGap, rightGap, ...m });
        console.log(`${ok ? "PASS" : "FAIL"} ${`${w}x${h}`.padEnd(9)} ${name.padEnd(16)} left=${m.content?.left} width=${m.content?.width} gaps ${leftGap}/${rightGap} (${m.pageClass})${ok ? "" : "  <- " + problems.join(", ")}`);
        await page.screenshot({ path: path.join(OUT, `${name}-${w}.png`) });
      }
      await context.close();
    }
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} of ${results.length} checks failed` : `\nall ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
