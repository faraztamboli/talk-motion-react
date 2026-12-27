/* eslint-env node */
// Journey E: a sign that was not recognised (Deaf-first WP16, flag `sign_screen` on).
//   again    in a conversation: three signs, the middle one not recognised. It keeps its place, the
//            page says so in words and offers guesses; lowering the hands sends nothing while it is
//            missing; signed again it goes into the same place; then the sentence is a draft, and it
//            is spoken only after a tap;
//   guess    a guess is put in only when it is chosen, also with the keyboard;
//   without  for a person who has turned automatic speech on: sent without the sign, with the sign
//            taken out, or with it signed again, the sentence is never spoken by itself; the draft
//            says that a sign is left out, and no English is written over the gap;
//   failed   an answer that never came keeps its place too;
//   page     the same on the Translate page, with no percentages and no hand points unless asked for;
//   off      without the flag: the page as it was before.
// The camera is the browser's own test picture; the hand tracker and the model are stand-ins
// (signs.vite.config.mjs). This holds what the page does with an answer, and says nothing about how
// often the answers are right. Not covered: a real camera and real signing, a real phone, a screen
// reader, and whether the words and the three ways on are the ones signers want.
// Usage: node journey-e.mjs <webUrl of the build with stand-ins> <outDir>
import path from "node:path";
import { FLAGS, axe, axeText, goto, launch, makeRecorder, makeServer, openPerson, recordText, returningPerson, sideways, tabTo } from "./lib.mjs";

const [WEB, OUT] = process.argv.slice(2);
const recorder = makeRecorder("E", OUT);
const { record, note, finish } = recorder;

const OFF = { ...FLAGS, workspace: true, sign_input: true };
const ON = { ...OFF, sign_screen: true };
const LABELS = ["hello", "no", "food", "water", "drink", "please", "yes", "milk", "sleep", "home", "dad", "mom", "go", "wait"];
const MODEL = {
  kind: "signs", version: "stand-in", format: "onnx", url: "/none.onnx", sha256: "none", labels: LABELS,
  input: { name: "features", feature_spec: "is1", features: 145, max_frames: 128 },
  output: { name: "probs", decoder: "softmax" },
  thresholds: { firm: 0.65, tentative: 0.35 },
};
const THEME_PREFS = { light: {}, dark: { theme: "dark" }, "high-contrast": { contrast: "high" } };
const LIMITS = "It recognises some single signs, not whole sentences, and it is often wrong. Check each word before you use it.";
const HELLO = [["hello", 0.93]];
const FOOD = [["food", 0.88]];
const MISSED = [["no", 0.21], ["go", 0.14], ["dad", 0.09]];

const scan = async (page, where, what, within) => {
  // From the top: a control half under the sticky bar at some scroll position is not a small target.
  const at = await page.evaluate(() => { const y = scrollY; scrollTo({ top: 0, behavior: "instant" }); return y; });
  const found = await axe(page, { exclude: within || [] });
  record(where, `${what}: no axe-core WCAG A/AA violation`, found.length === 0, axeText(found));
  await page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), at);
};
const chips = async (area) => (await area.locator(".tm-tr-sentence .tm-tr-chip").allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim()).join(" | ");
const signs = (page, list, how = {}) => page.evaluate(([all, h]) => all.forEach((a) => window.__tmSign.sign(a, h)), [list, how]);
const lower = (page) => page.evaluate(() => window.__tmSign.lower());
/** Waits until the sentence reads like this; false when it does not come to that. */
const reads = async (area, words, timeout = 15000) => {
  const end = Date.now() + timeout;
  let now = "";
  while (Date.now() < end) {
    now = await chips(area);
    if (now === words) return true;
    await new Promise((r) => { setTimeout(r, 150); });
  }
  return now;
};
const expectWords = async (where, what, area, words) => {
  const got = await reads(area, words);
  return record(where, what, got === true, `reads: ${got}`);
};
const spoken = (server) => server.sent.filter((m) => m.type === "speak.confirm").map((m) => m.payload.text);
const englishAsked = (server) => server.sent.filter((m) => m.type === "draft.request" && m.payload.kind === "gloss_to_english").length;
const sizes = (locator) => locator.evaluateAll((els) => els.map((el) => {
  const r = el.getBoundingClientRect();
  return { name: el.innerText.trim(), w: Math.round(r.width), h: Math.round(r.height), on: r.left >= 0 && r.right <= innerWidth + 1 };
}));

