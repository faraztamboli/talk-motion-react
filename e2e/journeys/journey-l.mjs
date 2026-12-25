/* eslint-env node */
// Journey L: the essential path with a keyboard only, with text at 200%, and in high contrast.
//   keys       Home -> Start a conversation -> type -> speak, and search, without a pointer; on
//              Home, a conversation and the settings page every Tab stop is on screen, uncovered
//              and changes its look when it has focus (also in the system's forced colours);
//   zoom       the browser zoomed to 200% in a 1280 px window (640 CSS px wide);
//   large text the browser's own text size doubled (16 -> 32 px), at 1280 and 390;
//   contrast   the high-contrast theme, including axe's 7:1 rule for text.
// No screen reader is involved, and how strongly the focus mark stands out is not measured.
// Usage: node journey-l.mjs <webUrl> <outDir>
import path from "node:path";
import { axe, axeText, goto, launch, makeRecorder, makeServer, openPerson, recordText, returningPerson, sideways, tabTo, walkFocus } from "./lib.mjs";

const [WEB, OUT] = process.argv.slice(2);
const recorder = makeRecorder("L", OUT);
const { record, finish } = recorder;
const SETUP = { role: "primary", mode: "same_device", plainLanguage: false, location: null };
const PAGES = [
  ["Home", "/dashboard", ".tm-first__primary"],
  ["Conversation", "/conversation/c1", ".conv-captions"],
  ["Settings", "/me/accessibility", "h1.tm-a11y__title"],
];

async function person(browser, options) {
  const server = makeServer({ preferences: returningPerson(options.accessibility) });
  return { server, ...(await openPerson(browser, { height: 900, server, lastSetup: SETUP, ...options })) };
}

async function openPage(page, server, [name, url, selector]) {
  await goto(page, WEB, url, selector);
  await page.waitForTimeout(700);
  if (name === "Conversation") {
    server.say(1, "Good morning. Do you have an appointment today, or would you like to make one?");
    await page.locator(".conv-caption .conv-text").first().waitFor();
    await page.waitForTimeout(300);
  }
}

async function keyboardPath(browser) {
  const { server, context, page } = await person(browser, { width: 1280 });
  await goto(page, WEB, "/dashboard", ".tm-first__primary");
  await page.waitForTimeout(700);
  const stops = await tabTo(page, "Start a conversation");
  record("keys", "Tab reaches Start a conversation", stops, "not reached in 80 stops");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".conv-captions");
  await page.waitForTimeout(500);
  const typed = await tabTo(page, "Type what you want to say");
  record("keys", "Tab reaches the typing box", typed, "not reached in 80 stops");
  await page.keyboard.type("Good morning. Yes, at ten.");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  record("keys", "Enter speaks the reply", server.sent.filter((m) => m.type === "speak.confirm").length === 1);
  await page.keyboard.press("Control+K");
  const box = page.getByRole("combobox", { name: "Say what you need, in your own words" });
  await box.waitFor();
  // Focus moves when the dialog has finished opening; how long that takes depends on the machine.
  const focused = await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "combobox", null, { timeout: 5000 }).then(() => true, () => false);
  record("keys", "Ctrl+K opens the search with focus in its box", focused, "focus was not in the box after 5 s");
  await page.keyboard.press("Escape");
  await box.waitFor({ state: "hidden" });
  await page.waitForTimeout(300);
  record("keys", "Esc closes it and focus goes back to the page's control", await page.evaluate(() => document.activeElement !== document.body), "focus is on the page body");
  await context.close();
}

async function focusMarks(browser, forcedColors) {
  const label = forcedColors ? "forced colours" : "focus";
  const { server, context, page } = await person(browser, { width: 1280, ...(forcedColors ? { forcedColors: "active" } : {}) });
  for (const entry of PAGES) {
    await openPage(page, server, entry);
    const stops = await walkFocus(page);
    const list = (pred) => stops.filter(pred).map((s) => s.name).join(" | ");
    record(label, `${entry[0]}: Tab moves through the page`, stops.length >= 5, `${stops.length} stops`);
    record(label, `${entry[0]}: every stop shows that it has focus`, stops.every((s) => s.shows !== false), list((s) => s.shows === false));
    if (!forcedColors) {
      record(label, `${entry[0]}: every stop is on the screen`, stops.every((s) => s.visible), list((s) => !s.visible));
      record(label, `${entry[0]}: no stop is covered by something else`, stops.every((s) => !s.covered), list((s) => s.covered));
    }
  }
  await context.close();
}

async function fits(browser, label, options) {
  const { server, context, page } = await person(browser, options);
  for (const entry of PAGES) {
    await openPage(page, server, entry);
    const over = await sideways(page);
    record(label, `${entry[0]}: nothing scrolls sideways`, over <= 1, `${over} px`);
    await recordText(recorder, label, `${entry[0]}: no text is cut off`, page);
    await page.screenshot({ path: path.join(OUT, `L-${label.replace(/\W+/g, "-")}-${entry[0]}.png`), fullPage: true });
  }
  await context.close();
}

async function highContrast(browser) {
  for (const width of [390, 1280]) {
    const { server, context, page } = await person(browser, { width, theme: "high-contrast", accessibility: { contrast: "high" } });
    for (const entry of PAGES) {
      await openPage(page, server, entry);
      const theme = await page.evaluate(() => document.documentElement.dataset.theme);
      // R48-W3: the scan itself waits until a change of theme has finished (lib.mjs, axe).
      const broken = await axe(page, { rules: { "color-contrast-enhanced": { enabled: true } } });
      record(`contrast ${width}`, `${entry[0]}: high contrast is on, no axe-core violation, text at 7:1`, theme === "high-contrast" && broken.length === 0, `${theme}; ${axeText(broken)}`);
      await page.screenshot({ path: path.join(OUT, `L-contrast-${width}-${entry[0]}.png`), fullPage: true });
    }
    await context.close();
  }
}

const browser = await launch();
const largeText = await launch(["--blink-settings=defaultFontSize=32,defaultFixedFontSize=26"]);
try {
  await Promise.all([
    keyboardPath(browser),
    focusMarks(browser, false),
    focusMarks(browser, true),
    fits(browser, "zoom 200%", { width: 640, height: 450, phone: false, scale: 2 }),
    fits(largeText, "large text 1280", { width: 1280 }),
    fits(largeText, "large text 390", { width: 390, height: 844 }),
    highContrast(browser),
  ]);
} finally {
  await Promise.all([browser.close(), largeText.close()]);
}
process.exit(finish());
