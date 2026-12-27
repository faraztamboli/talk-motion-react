/* eslint-env node */
// Destinations check (Deaf-first WP4 part 2): with the destinations flag on, signed in:
//   - desktop (1440): the sidebar shows Home and the four sections; the current section is open;
//     "Everything in Learn" opens the Learn hub; pinning "My classrooms" there puts it first on
//     Home, and its link opens the page with the Learn section open and the item lit;
//   - phone (390, 320): the tab bar is Home, Talk, Learn, Videos, Me (no More; the short names of
//     Communicate and Community, D-26), no tab name cut off; each tab
//     opens its hub and is marked as current; no hub scrolls sideways;
//   - screenshots of every hub in light, dark and high contrast at both widths.
// Simulated in desktop Chrome (device emulation for the phone), not real phones.
// Usage: node destinations-checks.mjs <webUrl> <outDir>    (or: node run.mjs destinations)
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

const FLAGS = { conversation_v2: true, theme_choice: true, launcher: true, destinations: true };
const ME = { id: 1, username: "signer", email: "signer@example.test", display_name: "Sam", flags: FLAGS, orgs: [] };
// [hub page, phone tab name, file name]
const HUBS = [
  ["/communicate", "Talk", "communicate"],
  ["/learning", "Learn", "learn"],
  ["/community", "Videos", "community"],
  ["/me", "Me", "me"],
];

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

const results = [];
function record(size, theme, name, ok, detail = "") {
  results.push({ size, theme, name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${String(size).padStart(4)} ${theme.padEnd(13)} ${name}${detail ? `  (${detail})` : ""}`);
}

async function openContext(browser, w, h, phone, theme, pins = null) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  await context.addInitScript(
    ([t, flags, favs]) => {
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
      if (favs !== null && !sessionStorage.getItem("tm_e2e_pins_set")) {
        localStorage.setItem("tm_favourites", favs);
        sessionStorage.setItem("tm_e2e_pins_set", "1");
      }
    },
    [theme, JSON.stringify(FLAGS), pins === null ? null : JSON.stringify(pins)]
  );
  await context.route(/https:\/\/(i\.ytimg\.com|www\.googleapis\.com|www\.youtube\.com|js\.stripe\.com|fonts\.googleapis\.com)\/.*/, (r) => r.fulfill({ status: 204, body: "" }));
  await context.route(/\/api\/v1\//, apiStub);
  return context;
}

async function goto(page, url, selector) {
  await page.goto(WEB + url, { waitUntil: "domcontentloaded", timeout: 240000 });
  await page.waitForSelector(selector, { timeout: 180000 });
}

const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
try {
  // ---- desktop: sidebar, hub, pin, Home
  {
    const context = await openContext(browser, 1440, 900, false, "light", []);
    const page = await context.newPage();
    await goto(page, "/dashboard", ".tm-sidebar-menu");
    const menu = page.locator(".tm-sidebar-menu");
    const titles = await menu.locator(":scope > li").allInnerTexts();
    const top = titles.map((t) => t.split("\n")[0].trim()).filter(Boolean);
    record(1440, "light", "sidebar is Home + four sections", JSON.stringify(top.slice(0, 5)) === JSON.stringify(["Home", "Communicate", "Learn", "Community", "Me"]), top.join(", "));

    await menu.getByText("Learn", { exact: true }).click();
    await menu.getByText("Everything in Learn").click();
    await page.waitForSelector("h1.tm-hub__title");
    record(1440, "light", "Everything in Learn opens /learning", new URL(page.url()).pathname === "/learning");

    await page.getByRole("button", { name: "Pin to Home: My classrooms" }).click();
    record(1440, "light", "pin button turns to Pinned", (await page.getByRole("button", { name: "Pinned: My classrooms" }).getAttribute("aria-pressed")) === "true");

    await menu.getByText("Home", { exact: true }).click();
    await page.waitForSelector(".tm-pinned__link");
    const pinned = await page.locator(".tm-pinned__link").allInnerTexts();
    record(1440, "light", "Home shows the pin first", pinned.map((s) => s.trim()).join("|") === "My classrooms", pinned.join("|"));
    await page.screenshot({ path: path.join(OUT, "destinations-home-pinned-1440.png") });

    await page.locator(".tm-pinned__link").first().click();
    await page.waitForTimeout(800);
    const lit = await menu.locator(".ant-menu-item-selected").allInnerTexts();
    const learnOpen = await menu.locator(".ant-menu-submenu-open").allInnerTexts();
    record(1440, "light", "pin opens /classrooms with My classrooms lit", new URL(page.url()).pathname === "/classrooms" && lit.some((t) => t.includes("My classrooms")), lit.join("|"));
    record(1440, "light", "the Learn section is the open one", learnOpen.length === 1 && learnOpen[0].startsWith("Learn"), learnOpen.map((t) => t.split("\n")[0]).join("|"));
    // Every item name in the open section is shown whole (wrapped if long), not cut off.
    const cut = await menu.locator(".ant-menu-submenu-open .ant-menu-title-content").evaluateAll((els) =>
      els.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent)
    );
    record(1440, "light", "no section item name is cut off", cut.length === 0, cut.join("|"));
    await page.screenshot({ path: path.join(OUT, "destinations-sidebar-learn-1440.png") });
    await context.close();
  }

  // ---- phone: tab bar, tabs open hubs, no sideways scrolling
  for (const w of [390, 320]) {
    const context = await openContext(browser, w, 844, true, "light");
    const page = await context.newPage();
    await goto(page, "/dashboard", ".tm-tabbar");
    const tabs = (await page.locator(".tm-tabbar__label").allInnerTexts()).map((t) => t.trim());
    record(w, "light", "tabs are the five destinations", JSON.stringify(tabs) === JSON.stringify(["Home", "Talk", "Learn", "Videos", "Me"]), tabs.join(", "));
    const cutTabs = await page.locator(".tm-tabbar__label").evaluateAll((els) =>
      els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.textContent} ${e.scrollWidth}>${e.clientWidth}`)
    );
    record(w, "light", "no tab name is cut off", cutTabs.length === 0, cutTabs.join("|"));
    for (const [url, name] of HUBS) {
      await page.locator(".tm-tabbar__tab").filter({ has: page.locator(".tm-tabbar__label", { hasText: new RegExp(`^${name}$`) }) }).click();
      await page.waitForSelector("h1.tm-hub__title");
      const current = await page.locator('.tm-tabbar__tab[aria-current="page"] .tm-tabbar__label').allInnerTexts();
      record(w, "light", `${name} tab opens ${url} and is current`, new URL(page.url()).pathname === url && current.join() === name, current.join());
      record(w, "light", `${url} has no sideways scrolling`, await noSideways(page));
    }
    await context.close();
  }

  // ---- screenshots of every hub in every theme
  for (const [w, h, phone] of [[390, 844, true], [1440, 900, false]]) {
    for (const theme of ["light", "dark", "high-contrast"]) {
      const context = await openContext(browser, w, h, phone, theme, ["translate", "classrooms"]);
      const page = await context.newPage();
      for (const [url, , id] of HUBS) {
        await goto(page, url, "h1.tm-hub__title");
        await page.screenshot({ path: path.join(OUT, `destinations-${id}-${theme}-${w}.png`), fullPage: true });
      }
      record(w, theme, "hub screenshots taken", true);
      await context.close();
    }
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, "results-destinations.json"), JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} of ${results.length} destinations checks failed` : `\nall ${results.length} destinations checks passed`);
process.exit(failed ? 1 : 0);