async function open(browser, { width, height, theme = "light", flags = ON, address, prefs = {}, storage = {}, waitFor }) {
  const server = makeServer({ flags, preferences: { ...returningPerson(THEME_PREFS[theme]), ...prefs }, signModels: [MODEL] });
  server.suggest = (asked) => (asked.kind === "gloss_to_english" ? { items: [], notices: [] } : null);
  const { context, page } = await openPerson(browser, { width, height, theme, server, storage });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await goto(page, WEB, address, waitFor);
  return { server, context, page, errors };
}
async function openTray(browser, options) {
  const all = await open(browser, { ...options, address: "/conversation/c1", waitFor: ".conv-captions" });
  await all.page.locator(".conv-modes .ant-radio-button-wrapper").filter({ hasText: "Signs" }).click();
  const tray = all.page.getByRole("region", { name: "Sign to speak" });
  await tray.waitFor({ timeout: 20000 });
  return { ...all, tray };
}
const startCamera = async (page, area) => {
  await area.getByRole("button", { name: "Start camera" }).click();
  await area.getByRole("button", { name: "Stop camera" }).waitFor({ timeout: 20000 });
  await page.waitForFunction(() => Boolean(window.__tmSign), null, { timeout: 20000 });
};
/** The sentence that is ready to be said is on the screen by itself, clear of the bar at the top. */
const draftInView = (page) => page.locator(".tm-si-draft").evaluate((el) => {
  const r = el.getBoundingClientRect();
  const bar = document.querySelector(".tm-topbar")?.getBoundingClientRect().bottom || 0;
  return { ok: r.top >= bar && r.bottom <= innerHeight, top: Math.round(r.top), bottom: Math.round(r.bottom), bar: Math.round(bar), high: innerHeight };
});
const recordInView = async (where, page) => {
  // the page scrolls smoothly: judged where it comes to rest, not on the way
  let at = await draftInView(page);
  for (let i = 0, before = null; i < 20 && before !== at.top; i += 1) {
    before = at.top;
    await page.waitForTimeout(300);
    at = await draftInView(page);
  }
  record(where, "the sentence that is ready is on the screen by itself", at.ok, JSON.stringify(at));
};
const unknownBox = (area) => area.getByRole("region", { name: "A sign that was not recognised" });

