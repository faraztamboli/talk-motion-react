/* eslint-env node */
// Journey W: the conversation workspace (Deaf-first WP7, flag `workspace` on).
//   setup   the start page asks what a person does, not who they are, and opens on the choices
//           from last time on this device;
//   modes   one row moves between captions, typing and phrases, by touch and by arrow keys; the
//           reply being written is there after every change; reading captions gives them the
//           room the typing box had;
//   state   words that are not final say so; scrolled up to read, a button leads back to the
//           newest caption; the connection is on the screen in words;
//   room    on a small phone the newest caption is whole on the screen in every mode.
// A signed-in person's own flag is used. A guest's device following the owner's flag is covered
// by a unit test (workspace.test.jsx), not here.
// Usage: node journey-w.mjs <webUrl> <outDir>
import path from "node:path";
import { FLAGS, axe, axeText, goto, launch, makeRecorder, makeServer, openPerson, recordText, returningPerson, sideways, tabTo } from "./lib.mjs";

const [WEB, OUT] = process.argv.slice(2);
const recorder = makeRecorder("W", OUT);
const { record, note, finish } = recorder;
const LAST = { role: "partner", mode: "same_device", plainLanguage: true, location: null };
const DRAFT = "Could you write the name of the medicine down for me?";
const PHRASES = [
  { id: "g1", phrase_set: "general", text: "Yes.", own: false },
  { id: "g2", phrase_set: "general", text: "No.", own: false },
  { id: "g3", phrase_set: "general", text: "Please say that again.", own: false },
  { id: "m1", phrase_set: "mine", text: "I am Deaf. Please face me when you speak.", own: true },
];
const LINES = [
  "Good morning. What can I do for you today?",
  "This one is taken twice a day, with food.",
  "It can make you sleepy, so please do not drive after the evening one.",
  "The other box is the same as last month.",
  "Do you want me to print the instructions in large letters?",
  "That will be ready in about five minutes.",
  "You can wait here or come back, whichever you like.",
  "Is there anything else you would like to ask about?",
];

const captionBox = (page) => page.locator(".conv-captions").evaluate((el) => {
  const r = el.getBoundingClientRect();
  return { top: Math.round(r.top), height: Math.round(Math.min(r.bottom, innerHeight) - r.top) };
});
/** Is the newest finished caption whole inside the part of the caption box that is on screen? */
const newestWhole = (page) => page.evaluate(() => {
  const box = document.querySelector(".conv-captions");
  const all = box.querySelectorAll('[role="log"] > .conv-caption');
  const last = all[all.length - 1];
  if (!last) return { ok: false, why: "no caption" };
  const b = box.getBoundingClientRect();
  const r = last.querySelector(".conv-text").getBoundingClientRect();
  const bottom = Math.min(b.bottom, window.innerHeight);
  return { ok: r.top >= b.top - 1 && r.bottom <= bottom + 1, top: Math.round(r.top - b.top), spare: Math.round(bottom - r.bottom), font: parseFloat(getComputedStyle(last.querySelector(".conv-text")).fontSize) };
});
const mode = (page, name) => page.getByRole("radiogroup", { name: "How to take part" }).getByRole("radio", { name, exact: true });
const choose = async (page, name) => {
  await page.locator(".conv-modes .ant-radio-button-wrapper").filter({ hasText: name }).click();
  await page.waitForTimeout(350);
};
// Each word of the other person's sentence can be tapped for its meaning (plain language on). A
// one-letter word ("I", "a") is narrower than 24 px. WCAG 2.5.8 excepts a target inside a
// sentence, whose size the line of text sets; axe-core applies that exception to links only. So
// those results are taken out here and counted in a note, and nothing else is.
const sentenceWords = (violations) => violations
  .map((v) => (v.id === "target-size" ? { ...v, nodes: v.nodes.filter((n) => !/\.conv-text > \.conv-word/.test(n.target)), words: v.nodes.filter((n) => /\.conv-text > \.conv-word/.test(n.target)).length } : v))
  .filter((v) => v.id !== "target-size" || v.nodes.length > 0);
const wordsLeftOut = (violations) => violations.filter((v) => v.id === "target-size").reduce((n, v) => n + v.nodes.filter((x) => /\.conv-text > \.conv-word/.test(x.target)).length, 0);
const typingBox = (page) => page.getByRole("textbox", { name: "Type what you want to say" });

