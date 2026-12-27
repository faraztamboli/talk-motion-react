/* eslint-env node */
// Accessibility settings check (Deaf-first WP3), with the preferences flag on, signed in:
//   - the Accessibility button is in the header of Home and every hub, at 1440, 390 and 320 px,
//     and opens /me/accessibility in one press;
//   - the page has no sideways scrolling at those widths and nothing is cut off;
//   - a choice shows at once as a preview (whole page), Discard puts it back, Save keeps it and
//     it is still there after a reload (kept by the fake server);
//   - caption size and text size are separate;
//   - the radio groups work with the keyboard (arrow keys);
//   - a link to #caption-size opens that section;
//   - screenshots of the page in light, dark and high contrast at 390 and 1440.
// Simulated in desktop Chrome (device emulation for the phone), not real phones or screen readers.
// Usage: node accessibility-checks.mjs <webUrl> <outDir>    (or: node run.mjs accessibility)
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

const FLAGS = { conversation_v2: true, theme_choice: true, launcher: true, destinations: true, preferences: true };
const ME = { id: 1, username: "signer", email: "signer@example.test", display_name: "Sam", flags: FLAGS, orgs: [] };
const PAGES = ["/dashboard", "/communicate", "/learning", "/community", "/me"];

// A fake preferences server: one document per test context, newer stamp on each write.
function makeServer() {
  let doc = null;
  let tick = 0;
  const out = () =>
    doc
      ? { preferences: doc, updated_at: new Date(Date.UTC(2026, 11, 16, 12, 0, 0) + ++tick).toISOString(), saved: true }
      : { preferences: {}, updated_at: null, saved: false };
  const setPath = (obj, dotted, value) => {
    const keys = dotted.split(".");
    let o = obj;
    keys.slice(0, -1).forEach((k) => {
      o[k] = o[k] && typeof o[k] === "object" ? o[k] : {};
      o = o[k];
    });
    o[keys.at(-1)] = value;
  };
  return {
    get doc() {
      return doc;
    },
    handle(route) {
      const req = route.request();
      const method = req.method();
      if (method === "PUT") {
        if (req.headers()["if-none-match"] === "*" && doc) return route.fulfill({ status: 412, body: "{}" });
        doc = req.postDataJSON();
      } else if (method === "PATCH") {
        doc = doc || {};
        for (const [p, v] of Object.entries(req.postDataJSON().changes || {})) setPath(doc, p, v);
      } else if (method === "DELETE") {
        doc = null;
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(out()) });
    },
  };
}

function apiStub(server) {
  return (route) => {
    const p = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, "");
    if (p === "/me/preferences") return server.handle(route);
    let body = {};
    if (p === "/me") body = ME;
    else if (p === "/me/flags") body = FLAGS;
    else if (p === "/conversations") body = { items: [], total: 0 };
    else if (p.startsWith("/learn/sets")) body = { sets: [] };
    else if (p.startsWith("/learn/progress")) body = { words: [] };
    else if (p === "/phrases" || p.startsWith("/voices")) body = [];
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  };
}