/** Three signs, the middle one missed; signed again; spoken after a tap. */
async function again(browser, { width, height, theme }) {
  const where = `again ${width} ${theme}`;
  const { server, context, page, errors, tray } = await openTray(browser, { width, height, theme });
  try {
    record(where, "the tray says what it can and cannot do", (await tray.getByText(LIMITS).count()) === 1);
    await startCamera(page, tray);
    await signs(page, [HELLO, MISSED, FOOD]);
    if (!(await expectWords(where, "the sign that was not recognised keeps its place", tray, "hello | not recognised | food"))) return;
    const box = unknownBox(tray);
    const said = (await box.innerText()).replace(/\s+/g, " ");
    record(where, "it says so in words, where it is, and that the sentence waits", /I didn't recognise that sign\. It comes after “hello”\. The sentence is not sent by itself while a sign is missing\./.test(said), said);
    record(where, "the guesses are offered as guesses", /Was it one of these\? They are guesses\. no go dad/.test(said), said);
    record(where, "no percentages anywhere in the tray", !/\d\s?%/.test(await tray.innerText()));
    const buttons = await sizes(box.getByRole("button"));
    record(where, "every choice is at least 44 px high and wide, inside the screen", buttons.length === 5 && buttons.every((b) => b.h >= 44 && b.w >= 44 && b.on), JSON.stringify(buttons));
    await box.scrollIntoViewIfNeeded();
    await scan(page, where, "a sign missing");
    record(where, "nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `E-missing-${width}-${theme}.png`) });
    const inView = await box.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight;
    });
    note(where, "the whole question fits on the screen at once", String(inView));

    await lower(page);
    await page.waitForTimeout(3500); // the pause that sends is 1.5 s
    record(where, "hands lowered: no draft, nothing spoken", (await tray.locator(".tm-si-draft-text").count()) === 0 && spoken(server).length === 0, spoken(server).join("|"));
    record(where, "hands lowered: the sentence is still there", (await chips(tray)) === "hello | not recognised | food", await chips(tray));

    await box.getByRole("button", { name: "Sign it again" }).click();
    record(where, "asked to sign it again: the page says it goes in the same place", /Sign it now\. It goes in the same place\./.test(await box.innerText()));
    await signs(page, [[["no", 0.9]]], { bent: true }); // at once on coming back into the picture
    await expectWords(where, "signed again it is in the same place", tray, "hello | no | food");
    record(where, "and there is no question left", (await box.count()) === 0);
    await lower(page);
    await tray.locator(".tm-si-draft-text").waitFor({ timeout: 15000 });
    record(where, "hands lowered: the whole sentence is a draft", (await tray.locator(".tm-si-draft-text").innerText()) === "hello no food", await tray.locator(".tm-si-draft-text").innerText());
    await recordInView(where, page);
    record(where, "the draft does not say that something is missing", (await tray.getByText("A sign that was not recognised is left out here").count()) === 0);
    await page.waitForTimeout(4000); // longer than the countdown of automatic speech
    record(where, "it is not spoken by itself", spoken(server).length === 0, spoken(server).join("|"));
    await tray.locator(".tm-si-draft").scrollIntoViewIfNeeded();
    await scan(page, where, "the draft");
    await page.screenshot({ path: path.join(OUT, `E-draft-${width}-${theme}.png`) });
    await tray.getByRole("button", { name: "Speak", exact: true }).click();
    await page.waitForTimeout(500);
    record(where, "spoken once after the tap, whole", spoken(server).join("|") === "hello no food", spoken(server).join("|"));
    record(where, "no script error", errors.length === 0, errors.join(" | "));
  } finally {
    await context.close();
  }
}

/** With the keyboard: a guess is chosen; two missing at once are asked about one by one. */
async function guess(browser) {
  const where = "guess 1280";
  const { context, page, tray } = await openTray(browser, { width: 1280, height: 800 });
  try {
    await startCamera(page, tray);
    await signs(page, [MISSED, FOOD, [["wait", 0.2]]]);
    if (!(await expectWords(where, "two of three were not recognised", tray, "not recognised | food | not recognised"))) return;
    const box = unknownBox(tray);
    const said = (await box.innerText()).replace(/\s+/g, " ");
    record(where, "it says how many, and which one it asks about", /I didn't recognise 2 signs\. This is the first\. It comes before “food”\./.test(said), said);
    const reached = await tabTo(page, "go");
    record(where, "a guess is reached with the Tab key", Boolean(reached), String(reached));
    await page.keyboard.press("Enter");
    await expectWords(where, "the guess that was chosen is put in, and only that one", tray, "go | food | not recognised");
    record(where, "then it asks about the other one", /It comes after “food”\./.test(await box.innerText()), await box.innerText());
    const focus = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName);
    record(where, "after a guess is chosen the keyboard is at the next question", focus === "A sign that was not recognised", String(focus));
    await box.getByRole("button", { name: "Leave it out" }).click();
    await expectWords(where, "left out: the place goes", tray, "go | food");
    record(where, "and there is no question left", (await box.count()) === 0);
  } finally {
    await context.close();
  }
}

