/* eslint-env node */
// Journey B: type a message and show it in large text (Deaf-first WP8, TM-COMM-007).
//   page     /show (flag `show_text` on): type, show; the words are as large as fits the screen,
//            upright and on its side; on a phone the buttons for size, colours and direction wait
//            behind Options; Bigger, Smaller, Fit, Swap colours, Turn it round; a long word is
//            made smaller, not broken, down to 24 px; a long text scrolls at the smallest size;
//   alone    after the page is open the connection is cut: everything still works and nothing is
//            asked of the network; nothing is spoken; the words are in no request and in no
//            storage, and are gone after a reload;
//   inside   in a conversation (flag `workspace` on) Show is the last choice in the row: the reply
//            large over the conversation, nothing sent, the reply still there after.
// Usage: node journey-b.mjs <webUrl> <outDir>
import path from "node:path";
import { FLAGS, axe, axeText, goto, launch, makeRecorder, makeServer, openPerson, recordText, returningPerson, sideways } from "./lib.mjs";

const [WEB, OUT] = process.argv.slice(2);
const recorder = makeRecorder("B", OUT);
const { record, note, finish } = recorder;
const WORDS = "Where is platform 4, please?";
const LONG_WORD = "Otorhinolaryngology";
const LONGEST_WORD = "Llanfairpwllgwyngyllgogerychwyrndrobwll";
const LONG_TEXT = Array.from({ length: 40 }, (_, i) => `Line ${i + 1}: please write your answer down for me.`).join(" ");
const DRAFT = "Could you write the name of the medicine down for me?";

/** Counts what the page tries to say out loud. */
const quiet = (context) => context.addInitScript(() => {
  window.__tmSpoken = 0;
  const count = () => { window.__tmSpoken += 1; };
  if (window.speechSynthesis) window.speechSynthesis.speak = count;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function counted(...args) { count(); return play.apply(this, args); };
});