const browser = await launch();
try {
  await Promise.all([[320, 568], [390, 844], [1440, 900]].map(async ([width, height]) => {
    const server = makeServer({ flags: { ...FLAGS, workspace: true }, preferences: returningPerson(), phrases: PHRASES });
    const { context, page } = await openPerson(browser, { width, height, server, lastSetup: LAST });

    // ---- setup
    await goto(page, WEB, "/conversation", ".conv-choice");
    await page.getByText("How will you take part?").waitFor({ timeout: 15000 }).catch(() => {});
    const startText = await page.locator(".conv-root").innerText();
    record(width, "setup asks what a person does", /How will you take part\?/.test(startText) && /I read and type/.test(startText) && /I speak/.test(startText), startText.slice(0, 200));
    record(width, "and not who they are", !/I am Deaf|can't speak|I can hear/i.test(startText), startText.match(/I am Deaf|can't speak|I can hear/i)?.[0] || "");
    const radios = page.locator(".conv-choice").first().getByRole("radio");
    record(width, "it opens on the choices from last time, and says so", (await radios.nth(1).isChecked()) && (await page.locator(".conv-last-time").isVisible()) && (await page.getByRole("switch", { name: "Plain-language captions" }).getAttribute("aria-checked")) === "true");
    const startAxe = await axe(page);
    record(width, "Start page: no axe-core WCAG A/AA violation", startAxe.length === 0, axeText(startAxe));
    record(width, "Start page: nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, width, "Start page: no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `W-start-${width}.png`), fullPage: true });
    await radios.nth(0).check();
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await page.waitForSelector(".conv-captions");
    const body = server.created[0];
    record(width, "a changed choice is what is sent; the rest is as last time", server.created.length === 1 && body.owner_role === "primary" && body.mode === "same_device" && body.settings?.plain_language === true, JSON.stringify(server.created));

    // ---- modes
    await page.locator(".conv-modes").waitFor();
    await typingBox(page).waitFor();
    const names = (await page.locator(".conv-modes .ant-radio-button-wrapper").allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim());
    record(width, "one row: Captions, Type, Phrases, Show; Type is chosen", names.join("|") === "Captions|Type|Phrases|Show my words large" && (await mode(page, "Type").isChecked()), names.join("|"));
    const targets = await page.locator(".conv-modes .ant-radio-button-wrapper").evaluateAll((els) => els.map((el) => {
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), on: r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 };
    }));
    record(width, "each choice is at least 44 px high and wide, on the screen", targets.every((b) => b.h >= 44 && b.w >= 44 && b.on), JSON.stringify(targets));
    record(width, "the connection is on the screen in words", (await page.locator(".conv-connection").innerText()).trim() === "You: Online" && (await page.locator(".conv-connection").isVisible()));
    // The words stand where "You (here)" stood, so the header is as high as without the workspace
    // (measured with the flag off: 72 px at 320, 44 at 390, 32 at 1440) and the captions keep that room.
    const headerHeight = Math.round((await page.locator(".conv-header").boundingBox()).height);
    record(width, "the header is no higher than without the workspace", headerHeight <= { 320: 72, 390: 44, 1440: 32 }[width] + 2, `${headerHeight} px`);

    server.say(1, LINES[0]);
    server.say(2, LINES[1]);
    await page.getByText(LINES[1]).first().waitFor();
    await page.waitForTimeout(400);
    const typeBox = await captionBox(page);
    const typeNewest = await newestWhole(page);
    record(width, "Type: the newest caption is whole on the screen, at 20 px or larger", typeNewest.ok && typeNewest.font >= 20, JSON.stringify({ ...typeNewest, box: typeBox }));
    const typeAll = await axe(page);
    if (wordsLeftOut(typeAll)) note(width, "one-letter words that can be tapped are narrower than 24 px", `${wordsLeftOut(typeAll)} words; inside a sentence (WCAG 2.5.8 inline exception), left out of the axe result`);
    const typeAxe = sentenceWords(typeAll);
    record(width, "Type: no axe-core WCAG A/AA violation", typeAxe.length === 0, axeText(typeAxe));

    await typingBox(page).fill(DRAFT);
    await choose(page, "Captions");
    const capBox = await captionBox(page);
    record(width, "Captions: the typing box is away and the captions have more room", (await typingBox(page).count()) === 0 && capBox.height > typeBox.height, JSON.stringify({ type: typeBox, captions: capBox }));
    note(width, "caption room in px", `Type ${typeBox.height}, Captions ${capBox.height}`);
    record(width, "and the screen says the draft is kept", await page.getByText("Your draft is kept. Choose Type to go on with it.").isVisible().catch(() => false));
    record(width, "Captions: the newest caption is whole on the screen", (await newestWhole(page)).ok, JSON.stringify(await newestWhole(page)));
    const capAxe = sentenceWords(await axe(page));
    record(width, "Captions: no axe-core WCAG A/AA violation", capAxe.length === 0, axeText(capAxe));
    await page.screenshot({ path: path.join(OUT, `W-captions-${width}.png`) });

    // words that may still change, then the finished sentence
    server.partial("it can make you sleep");
    await page.locator(".conv-partial").waitFor();
    const tag = page.locator(".conv-provisional-tag");
    record(width, "words still being recognised say 'Not final yet'", (await tag.isVisible()) && (await tag.innerText()).trim() === "Not final yet");
    server.say(3, LINES[2]);
    server.partial("");
    await page.getByText(LINES[2]).first().waitFor();
    await page.waitForTimeout(300);
    record(width, "and the label goes when the sentence is final", (await page.locator(".conv-provisional-tag").count()) === 0);

    await choose(page, "Phrases");
    await page.getByRole("button", { name: "Say: Yes.", exact: true }).first().waitFor({ timeout: 8000 }).catch(() => {});
    record(width, "Phrases: the phrases are shown, with the draft still in the box", (await page.getByRole("button", { name: "Say: Yes.", exact: true }).count()) > 0 && (await typingBox(page).inputValue()) === DRAFT, await typingBox(page).inputValue().catch(() => "no box"));
    record(width, "Phrases: the newest caption is whole on the screen", (await newestWhole(page)).ok, JSON.stringify({ ...(await newestWhole(page)), box: await captionBox(page) }));
    record(width, "Phrases: nothing scrolls sideways", (await sideways(page)) <= 1);
    const phrAxe = sentenceWords(await axe(page));
    record(width, "Phrases: no axe-core WCAG A/AA violation", phrAxe.length === 0, axeText(phrAxe));
    await recordText(recorder, width, "Phrases: no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `W-phrases-${width}.png`) });

    await choose(page, "Type");
    record(width, "back in Type the draft is as it was written", (await typingBox(page).inputValue()) === DRAFT, await typingBox(page).inputValue());
    record(width, "changing mode spoke nothing", server.sent.filter((m) => m.type === "speak.confirm").length === 0);

    // ---- scrolled up to read
    await choose(page, "Captions");
    LINES.slice(3).forEach((line, i) => server.say(4 + i, line));
    await page.getByText(LINES.at(-1)).first().waitFor();
    await page.waitForTimeout(400);
    const scrollable = await page.locator(".conv-captions").evaluate((el) => el.scrollHeight - el.clientHeight);
    if (scrollable > 60) {
      await page.locator(".conv-captions").evaluate((el) => { el.scrollTop = 0; });
      const back = page.getByRole("button", { name: "Jump to the latest caption" });
      await back.waitFor({ timeout: 4000 }).catch(() => {});
      record(width, "scrolled up to read: a button leads back to the latest caption", await back.isVisible().catch(() => false));
      const b = await back.boundingBox().catch(() => null);
      record(width, "the button is at least 44 px high", Boolean(b) && b.height >= 44, JSON.stringify(b));
      await back.click().catch(() => {});
      await page.waitForTimeout(400);
      record(width, "one press shows the newest caption again, and the button goes", (await newestWhole(page)).ok && (await back.count()) === 0, JSON.stringify(await newestWhole(page)));
    } else {
      note(width, "every caption fits without scrolling", `${scrollable} px to scroll: the way back was not needed`);
    }

    // ---- keyboard (wide screen only: one pass is enough for the order of keys)
    if (width >= 1024) {
      await choose(page, "Type");
      await page.evaluate(() => document.activeElement?.blur());
      let onRow = false;
      let stops = 0;
      for (; stops < 150 && !onRow; stops += 1) {
        await page.keyboard.press("Tab");
        // the radio itself takes focus; its words are in the label around it
        onRow = await page.evaluate(() => Boolean(document.activeElement?.closest(".conv-modes")));
      }
      const landed = await page.evaluate(() => (document.activeElement?.closest("label")?.innerText || document.activeElement?.tagName || "").trim());
      record(width, "Tab reaches the row of modes, on the chosen one", onRow && landed === "Type", JSON.stringify({ onRow, landed, stops }));
      if (!onRow) await mode(page, "Type").focus();
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(300);
      record(width, "an arrow key moves to the next mode", await mode(page, "Phrases").isChecked());
      await page.keyboard.press("ArrowLeft");
      await page.waitForTimeout(300);
      record(width, "and back, with the draft still there", (await mode(page, "Type").isChecked()) && (await typingBox(page).inputValue()) === DRAFT);
      await tabTo(page, "Type what you want to say", { max: 40 });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(250);
      const kept = page.getByRole("group", { name: "Kept for you" });
      record(width, "Escape empties the box and keeps the words", (await typingBox(page).inputValue()) === "" && (await kept.isVisible().catch(() => false)));
      await kept.getByRole("button", { name: "Put it back" }).click().catch(() => {});
      record(width, "'Put it back' returns them", (await typingBox(page).inputValue()) === DRAFT);
    }

    // ---- the reply is spoken once, from the box
    await choose(page, "Type");
    await page.getByRole("button", { name: "Speak", exact: true }).click();
    await page.locator(".conv-caption").filter({ hasText: DRAFT }).waitFor({ timeout: 8000 }).catch(() => {});
    const confirms = server.sent.filter((m) => m.type === "speak.confirm");
    record(width, "Speak sends the draft once, as written", confirms.length === 1 && confirms[0].payload.text === DRAFT, JSON.stringify(confirms.map((m) => m.payload)));
    record(width, "then the box is empty and nothing is kept", (await typingBox(page).inputValue()) === "" && (await page.getByRole("group", { name: "Kept for you" }).count()) === 0);
    record(width, "nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, width, "no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `W-type-${width}.png`) });
    await context.close();
  }));
} finally {
  await browser.close();
}
process.exit(finish());