/** Sent without the missing sign, by a person who has turned automatic speech on. */
async function without(browser) {
  const where = "without 390";
  const { server, context, page, tray } = await openTray(browser, { width: 390, height: 844, prefs: { communication: { auto_speak_signs: true } } });
  try {
    record(where, "automatic speech is on in this person's settings", (await tray.getByRole("switch").first().getAttribute("aria-checked")) === "true");
    await startCamera(page, tray);
    await signs(page, [HELLO, "fails", FOOD]);
    if (!(await expectWords(where, "a sign whose answer never came keeps its place too", tray, "hello | not recognised | food"))) return;
    record(where, "with no guesses it offers none", !/Was it one of these/.test(await unknownBox(tray).innerText()));
    await tray.getByRole("button", { name: "Done, without what is missing" }).click();
    await tray.locator(".tm-si-draft-text").waitFor({ timeout: 15000 });
    await recordInView(where, page);
    record(where, "the draft says that something is missing", (await tray.getByText("A sign that was not recognised is left out here").count()) === 1);
    await page.waitForTimeout(4500);
    record(where, "and is not spoken by itself", spoken(server).length === 0 && (await tray.locator(".tm-si-countdown").count()) === 0, spoken(server).join("|"));
    await page.screenshot({ path: path.join(OUT, "E-without-390.png") });
    await scan(page, where, "a draft with something missing");
    record(where, "no language service was asked to write a sentence over the gap", englishAsked(server) === 0, String(englishAsked(server)));
    await tray.getByRole("button", { name: "Not this" }).click();

    await signs(page, [HELLO, MISSED, FOOD]);
    await expectWords(where, "the next sentence: one missing again", tray, "hello | not recognised | food");
    await unknownBox(tray).getByRole("button", { name: "Leave it out" }).click();
    await expectWords(where, "the person takes it out", tray, "hello | food");
    await tray.getByRole("button", { name: "Done signing" }).click();
    await tray.locator(".tm-si-draft-text").waitFor({ timeout: 15000 });
    record(where, "taken out: the draft still says that a sign is left out", (await tray.getByText("A sign that was not recognised is left out here").count()) === 1);
    await page.waitForTimeout(4500);
    record(where, "taken out: not spoken by itself, and no English written", spoken(server).length === 0 && englishAsked(server) === 0, spoken(server).join("|"));
    await tray.getByRole("button", { name: "Not this" }).click();

    await signs(page, [HELLO, MISSED]);
    await expectWords(where, "and once more", tray, "hello | not recognised");
    await unknownBox(tray).getByRole("button", { name: "Sign it again" }).click();
    await signs(page, [FOOD]);
    await expectWords(where, "signed again and clear", tray, "hello | food");
    await tray.getByRole("button", { name: "Done signing" }).click();
    await tray.locator(".tm-si-draft-text").waitFor({ timeout: 15000 });
    await page.waitForTimeout(4500);
    record(where, "signed again: still not spoken by itself", spoken(server).length === 0, spoken(server).join("|"));
    await tray.getByRole("button", { name: "Not this" }).click();
    // the same person, every sign clear from the start: this is what automatic speech is for
    await signs(page, [HELLO, FOOD]);
    await expectWords(where, "two clear signs", tray, "hello | food");
    await lower(page);
    await page.waitForFunction(() => document.querySelector(".tm-si-countdown"), null, { timeout: 15000 }).catch(() => {});
    record(where, "a sentence with nothing missing still starts its countdown", (await tray.locator(".tm-si-countdown").count()) === 1);
    await page.waitForTimeout(4500);
    record(where, "and is spoken once", spoken(server).join("|") === "hello food", spoken(server).join("|"));
  } finally {
    await context.close();
  }
}