const measure = (page) => page.evaluate(() => {
  const stage = document.querySelector(".tm-show__stage");
  const words = stage.querySelector(".tm-show__words");
  const s = getComputedStyle(stage);
  const room = stage.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom);
  const font = parseFloat(getComputedStyle(words).fontSize);
  // is a word broken in two? (the height without breaking inside words is then smaller)
  words.style.overflowWrap = "normal";
  const whole = words.offsetHeight;
  words.style.overflowWrap = "";
  const broken = words.offsetHeight !== whole;
  // would a larger size still fit? (as the page measures: a long word is not broken)
  const now = words.style.getPropertyValue("--show-size");
  words.style.setProperty("--show-size", `${font + 4}px`);
  words.style.overflowWrap = "normal";
  const largerFits = words.offsetHeight <= room && words.scrollWidth <= words.clientWidth + 1;
  words.style.setProperty("--show-size", now);
  const wide = words.scrollWidth - words.clientWidth;
  words.style.overflowWrap = "";
  return {
    font, room: Math.round(room), high: words.offsetHeight, wide, broken, largerFits, cut: words.scrollWidth - words.clientWidth,
    scroll: stage.scrollHeight - stage.clientHeight, bg: s.backgroundColor, fg: s.color, turned: s.transform !== "none",
    lines: Math.round(words.offsetHeight / (font * 1.15)),
  };
});
const luminance = (rgb) => {
  const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const fits = (m) => m.high <= m.room + 1 && m.wide <= 1 && !m.broken;
const stageWords = (page) => page.getByRole("group", { name: "The words you are showing" });
const button = (page, name) => page.getByRole("dialog", { name: "Show text" }).getByRole("button", { name, exact: true });
/** On a phone the buttons for size, colours and direction are behind Options. Returns whether it had to be opened. */
async function openOptions(page) {
  const options = button(page, "Options");
  if (!(await options.count())) return false;
  if ((await options.getAttribute("aria-expanded")) !== "true") await options.click();
  await page.waitForTimeout(250);
  return true;
}
const barOf = (page) => page.locator(".tm-show__bar").evaluate((el) => ({
  high: Math.round(el.getBoundingClientRect().height),
  names: [...el.querySelectorAll("button")].map((b) => b.innerText.replace(/\s+/g, " ").trim()),
  buttons: [...el.querySelectorAll("button")].map((b) => Math.round(b.getBoundingClientRect().height)),
}));
// One-letter caption words that can be tapped are narrower than 24 px: inside a sentence (WCAG 2.5.8
// inline exception), left out as in journey W, which also writes a note about them.
const withoutCaptionWords = (violations) => violations
  .map((v) => (v.id === "target-size" ? { ...v, nodes: v.nodes.filter((n) => !/\.conv-word/.test(String(n.target))) } : v))
  .filter((v) => v.nodes.length);

async function thePage(browser, [width, height]) {
  const where = `${width}x${height}`;
  const server = makeServer({ flags: { ...FLAGS, show_text: true }, preferences: returningPerson() });
  const { context, page } = await openPerson(browser, { width, height, phone: Math.min(width, height) < 768, server });
  await quiet(context);
  const asked = [];
  // axe-core itself fetches the page's outside stylesheets to read them; that is the test tool
  // asking, not the page, so nothing is written down while a scan runs.
  let scanning = false;
  const scan = async () => {
    scanning = true;
    try {
      return await axe(page);
    } finally {
      await page.waitForTimeout(150);
      scanning = false;
    }
  };
  try {
    await goto(page, WEB, "/show", ".tm-show-page h1");
    await page.waitForTimeout(600);
    const box = page.getByRole("textbox", { name: "What do you want to show?" });
    const show = page.getByRole("button", { name: "Show it large", exact: true });
    record(where, "the page opens with a box, and says in words that nothing is sent, saved or spoken",
      (await box.isVisible()) && (await page.getByText("nothing is sent, saved or spoken", { exact: false }).first().isVisible()) && (await show.isDisabled()));
    const pageAxe = await axe(page);
    record(where, "the page: no axe-core WCAG A/AA violation", pageAxe.length === 0, axeText(pageAxe));
    record(where, "the page: nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "the page: no text is cut off", page);

    // ---- from here the connection is gone, and every request the page tries is written down
    page.on("request", (r) => { if (!scanning) asked.push(r.url()); });
    // a socket is not a request: one opened from here on counts too (R43-W2)
    page.on("websocket", (s) => asked.push(s.url()));
    await context.setOffline(true);
    await box.fill(WORDS);
    await show.click();
    await stageWords(page).waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
    record(where, "with the connection cut, the words are shown", (await stageWords(page).innerText()).trim() === WORDS);
    let m = await measure(page);
    record(where, "the words fit the screen", fits(m), JSON.stringify(m));
    record(where, "at the largest size that fits", !m.largerFits && m.font >= 32, JSON.stringify(m));
    note(where, "size of the words in px", `${m.font} px in ${m.lines} line${m.lines === 1 ? "" : "s"}, ${m.room} px of room`);
    const bar = await barOf(page);
    record(where, "every button is at least 44 px high", bar.buttons.every((h) => h >= 44), JSON.stringify(bar));
    if (height <= 500) record(where, "on its side the buttons take one row", bar.high <= 64 && bar.names.join("|") === "Back|Change the words|Options", JSON.stringify(bar));
    else if (width < 900) record(where, "on a phone the words come first: Back, Change the words and Options in two rows at most", bar.high <= 124 && bar.names.join("|") === "Back|Change the words|Options", JSON.stringify(bar));
    else record(where, "on a large screen every button is in one row, with no Options button", bar.high <= 64 && bar.names.join("|") === "Back|Change the words|Smaller|Bigger|Swap colours|Turn it round", JSON.stringify(bar));
    record(where, "showing: nothing scrolls sideways", (await sideways(page)) <= 1);
    const shownAxe = await scan();
    record(where, "showing: no axe-core WCAG A/AA violation", shownAxe.length === 0, axeText(shownAxe));
    record(where, "the words have at least 7:1 contrast", contrast(m.bg, m.fg) >= 7, `${contrast(m.bg, m.fg).toFixed(1)}:1`);
    await page.screenshot({ path: path.join(OUT, `B-show-${where}.png`) });

    // ---- size by hand (on a phone: behind Options, and the words are fitted again to the room left)
    if (await openOptions(page)) {
      const open = await barOf(page);
      const less = await measure(page);
      record(where, "Options opens the other buttons, each 44 px or more, and says it is open; the words still fit",
        open.names.length === 7 && open.buttons.every((h) => h >= 44) && (await button(page, "Options").getAttribute("aria-expanded")) === "true" && fits(less) && !less.largerFits, JSON.stringify({ open, less }));
      const openAxe = await scan();
      record(where, "Options open: no axe-core WCAG A/AA violation", openAxe.length === 0, axeText(openAxe));
      m = less;
    }
    const fitted = m.font;
    await button(page, "Smaller").click();
    await page.waitForTimeout(250);
    const smaller = await measure(page);
    record(where, "Smaller makes the words smaller, and Fit the screen is offered", smaller.font < fitted && (await button(page, "Fit the screen").isVisible()), `${fitted} -> ${smaller.font}`);
    await button(page, "Bigger").click();
    await button(page, "Bigger").click();
    await page.waitForTimeout(250);
    const bigger = await measure(page);
    record(where, "Bigger makes them larger than fits; the screen then scrolls, not sideways", bigger.font > fitted && (await sideways(page)) <= 1, `${fitted} -> ${bigger.font}, ${bigger.scroll} px to scroll`);
    await button(page, "Fit the screen").click();
    await page.waitForTimeout(250);
    m = await measure(page);
    record(where, "Fit the screen goes back to the size that fits", m.font === fitted && (await button(page, "Fit the screen").count()) === 0, `${m.font}`);

    // ---- colours and direction
    await button(page, "Swap colours").click();
    await page.waitForTimeout(200);
    const swapped = await measure(page);
    record(where, "Swap colours turns the two colours round, with the same contrast, and says it is on",
      swapped.bg === m.fg && swapped.fg === m.bg && (await button(page, "Swap colours").getAttribute("aria-pressed")) === "true", JSON.stringify({ before: [m.bg, m.fg], after: [swapped.bg, swapped.fg] }));
    await button(page, "Turn it round").click();
    await page.waitForTimeout(200);
    const turned = await measure(page);
    record(where, "Turn it round turns the words for the person opposite; they still fit", turned.turned && fits(turned) && (await button(page, "Turn it round").getAttribute("aria-pressed")) === "true", JSON.stringify(turned));
    await page.screenshot({ path: path.join(OUT, `B-turned-${where}.png`) });
    await button(page, "Turn it round").click();

    // ---- the device is turned on its side (or upright again)
    await page.setViewportSize({ width: height, height: width });
    await page.waitForTimeout(500);
    // The words are fitted again after the turn, in steps; under load that takes longer than any
    // fixed wait (R57-T2). Measured when they fit at the largest size, or after five seconds as
    // they are then, so the check below still fails when they never do.
    let rotated = await measure(page);
    for (const until = Date.now() + 5000; !(fits(rotated) && !rotated.largerFits) && Date.now() < until; ) {
      await page.waitForTimeout(100);
      rotated = await measure(page);
    }
    record(where, "turning the device fits the words again", fits(rotated) && !rotated.largerFits, JSON.stringify(rotated));
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);

    // ---- a long word, then a long text
    await button(page, "Change the words").click();
    const inner = page.getByRole("dialog", { name: "Show text" }).getByRole("textbox", { name: "What do you want to show?" });
    record(where, "Change the words: the box has the words in it", (await inner.inputValue()) === WORDS);
    await inner.fill(LONG_WORD);
    await button(page, "Show it large").click();
    await page.waitForTimeout(400);
    const word = await measure(page);
    record(where, "a long word is made smaller, not broken", fits(word) && word.lines === 1 && word.font >= 24, JSON.stringify(word));
    await button(page, "Change the words").click();
    await inner.fill(LONGEST_WORD);
    await button(page, "Show it large").click();
    await page.waitForTimeout(400);
    const longest = await measure(page);
    // 39 letters: in one line where that fits at 24 px or more; otherwise at 24 px, broken, never cut off
    record(where, "a word too long for the screen at 24 px is broken across lines, not cut off and not made smaller than 24 px",
      longest.font >= 24 && longest.cut <= 1 && (await sideways(page)) <= 1 && (longest.lines === 1 || longest.font === 24), JSON.stringify(longest));
    await button(page, "Change the words").click();
    await inner.fill(LONG_TEXT);
    await button(page, "Show it large").click();
    await page.waitForTimeout(400);
    const long = await measure(page);
    const reachable = await stageWords(page).evaluate((el) => el.tabIndex === 0);
    if (long.scroll > 0) {
      record(where, "a text too long for the screen stays at 24 px and scrolls, by keyboard too", long.font === 24 && reachable && (await sideways(page)) <= 1, JSON.stringify(long));
    } else {
      record(where, "a long text fits at 24 px or more", fits(long) && long.font >= 24, JSON.stringify(long));
    }

    // ---- back, with the words kept in the page
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    record(where, "Escape closes it and the words are still in the page's box", (await page.getByRole("dialog", { name: "Show text" }).count()) === 0 && (await box.inputValue()) === LONG_TEXT);

    // ---- alone: nothing asked, said or kept
    const network = asked.filter((u) => !u.startsWith("data:") && !u.startsWith("blob:"));
    record(where, "with the connection cut the page asked the network for nothing", network.length === 0, network.slice(0, 4).join(" | "));
    record(where, "nothing was spoken", (await page.evaluate(() => window.__tmSpoken)) === 0);
    record(where, "nothing went over the conversation socket", server.sent.length === 0, JSON.stringify(server.sent.map((x) => x.type)));
    const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    record(where, "the words are in no storage; only the colour choice is remembered", !/platform|Llanfair|Otorhino|write your answer/i.test(kept) && /"tm_show_text":"\{\\"swapped\\":true\}"/.test(kept), kept.match(/tm_show_text[^,]*/)?.[0] || "no tm_show_text");
    await context.setOffline(false);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".tm-show-page h1", { timeout: 60000 });
    record(where, "after a reload the words are gone", (await page.getByRole("textbox", { name: "What do you want to show?" }).inputValue()) === "");
  } catch (ex) {
    record(where, "the Show text page works to the end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

async function inConversation(browser, [width, height]) {
  const where = `talk ${width}`;
  const server = makeServer({ flags: { ...FLAGS, workspace: true }, preferences: returningPerson() });
  const { context, page } = await openPerson(browser, { width, height, server });
  await quiet(context);
  try {
    await goto(page, WEB, "/conversation/c1", ".conv-captions");
    await page.locator(".conv-modes").waitFor();
    const typing = page.getByRole("textbox", { name: "Type what you want to say" });
    await typing.waitFor();
    const row = await page.locator(".conv-modes__row").evaluate((el) => ({ high: Math.round(el.getBoundingClientRect().height), names: [...el.querySelectorAll("label")].map((l) => l.innerText.replace(/\s+/g, " ").trim()) }));
    record(where, "Show is the last choice in the row, and the row is one line", row.names.join("|") === "Captions|Type|Phrases|Show my words large" && row.high <= 50, JSON.stringify(row));
    await typing.fill(DRAFT);
    await page.waitForTimeout(300);
    const sentBefore = server.sent.length;
    await page.locator(".conv-modes .ant-radio-button-wrapper").filter({ hasText: "Show" }).click();
    await stageWords(page).waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
    const m = await measure(page);
    record(where, "Show: the reply is large over the conversation and fits", (await stageWords(page).innerText()).trim() === DRAFT && fits(m) && !m.largerFits, JSON.stringify(m));
    server.say(1, "It is called amoxicillin.");
    const notice = page.getByRole("dialog", { name: "Show text" }).getByRole("status");
    await notice.waitFor({ timeout: 5000 }).catch(() => {});
    record(where, "when the other person speaks meanwhile, it says so in words", (await notice.innerText().catch(() => "")).trim() === "New captions came in (1). Go back to read them.");
    await page.waitForTimeout(300);
    const again = await measure(page);
    record(where, "and the words still fit with that line there", fits(again), JSON.stringify(again));
    const shownAxe = withoutCaptionWords(await axe(page));
    record(where, "Show: no axe-core WCAG A/AA violation", shownAxe.length === 0, axeText(shownAxe));
    const bar = await barOf(page);
    if (width < 900) record(where, "the buttons leave the words the room: two rows at most", bar.high <= 124 && bar.names.join("|") === "Back to the conversation|Change the words|Options", JSON.stringify(bar));
    await page.screenshot({ path: path.join(OUT, `B-talk-${width}.png`) });
    await button(page, "Back to the conversation").click();
    await page.waitForTimeout(300);
    record(where, "Back: the conversation is as it was, with the reply still in the box",
      (await page.getByRole("dialog", { name: "Show text" }).count()) === 0 && (await typing.inputValue()) === DRAFT && (await page.getByText("It is called amoxicillin.").first().isVisible()));
    // What went to the server while the words were shown: asking for reply suggestions when the
    // other person spoke (as always, without the reply in it) is allowed; the reply itself is not.
    const during = server.sent.slice(sentBefore);
    const carries = during.filter((x) => JSON.stringify(x).includes("medicine"));
    const types = [...new Set(during.map((x) => x.type))];
    record(where, "showing sent the reply nowhere and spoke nothing",
      carries.length === 0 && types.every((type) => ["draft.request", "typing.state"].includes(type)) && (await page.evaluate(() => window.__tmSpoken)) === 0, JSON.stringify(types));
  } catch (ex) {
    record(where, "Show works in a conversation to the end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

/** With signing too there are five choices: is the row still one line on a small phone? */
async function fiveChoices(browser, [width, height]) {
  const where = `five ${width}`;
  const server = makeServer({ flags: { ...FLAGS, workspace: true, sign_input: true }, preferences: returningPerson() });
  const { context, page } = await openPerson(browser, { width, height, server });
  try {
    await goto(page, WEB, "/conversation/c1", ".conv-captions");
    await page.locator(".conv-modes").waitFor();
    await page.waitForTimeout(500);
    const row = await page.locator(".conv-modes__row").evaluate((el) => ({
      high: Math.round(el.getBoundingClientRect().height),
      names: [...el.querySelectorAll("label")].map((l) => l.innerText.trim()),
      sizes: [...el.querySelectorAll("label")].map((l) => [Math.round(l.getBoundingClientRect().width), Math.round(l.getBoundingClientRect().height)]),
    }));
    if (row.names.length === 5) {
      record(where, "five choices (signing too): the row is one line, each choice 44 px or more", row.high <= 50 && row.sizes.every(([w, h]) => w >= 44 && h >= 44) && (await sideways(page)) <= 1, JSON.stringify(row));
    } else {
      note(where, "signing was not offered here, so five choices could not be measured", row.names.join("|"));
    }
  } catch (ex) {
    record(where, "the row with five choices can be measured", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

/**
 * Signed out. A visitor has no account, so only the build's own default for the flag applies
 * (VITE_FLAG_SHOW_TEXT). With the default off the page is not offered; with a build that has it
 * on, the page must work with no account and with the connection cut.
 */
async function signedOut(browser) {
  const where = "signed out";
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route(/https:\/\/(js\.stripe\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\/.*/, (r) => r.fulfill({ status: 204, body: "" }));
  await context.route(/\/api\/v1\//, (r) => r.fulfill({ status: 401, contentType: "application/json", body: "{}" }));
  await quiet(context);
  const page = await context.newPage();
  try {
    await page.goto(`${WEB}/show`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(2500);
    const text = await page.locator("body").innerText();
    const box = page.getByRole("textbox", { name: "What do you want to show?" });
    if (!(await box.count())) {
      record(where, "with the flag off (the build default) /show is not offered, and nothing breaks", !/Something went wrong/i.test(text), text.slice(0, 120).replace(/\s+/g, " "));
      note(where, "signed out with the flag on was not run in this build", "it needs a build made with VITE_FLAG_SHOW_TEXT=true");
      return;
    }
    record(where, "with the flag on in the build, /show opens with no account", (await box.isVisible()) && new URL(page.url()).pathname === "/show", page.url());
    const pageAxe = await axe(page);
    record(where, "no axe-core WCAG A/AA violation", pageAxe.length === 0, axeText(pageAxe));
    await page.waitForTimeout(300);
    const asked = [];
    page.on("request", (r) => asked.push(r.url()));
    page.on("websocket", (s) => asked.push(s.url()));
    await context.setOffline(true);
    await box.fill(WORDS);
    await page.getByRole("button", { name: "Show it large", exact: true }).click();
    await stageWords(page).waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
    const m = await measure(page);
    record(where, "with the connection cut the words are shown, as large as fits", (await stageWords(page).innerText()).trim() === WORDS && fits(m) && !m.largerFits, JSON.stringify(m));
    await page.screenshot({ path: path.join(OUT, "B-signed-out.png") });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    const network = asked.filter((u) => !u.startsWith("data:") && !u.startsWith("blob:"));
    const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    record(where, "nothing was asked of the network, nothing spoken, and the words are in no storage",
      network.length === 0 && (await page.evaluate(() => window.__tmSpoken)) === 0 && !/platform/i.test(kept), network.slice(0, 4).join(" | "));
    record(where, "Escape goes back to the page with the words still in the box", (await box.inputValue()) === WORDS);
  } catch (ex) {
    record(where, "/show answers when signed out", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}
const browser = await launch();
try {
  await Promise.all([[320, 568], [390, 844]].map((size) => thePage(browser, size)));
  await Promise.all([[844, 390], [1440, 900]].map((size) => thePage(browser, size)));
  await Promise.all([[320, 568], [390, 844], [1440, 900]].map((size) => inConversation(browser, size)));
  await Promise.all([[320, 568], [360, 740], [390, 844]].map((size) => fiveChoices(browser, size)));
  await signedOut(browser);
} finally {
  await browser.close();
}
process.exit(finish());