const results = [];
function record(size, name, ok, detail = "") {
  results.push({ size, name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${String(size).padStart(4)} ${name}${detail ? `  (${detail})` : ""}`);
}

async function openContext(browser, w, h, phone, theme = "light") {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
  await context.addInitScript(
    ([t, flags]) => {
      localStorage.setItem("token", "tok-signer");
      localStorage.setItem("tm_access_token", "api-tok-signer");
      localStorage.setItem("tm_refresh_token", "refresh-tok-signer");
      localStorage.setItem("tm_flags", flags);
      if (!sessionStorage.getItem("tm_e2e_theme_set")) {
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
        sessionStorage.setItem("tm_e2e_theme_set", "1");
      }
    },
    [theme, JSON.stringify(FLAGS)]
  );
  await context.route(/https:\/\/(i\.ytimg\.com|www\.googleapis\.com|www\.youtube\.com|js\.stripe\.com|fonts\.googleapis\.com)\/.*/, (r) => r.fulfill({ status: 204, body: "" }));
  const server = makeServer();
  await context.route(/\/api\/v1\//, apiStub(server));
  return { context, server };
}

async function goto(page, url, selector) {
  await page.goto(WEB + url, { waitUntil: "domcontentloaded", timeout: 240000 });
  await page.waitForSelector(selector, { timeout: 180000 });
}

const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const rootAttr = (page, name) => page.evaluate((n) => document.documentElement.getAttribute(n), name);
const section = (page, name) => page.getByRole("region", { name, exact: true });
const pick = (page, name, option) => section(page, name).getByText(option, { exact: true }).click();

const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
try {
  // ---- the button on every destination, at every width
  for (const [w, h, phone] of [[1440, 900, false], [390, 844, true], [320, 568, true]]) {
    const { context } = await openContext(browser, w, h, phone);
    const page = await context.newPage();
    const label = phone ? "Accessibility settings" : "Accessibility";
    for (const url of PAGES) {
      await goto(page, url, "header, .tm-tabbar, .tm-sidebar-menu");
      const link = page.getByRole("link", { name: label, exact: true });
      const visible = (await link.count()) > 0 && (await link.first().isVisible());
      const box = visible ? await link.first().boundingBox() : null;
      record(w, `${url}: header has the Accessibility button`, visible, box ? `${Math.round(box.width)}x${Math.round(box.height)}` : "");
      if (phone && box) record(w, `${url}: button is at least 44 x 44`, box.width >= 43.5 && box.height >= 43.5);
    }
    await page.getByRole("link", { name: label, exact: true }).first().click();
    await page.waitForSelector("h1.tm-a11y__title");
    record(w, "one press opens /me/accessibility", new URL(page.url()).pathname === "/me/accessibility");
    record(w, "the page has no sideways scrolling", await noSideways(page));
    const cut = await page.locator(".tm-a11y .ant-radio-button-wrapper").evaluateAll((els) =>
      els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)
    );
    record(w, "no choice label is cut off", cut.length === 0, cut.join("|"));
    await page.screenshot({ path: path.join(OUT, `accessibility-page-${w}.png`), fullPage: true });
    await context.close();
  }

  // ---- preview, discard, save, reload, caption size apart, keyboard, deep link (desktop)
  {
    const { context, server } = await openContext(browser, 1440, 900, false);
    const page = await context.newPage();
    await goto(page, "/me/accessibility", "h1.tm-a11y__title");

    await pick(page, "Text size", "Extra large");
    record(1440, "a choice previews across the page at once", (await rootAttr(page, "data-text-scale")) === "xl");
    await page.getByRole("button", { name: "Discard", exact: true }).click();
    record(1440, "Discard puts it back", (await rootAttr(page, "data-text-scale")) === null);

    await pick(page, "Text size", "Small");
    await pick(page, "Caption size", "Extra large");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForTimeout(1500); // the store waits 800 ms before sending
    const saved = server.doc?.accessibility || {};
    record(1440, "Save sends both to the account", saved.text_size === "s" && saved.caption_size === "xl", JSON.stringify({ t: saved.text_size, c: saved.caption_size }));
    // The notice stays readable: a Close button only for important notices; a success closes itself.
    // W-6 changed the words: the notice says where the settings were kept.
    record(1440, "a saved notice is shown", (await page.getByText("Accessibility settings saved to your account.").count()) > 0);

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("h1.tm-a11y__title");
    record(1440, "after a reload text size is still small", (await rootAttr(page, "data-text-scale")) === "s");
    const capChecked = await section(page, "Caption size").locator(".ant-radio-button-wrapper-checked").innerText();
    record(1440, "and caption size is still extra large (apart from text size)", capChecked.trim() === "Extra large", capChecked);

    // Keyboard: focus the selected Line spacing choice, press the right arrow.
    await section(page, "Line spacing").locator("input[type=radio]:checked").focus();
    await page.keyboard.press("ArrowRight");
    record(1440, "arrow keys change a choice (keyboard, no mouse)", (await rootAttr(page, "data-line-spacing")) === "relaxed");
    await page.getByRole("button", { name: "Discard", exact: true }).click();

    // Reset one setting.
    await section(page, "Caption size").getByRole("button", { name: /Reset Caption size/ }).click();
    const capAfter = await section(page, "Caption size").locator(".ant-radio-button-wrapper-checked").innerText();
    record(1440, "Reset sets one setting back to its default", capAfter.trim() === "Each screen's own", capAfter);
    await page.getByRole("button", { name: "Discard", exact: true }).click();

    await goto(page, "/me/accessibility#caption-size", "h1.tm-a11y__title");
    await page.waitForTimeout(500);
    const focused = await page.evaluate(() => document.activeElement?.id);
    record(1440, "a link to #caption-size opens that section", focused === "caption-size", focused);
    await context.close();
  }

  // ---- screenshots in every theme
  for (const [w, h, phone] of [[390, 844, true], [1440, 900, false]]) {
    for (const theme of ["light", "dark", "high-contrast"]) {
      const { context } = await openContext(browser, w, h, phone, theme);
      const page = await context.newPage();
      await goto(page, "/me/accessibility", "h1.tm-a11y__title");
      await page.screenshot({ path: path.join(OUT, `accessibility-${theme}-${w}.png`), fullPage: true });
      record(w, `${theme} screenshot taken`, true);
      await context.close();
    }
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, "results-accessibility.json"), JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} of ${results.length} accessibility checks failed` : `\nall ${results.length} accessibility checks passed`);
process.exit(failed ? 1 : 0);