/** The Translate page. */
async function translate(browser, { width, height, theme }) {
  const where = `page ${width} ${theme}`;
  const { context, page, errors } = await open(browser, { width, height, theme, address: "/converter", waitFor: "#tm-tr-sign-title" });
  const panel = page.locator("section.tm-tr-panel").filter({ has: page.locator("#tm-tr-sign-title") });
  try {
    record(where, "the page says what it can and cannot do", (await panel.getByText(LIMITS).count()) === 1);
    await startCamera(page, panel);
    await signs(page, [HELLO, MISSED, [["food", 0.5]]]);
    if (!(await expectWords(where, "missed: its place is kept; unsure: with a question mark", panel, "hello | not recognised | food ?"))) return;
    const signsPart = (await panel.innerText()).replace(await panel.locator(".tm-tr-voice-wrap").innerText(), ""); // the volume is a percentage
    record(where, "no percentages about the signs", !/\d\s?%/.test(signsPart), signsPart.match(/.*\d\s?%.*/)?.[0]);
    record(where, "the button says what it does", (await panel.getByRole("button", { name: "Send without what is missing" }).count()) === 1);
    await unknownBox(panel).scrollIntoViewIfNeeded();
    await scan(page, where, "a sign missing");
    record(where, "nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `E-page-${width}-${theme}.png`), fullPage: width >= 1024 });
    await panel.getByRole("button", { name: "See all" }).click();
    const listed = page.getByRole("list", { name: "Every sign it knows" });
    await listed.waitFor({ timeout: 10000 });
    record(where, "every sign it knows is in the list", (await listed.getByRole("listitem").count()) === LABELS.length);
    await page.keyboard.press("Escape");
    await panel.getByRole("button", { name: "Sentence settings" }).click();
    const points = page.getByRole("switch", { name: "Show the points it follows on my hands" });
    await points.waitFor({ timeout: 10000 });
    record(where, "the points on the hands are off until they are asked for", (await points.getAttribute("aria-checked")) === "false");
    record(where, "no script error", errors.length === 0, errors.join(" | "));
  } finally {
    await context.close();
  }
}

/** Without the flag: as before WP16. */
async function off(browser) {
  const where = "off 390";
  const { server, context, page, tray } = await openTray(browser, { width: 390, height: 844, flags: OFF });
  try {
    record(where, "the new sentence about limits is not there", (await tray.getByText(LIMITS).count()) === 0);
    await startCamera(page, tray);
    await signs(page, [HELLO, MISSED, FOOD]);
    await expectWords(where, "a missed sign leaves no place, as before", tray, "hello | food");
    record(where, "and there is no question about it", (await unknownBox(tray).count()) === 0);
    await lower(page);
    await tray.locator(".tm-si-draft-text").waitFor({ timeout: 15000 });
    record(where, "the draft waits for a tap, as before", spoken(server).length === 0);
  } finally {
    await context.close();
  }
}

const browser = await launch(["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"]);
const part = async (name, run) => {
  try {
    await run();
  } catch (ex) {
    record(name, "the journey went on to its end", false, ex.message.split("\n")[0]);
  }
};
const parts = [
  () => part("again 390 light", () => again(browser, { width: 390, height: 844, theme: "light" })),
  () => part("again 320 high-contrast", () => again(browser, { width: 320, height: 568, theme: "high-contrast" })),
  () => part("again 1280 dark", () => again(browser, { width: 1280, height: 800, theme: "dark" })),
  () => part("guess 1280", () => guess(browser)),
  () => part("without 390", () => without(browser)),
  () => part("page 390 dark", () => translate(browser, { width: 390, height: 844, theme: "dark" })),
  () => part("page 1440 light", () => translate(browser, { width: 1440, height: 900, theme: "light" })),
  () => part("off 390", () => off(browser)),
];
try {
  // three at a time: most of a part is waiting for a pause to pass
  await Promise.all([0, 1, 2].map(async () => {
    while (parts.length) await parts.shift()();
  }));
} finally {
  await browser.close();
}
process.exit(finish());
