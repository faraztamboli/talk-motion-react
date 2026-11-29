/* eslint-env node */
// Sidebar highlight check: click through the app the way people do and read which sidebar item
// is highlighted. A video or course page must keep the item the person came from (before the
// fix every video page highlighted "Find videos"). Usage: node nav-checks.mjs <webUrl> <outDir>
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

const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => localStorage.setItem("token", "tok-signer"));
await context.route(/https:\/\/(i\.ytimg\.com|www\.googleapis\.com|www\.youtube\.com)\/.*/, (r) => r.fulfill({ status: 204, body: "" }));
const page = await context.newPage();

const results = [];
const highlighted = async () => {
  await page.waitForTimeout(800);
  return (await page.locator(".tm-sidebar-menu .ant-menu-item-selected").allInnerTexts()).map((s) => s.trim()).join(" + ") || "(none)";
};
async function expectLit(step, want) {
  const got = await highlighted();
  const where = new URL(page.url()).pathname;
  const ok = got === want;
  results.push({ step, where, want, got, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${step.padEnd(46)} ${where.padEnd(30)} lit: ${got}${ok ? "" : `  (want ${want})`}`);
  if (!ok) await page.screenshot({ path: path.join(OUT, `nav-fail-${results.length}.png`) });
}
const open = async (url) => {
  await page.goto(WEB + url, { waitUntil: "domcontentloaded", timeout: 240000 });
  await page.locator("#main-content h1, #main-content h2").first().waitFor({ timeout: 60000 });
};
const click = async (text) => {
  await page.locator("#main-content a", { hasText: text }).first().click();
  await page.locator("#main-content h1, #main-content h2").first().waitFor({ timeout: 60000 });
};

try {
  // My classrooms → classroom → course → lesson, then reload and Back.
  await open("/classrooms");
  await click("ASL 101: Your First Signs");
  await expectLit("classroom page", "My classrooms");
  await click("ASL Foundations");
  await expectLit("course opened from a classroom", "My classrooms");
  await click("Showcase lesson 1");
  await expectLit("lesson opened from a classroom's course", "My classrooms");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#main-content h1, #main-content h2").first().waitFor({ timeout: 60000 });
  await expectLit("same lesson after a reload", "My classrooms");
  await page.goBack();
  await page.locator("#main-content h1, #main-content h2").first().waitFor({ timeout: 60000 });
  await expectLit("Back to the course", "My classrooms");

  // My courses → course → lesson.
  await open("/courses");
  await click("ASL Foundations");
  await expectLit("course opened from My courses", "My courses");
  await click("Showcase lesson 1");
  await expectLit("lesson opened from My courses", "My courses");

  // My videos → video, Find videos → video.
  await open("/video-subtitles/mylibrary");
  await click("Showcase lesson 2");
  await expectLit("video opened from My videos", "My videos");
  await open("/video-subtitles/library");
  await click("Showcase lesson 3");
  await expectLit("video opened from Find videos", "Find videos");

  // A pasted link has no origin: the URL decides, as before.
  await open("/video-subtitles/library/401");
  await expectLit("video opened from a pasted link", "Find videos");

  // Clicking a sidebar item from a lesson still moves the highlight.
  await page.locator(".tm-sidebar-menu .ant-menu-item", { hasText: "My videos" }).click();
  await page.locator("#main-content h1, #main-content h2").first().waitFor({ timeout: 60000 });
  await expectLit("sidebar click from a video page", "My videos");
} catch (e) {
  console.log("FAILED:", e.message.split("\n")[0], "at", page.url());
  await page.screenshot({ path: path.join(OUT, "nav-error.png") });
  results.push({ ok: false, error: e.message });
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, "nav-results.json"), JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} of ${results.length} navigation checks failed` : `\nall ${results.length} navigation checks passed`);
process.exit(failed ? 1 : 0);
