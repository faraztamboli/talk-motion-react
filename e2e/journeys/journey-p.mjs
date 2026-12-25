/* eslint-env node */
// Journey P: quick requests and the phrase board (Deaf-first WP9, TM-COMM-008, TM-PHR-001…004,
// flag `phrase_board` on).
//   page      /phrases: large tiles, favourites first, the sets in one row, search; a tap shows the
//             phrase large on this screen and nothing is said; when the board cannot be loaded
//             the copy kept on this device is shown, and the page says so;
//   requests  in a conversation: on a wide screen a row that is always there; on a phone one
//             button while reading captions, which opens the requests with their words; one tap
//             says the request; the newest caption stays whole on the screen;
//   board     in a conversation the phrase board is the larger one;
//   manage    My phrases: favourite, move with buttons (the focus stays), on a phone and a desktop.
// A signed-in person's own flag is used. A guest's device following the owner's flag, signing out
// removing the kept board, and the API's own rules are covered by unit and API tests, not here.
// Usage: node journey-p.mjs <webUrl> <outDir>
import path from "node:path";
import { FLAGS, axe, axeText, goto, launch, makeRecorder, makeServer, openPerson, recordText, returningPerson, sideways } from "./lib.mjs";

const [WEB, OUT] = process.argv.slice(2);
const recorder = makeRecorder("P", OUT);
const { record, note, finish } = recorder;
const LAST = { role: "primary", mode: "same_device", plainLanguage: false, location: null };
const REQUESTS = [
  ["Say it again", "Could you say that again, please?"],
  ["Slower", "Please speak more slowly."],
  ["Face me", "Please face me when you speak."],
  ["Write it down", "Could you write that down, please?"],
  ["One moment", "One moment, please."],
  ["I want to answer", "I would like to answer."],
  ["Interpreter", "I would like an interpreter, please."],
];
const PHRASES = () => [
  { id: "m1", phrase_set: "mine", text: "I am Deaf. Please face me when you speak.", own: true, favourite: true },
  { id: "m2", phrase_set: "mine", text: "My appointment is with the hearing clinic at half past ten.", own: true },
  ...REQUESTS.map(([label, text], i) => ({ id: `r${i + 1}`, phrase_set: "repair", text, label, own: false })),
  { id: "g1", phrase_set: "general", text: "Yes.", own: false },
  { id: "g2", phrase_set: "general", text: "No.", own: false },
  { id: "g3", phrase_set: "general", text: "Thank you.", own: false, favourite: true },
  { id: "d1", phrase_set: "doctor", text: "Can you write down the medication name and dose?", own: false },
  { id: "p1", phrase_set: "pharmacy", text: "I am here to pick up a prescription.", own: false },
  { id: "b1", phrase_set: "bank", text: "Please show me the amount on the screen.", own: false },
  { id: "w1", phrase_set: "work", text: "Can we use the chat for this meeting?", own: false },
  { id: "e1", phrase_set: "Eating out", text: "A table for two, please.", own: true },
];
const LINES = [
  "Good morning. What can I do for you today?",
  "This one is taken twice a day, with food.",
  "It can make you sleepy, so please do not drive after the evening one.",
];

const quiet = (context) => context.addInitScript(() => {
  window.__tmSpoken = 0;
  if (window.speechSynthesis) window.speechSynthesis.speak = () => { window.__tmSpoken += 1; };
});
const sizes = (locator) => locator.evaluateAll((els) => els.map((el) => {
  const r = el.getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height), font: parseFloat(getComputedStyle(el).fontSize) };
}));
// Words only a screen reader gets are part of innerText, on lines of their own: one space
// between words, none before a full stop.
const texts = async (locator) => (await locator.allInnerTexts()).map((s) => s.replace(/\s+/g, " ").replace(/ \./g, ".").trim());
const tiles = (page) => page.locator(".sfm-tiles .sfm-tile");
const setRow = (page) => page.getByRole("group", { name: "Phrase sets" });
const newestWhole = (page) => page.evaluate(() => {
  const box = document.querySelector(".conv-captions");
  const all = box.querySelectorAll('[role="log"] > .conv-caption');
  const last = all[all.length - 1];
  if (!last) return { ok: false, why: "no caption" };
  const b = box.getBoundingClientRect();
  const r = last.querySelector(".conv-text").getBoundingClientRect();
  const bottom = Math.min(b.bottom, window.innerHeight);
  // `starts`: its first line is in view (a caption taller than the box is shown from its start)
  return { ok: r.top >= b.top - 1 && r.bottom <= bottom + 1, starts: r.top >= b.top - 1 && r.top + 24 <= bottom + 1, spare: Math.round(bottom - r.bottom), box: Math.round(bottom - b.top) };
});
const toTop = async (page) => {
  await page.evaluate(() => {
    scrollTo({ top: 0, behavior: "instant" });
    document.querySelectorAll("*").forEach((el) => { if (el.scrollTop > 0) el.scrollTo({ top: 0, behavior: "instant" }); });
  });
  await page.waitForTimeout(400);
};
const spoken = (server) => server.sent.filter((m) => m.type === "speak.confirm").map((m) => m.payload);
const withoutCaptionWords = (violations) => violations
  .map((v) => (v.id === "target-size" ? { ...v, nodes: v.nodes.filter((n) => !/\.conv-word/.test(String(n.target))) } : v))
  .filter((v) => v.nodes.length);
const choose = async (page, name) => {
  await page.locator(".conv-modes .ant-radio-button-wrapper").filter({ hasText: name }).click();
  await page.waitForTimeout(350);
};

// ---------------------------------------------------------------- the page of its own
async function thePage(browser, [width, height]) {
  const where = `${width}x${height}`;
  const phone = Math.min(width, height) < 768;
  const server = makeServer({ flags: { ...FLAGS, phrase_board: true }, preferences: returningPerson(), phrases: PHRASES() });
  const { context, page } = await openPerson(browser, { width, height, phone, server });
  await quiet(context);
  try {
    await goto(page, WEB, "/phrases", ".sfm-phrases-page h1");
    await tiles(page).first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    record(where, "the page says what a tap does, in words", await page.getByText("Tap a phrase to show it large", { exact: false }).isVisible());
    const sets = await texts(setRow(page).getByRole("button"));
    record(where, "favourites first, then the sets in their order", sets.join("|") === "Favourites|My phrases|Quick requests|Everyday|Doctor|Pharmacy|Bank|Work|Eating out", sets.join("|"));
    record(where, "it opens on the favourites", (await setRow(page).getByRole("button", { name: "Favourites" }).getAttribute("aria-pressed")) === "true" && (await texts(tiles(page))).join("|") === "Show: I am Deaf. Please face me when you speak.|Show: Thank you.", (await texts(tiles(page))).join("|"));
    let t = await sizes(tiles(page));
    record(where, "each tile is at least 64 px high, in letters of 18 px or more", t.every((x) => x.h >= 64 && x.font >= 18), JSON.stringify(t));
    const tabSizes = await sizes(setRow(page).getByRole("button"));
    record(where, "each set button is at least 44 px high", tabSizes.every((x) => x.h >= 44), JSON.stringify(tabSizes));
    const row = await setRow(page).evaluate((el) => ({ high: Math.round(el.getBoundingClientRect().height), inner: el.scrollWidth - el.clientWidth }));
    if (phone) {
      record(where, "on a phone the sets are one row that moves sideways by itself", row.high <= 64 && row.inner > 0, JSON.stringify(row));
      note(where, "sets off the right edge of the row until it is moved", `${row.inner} px of the row is out of view; the search box finds phrases in every set`);
    } else {
      record(where, "on a large screen every set is in view", row.inner <= 1, JSON.stringify(row));
    }
    record(where, "the page: nothing scrolls sideways", (await sideways(page)) <= 1);
    let scan = await axe(page);
    record(where, "the page: no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
    await recordText(recorder, where, "the page: no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `P-page-${where}.png`), fullPage: true });

    // ---- a set, by its button
    const last = setRow(page).getByRole("button", { name: "Quick requests" });
    await last.scrollIntoViewIfNeeded();
    await last.click();
    await page.waitForTimeout(250);
    const requestTiles = await texts(tiles(page));
    record(where, "Quick requests: the seven requests, with the words that are shown", requestTiles.join("|") === REQUESTS.map(([, words]) => `Show: ${words}`).join("|"), requestTiles.join("|"));
    t = await sizes(tiles(page));
    record(where, "their tiles are at least 64 px high and not wider than the screen", t.every((x) => x.h >= 64 && x.w <= width), JSON.stringify(t));
    await page.screenshot({ path: path.join(OUT, `P-requests-${where}.png`), fullPage: true });

    // ---- search
    const box = page.getByRole("textbox", { name: "Search your phrases" });
    await box.fill("WRITE down");
    await page.waitForTimeout(250);
    const found = await texts(tiles(page));
    record(where, "search finds the words in every set, whatever the case", found.join("|") === "Show: Could you write that down, please?|Show: Can you write down the medication name and dose?", found.join("|"));
    record(where, "and says how many it found", (await page.locator(".sfm-board-note").innerText()).trim() === "2 phrases found");
    await box.fill("zebra");
    await page.waitForTimeout(200);
    record(where, "no match is said in words", (await page.locator(".sfm-board-note").innerText()).trim() === "No phrase has these words." && (await tiles(page).count()) === 0);
    scan = await axe(page);
    record(where, "search: no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
    await box.fill("");
    await page.waitForTimeout(200);

    // ---- a tap shows the phrase large; nothing is said or sent
    const asked = [];
    page.on("request", (r) => { if (/\/api\/v1\//.test(r.url())) asked.push(`${r.method()} ${new URL(r.url()).pathname}`); });
    await setRow(page).getByRole("button", { name: "Favourites" }).click();
    const tile = page.getByRole("button", { name: "Show: Thank you." });
    await tile.click();
    const words = page.getByRole("group", { name: "The words you are showing" });
    await words.waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
    const stage = await page.locator(".tm-show__stage").evaluate((el) => {
      const w = el.querySelector(".tm-show__words");
      return { font: parseFloat(getComputedStyle(w).fontSize), fits: w.offsetHeight <= el.clientHeight + 1 && w.scrollWidth <= w.clientWidth + 1 };
    });
    record(where, "a tap shows the phrase large on this screen", (await words.innerText()).trim() === "Thank you." && stage.fits && stage.font >= 48, JSON.stringify(stage));
    await page.screenshot({ path: path.join(OUT, `P-shown-${where}.png`) });
    await page.getByRole("dialog", { name: "Show text" }).getByRole("button", { name: "Back", exact: true }).click();
    await page.waitForTimeout(300);
    record(where, "Back returns to the board, with the focus on the phrase that was shown", (await page.getByRole("dialog").count()) === 0 && (await tile.evaluate((el) => el === document.activeElement || el.contains(document.activeElement))));
    record(where, "showing a phrase asked the server for nothing and said nothing", asked.length === 0 && (await page.evaluate(() => window.__tmSpoken)) === 0, asked.join(" | "));

    // ---- the board kept on this device
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("tm_phrases_cache") || "null"));
    record(where, "the board is kept on this device after it loads", kept?.v === 1 && kept.items.length === PHRASES().length && Object.keys(kept.items[0]).sort().join(",") === "favourite,id,label,own,phrase_set,text", JSON.stringify(kept?.items?.[0]));
    server.phrasesDown = true;
    // leave the page and come back without loading the app again, as a person does with the menu
    await page.evaluate(() => { history.pushState({}, "", "/show"); dispatchEvent(new PopStateEvent("popstate")); });
    // Wait for what happens, not for a time (REVIEW-R59, R59-T3: with every journey running at once
    // 400 ms was sometimes too short): the board has gone, then it is back and its notice is there.
    await tiles(page).first().waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
    await page.evaluate(() => { history.pushState({}, "", "/phrases"); dispatchEvent(new PopStateEvent("popstate")); });
    await tiles(page).first().waitFor({ timeout: 15000 });
    await page.locator(".sfm-board-note", { hasText: "kept on this device" }).first().waitFor({ timeout: 15000 }).catch(() => {});
    const line = await page.locator(".sfm-board-note").first().innerText().catch(() => "");
    record(where, "when it cannot be loaded, the kept board is shown and the page says so", /kept on this device/.test(line) && (await texts(tiles(page))).length === 2, line);
    await page.getByRole("button", { name: "Show: Thank you." }).click();
    await words.waitFor({ timeout: 8000 });
    record(where, "and a phrase still opens large", (await words.innerText()).trim() === "Thank you.");
    scan = await axe(page);
    record(where, "shown large: no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
    await page.getByRole("dialog", { name: "Show text" }).getByRole("button", { name: "Back", exact: true }).click();
    await page.screenshot({ path: path.join(OUT, `P-kept-${where}.png`), fullPage: true });
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- in a conversation
/** The same arrival with the flag off: how much room the captions have without the requests. */
async function roomWithout(browser, [width, height], workspace) {
  const server = makeServer({ flags: { ...FLAGS, workspace }, preferences: returningPerson(), phrases: PHRASES() });
  const { context, page } = await openPerson(browser, { width, height, phone: true, server, lastSetup: LAST });
  try {
    await goto(page, WEB, "/dashboard", ".tm-first__primary");
    await page.getByRole("button", { name: "Start a conversation" }).click();
    await page.waitForSelector(".conv-captions");
    await page.waitForTimeout(600);
    LINES.forEach((text, i) => server.say(i + 1, text));
    await page.getByText(LINES[2]).first().waitFor();
    await page.waitForTimeout(400);
    return { ...(await newestWhole(page)), requests: await page.getByRole("group", { name: "Quick requests" }).count() };
  } finally {
    await context.close();
  }
}
const uncovered = (locator) => locator.evaluate((el) => {
  const r = el.getBoundingClientRect();
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return r.bottom <= innerHeight + 1 && Boolean(top) && (el === top || el.contains(top) || top.contains(el));
});

async function inConversation(browser, [width, height], { workspace = true } = {}) {
  const where = `${width}x${height}${workspace ? "" : " without the workspace"}`;
  const phone = Math.min(width, height) < 768;
  const upright = phone && height > width;
  const base = phone ? await roomWithout(browser, [width, height], workspace) : null;
  const server = makeServer({ flags: { ...FLAGS, phrase_board: true, workspace }, preferences: returningPerson(), phrases: PHRASES() });
  const { context, page } = await openPerson(browser, { width, height, phone, server, lastSetup: LAST });
  await quiet(context);
  try {
    await goto(page, WEB, "/dashboard", ".tm-first__primary");
    await page.getByRole("button", { name: "Start a conversation" }).click();
    await page.waitForSelector(".conv-captions");
    await page.waitForTimeout(600);
    LINES.forEach((text, i) => server.say(i + 1, text));
    await page.getByText(LINES[2]).first().waitFor();
    await page.waitForTimeout(400);
    const group = page.getByRole("group", { name: "Quick requests" });

    if (!phone) {
      // ---- a wide screen: a row that is always there
      const names = await texts(group.locator(".conv-requests__label"));
      record(where, "the seven requests are a row that is always there", names.join("|") === REQUESTS.map(([label]) => label).join("|") && (await group.getByRole("button", { name: "Quick requests" }).count()) === 0, names.join("|"));
      const b = await sizes(group.getByRole("button"));
      record(where, "each is at least 44 px high", b.every((x) => x.h >= 44), JSON.stringify(b));
      const full = (await texts(group.getByRole("button")))[1];
      record(where, "each one's name says the words it will say", full === "Slower. Say: Please speak more slowly.", full);
      // R48-W1: the words are written on the request, not only in its name and under a pointer.
      const written = await group.locator(".conv-requests__words").evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          const b = el.closest("button").getBoundingClientRect();
          return { t: el.textContent, w: Math.round(r.width), h: Math.round(r.height), px: parseFloat(s.fontSize), inside: r.top >= b.top - 1 && r.bottom <= b.bottom + 1 && r.left >= b.left - 1 && r.right <= b.right + 1, hidden: s.position === "absolute" || s.visibility !== "visible" || s.display === "none" };
        })
      );
      record(where, "each shows the words it will say, written on it at 14 px or more", written.length === 7 && written.every((x) => !x.hidden && x.inside && x.w > 20 && x.h >= 12 && x.px >= 14) && written[1].t === "Say: Please speak more slowly.", JSON.stringify(written.slice(0, 2)));
      record(where, "no request has words only under a pointer (no title)", (await group.locator("button[title]").count()) === 0);
      const rowBox = await group.boundingBox();
      note(where, "the row of requests with their words takes this much height", `${Math.round(rowBox.height)} px of ${height}`);
      // What the taller row leaves for the captions is for a person to judge: measured, not passed.
      const room = await newestWhole(page);
      note(where, "room for captions in px on arriving, with the row of requests there", `${room.box}; the newest caption is ${room.ok ? "whole" : room.starts ? "shown from its first line" : "not whole"}`);
      await group.getByRole("button").nth(1).click();
      await page.waitForTimeout(300);
      const said = spoken(server);
      record(where, "one tap says the request", said.length === 1 && said[0].text === "Please speak more slowly." && said[0].modality === "quick_phrase" && said[0].phrase_id === "r2", JSON.stringify(said));
      record(where, "and the row is still there", (await group.getByRole("button").count()) === 7);
    } else {
      // ---- a phone: one button while reading captions. A returning person's conversation opens
      // on the captions, with the microphone waiting for a tap.
      record(where, "without the flag there are no quick requests", base.requests === 0);
      if (workspace) record(where, "the conversation opens on the captions", await page.locator(".conv-modes input[type=radio]").first().isChecked());
      const toggle = group.getByRole("button", { name: "Quick requests" });
      const tb = (await sizes(toggle))[0];
      record(where, "one button, at least 44 px high, says it is closed", tb.h >= 44 && (await toggle.getAttribute("aria-expanded")) === "false" && (await group.getByRole("button").count()) === 1, JSON.stringify(tb));
      if (upright) {
        record(where, "the button is whole on the screen, with nothing over it", await uncovered(toggle));
      } else {
        // Sideways the controls are a column of their own on the right. While the invitation to
        // start the microphone and the interpreter notice are there, the row of ways to take
        // part and this button come after them (so it was before the requests).
        const inView = await uncovered(toggle);
        note(where, "sideways, on arriving, the requests button is below the microphone invitation and the notice in the right-hand column", inView ? "in view" : "reached by scrolling that column");
        await toggle.scrollIntoViewIfNeeded();
        record(where, "the button can be brought onto the screen, with nothing over it", await uncovered(toggle));
      }
      const closed = await newestWhole(page);
      record(where, "the button costs the captions at most 8 px of room", closed.box >= base.box - 8, JSON.stringify({ with: closed.box, without: base.box }));
      if (base.ok) {
        record(where, "with it there the newest caption is whole on the screen", closed.ok, JSON.stringify(closed));
      } else {
        // The same with the flag off: not something the requests cause, and not passed over.
        note(where, "before the microphone is started, a three-line caption is not whole at this size, with or without the requests", `with ${JSON.stringify(closed)}; without ${JSON.stringify({ ok: base.ok, spare: base.spare, box: base.box })}`);
      }
      note(where, "room for captions in px with the button closed", `${closed.box} (without the flag ${base.box})`);
      let scan = withoutCaptionWords(await axe(page));
      record(where, "closed: no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
      await page.screenshot({ path: path.join(OUT, `P-conversation-closed-${where.replace(/ /g, "-")}.png`) });

      await toggle.click();
      await page.waitForTimeout(350);
      const items = page.locator(".conv-requests__list .conv-requests__item");
      const written = await texts(items);
      record(where, "it opens the seven requests, each with the words that will be said", written.join("|") === REQUESTS.map(([label, words]) => `${label}. Say: ${words}`).join("|") && (await items.first().locator(".conv-requests__words").isVisible()), written.join("|"));
      const ib = await sizes(items);
      record(where, "each request is at least 56 px high and inside the screen", ib.every((x) => x.h >= 56 && x.w <= width), JSON.stringify(ib));
      const reach = await items.last().evaluate((el) => { el.scrollIntoView({ block: "nearest" }); const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; });
      record(where, "the last request can be brought onto the screen", reach);
      await page.locator(".conv-dock").evaluate((el) => { el.scrollTop = 0; });
      await toggle.click();
      await page.waitForTimeout(200);
      await toggle.click();
      await page.waitForTimeout(350);
      const open = await newestWhole(page);
      record(where, "open: the newest caption is whole, or shown from its first line", open.ok || open.starts, JSON.stringify(open));
      note(where, "room for captions in px while the requests are open", `${open.box}${open.ok ? "" : " (the newest caption is not whole)"}`);
      record(where, "open: their button is whole on the screen, with nothing over it", await uncovered(toggle));
      const firstThree = await items.evaluateAll((els) => els.filter((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; }).length);
      record(where, "open: at least two requests are whole on the screen before any scrolling", firstThree >= 2, `${firstThree}`);
      if (upright) {
        record(where, "open: the invitation to start the microphone steps aside and its switch stays", (await page.locator(".conv-ready-to-listen").isVisible()) === false && (await page.getByRole("switch", { name: /Listen to speech/ }).isVisible()));
      }
      record(where, "open: nothing scrolls sideways", (await sideways(page)) <= 1);
      scan = withoutCaptionWords(await axe(page));
      record(where, "open: no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
      await recordText(recorder, where, "open: no text is cut off", page);
      await page.screenshot({ path: path.join(OUT, `P-conversation-open-${where.replace(/ /g, "-")}.png`) });

      await items.nth(3).scrollIntoViewIfNeeded();
      await items.nth(3).click();
      await page.waitForTimeout(350);
      const said = spoken(server);
      record(where, "one tap says the request", said.length === 1 && said[0].text === "Could you write that down, please?" && said[0].modality === "quick_phrase" && said[0].phrase_id === "r4", JSON.stringify(said));
      record(where, "and the requests close, with the focus back on their button", (await toggle.getAttribute("aria-expanded")) === "false" && (await items.count()) === 0 && (await toggle.evaluate((el) => el === document.activeElement)));
      await toggle.click();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      record(where, "Escape closes them and says nothing", (await items.count()) === 0 && spoken(server).length === 1);
      if (upright) record(where, "closed again: the invitation to start the microphone is back", await page.locator(".conv-ready-to-listen").isVisible());

      if (workspace) {
        // ---- typing: the room goes to the newest caption and the typing box
        await choose(page, "Type");
        const box = page.getByRole("textbox", { name: "Type what you want to say" });
        const typing = await newestWhole(page);
        record(where, "while typing the requests are away", (await group.count()) === 0);
        record(where, "while typing the newest caption is whole on the screen", typing.ok, JSON.stringify(typing));
        const sw = page.getByRole("switch", { name: /Listen to speech/ });
        record(where, "while typing nothing covers the typing box or the microphone switch", (await uncovered(box)) && (!upright || (await uncovered(sw))));
        const invite = page.getByRole("button", { name: "Start listening" });
        if (!upright) {
          // sideways the controls are a column of their own that scrolls; nothing is pressed flat
        } else if (await invite.isVisible()) {
          record(where, "and the Start listening button is whole, with nothing over it", await uncovered(invite));
        } else {
          note(where, "while typing on a small phone the invitation to start the microphone is away", "its switch (Listen to speech) is on the screen; the invitation is back with the captions");
        }
        await page.screenshot({ path: path.join(OUT, `P-conversation-type-${where.replace(/ /g, "-")}.png`) });
      }
    }

    // ---- the larger board
    if (workspace) {
      await choose(page, "Phrases");
    } else {
      await page.getByRole("button", { name: "Phrases", exact: true }).click();
      await page.waitForTimeout(350);
    }
    await tiles(page).first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(300);
    const sets = await texts(setRow(page).getByRole("button"));
    const searchBoxes = await page.getByRole("textbox", { name: "Search your phrases" }).count();
    record(where, "the phrase board is the larger one: favourites first, then the sets", sets[0] === "Favourites" && sets.includes("Quick requests"), sets.join("|"));
    if (phone) {
      record(where, "on a phone the board has no search box here (it is on the board's own page)", searchBoxes === 0);
      if (workspace) {
        record(where, "the first tile is whole on the screen when the board opens", await uncovered(tiles(page).first()));
      } else {
        note(where, "without the row of ways to take part the board opens under the buttons, as before", (await uncovered(tiles(page).first())) ? "its first tile is in view" : "its first tile is reached by scrolling the area under the captions");
      }
    } else {
      record(where, "with a search box", searchBoxes === 1);
    }
    const t = await sizes(tiles(page));
    record(where, "its tiles are at least 64 px high", t.every((x) => x.h >= 64), JSON.stringify(t));
    const opened = withoutCaptionWords(await axe(page));
    record(where, "board, as it opens: no axe-core WCAG A/AA violation", opened.length === 0, axeText(opened));
    if (phone) {
      const whole = await newestWhole(page);
      record(where, "board: the newest caption is whole on the screen", whole.ok, JSON.stringify(whole));
    } else {
      const whole = await newestWhole(page);
      note(where, "room for captions in px with the phrase board open, the row of requests and the interpreter notice there", `${whole.box}; the newest caption is ${whole.ok ? "whole" : whole.starts ? "shown from its first line" : "not whole"}`);
    }
    await page.screenshot({ path: path.join(OUT, `P-conversation-board-${where.replace(/ /g, "-")}.png`) });
    const before = spoken(server).length;
    await tiles(page).nth(1).scrollIntoViewIfNeeded();
    await tiles(page).nth(1).click();
    await page.waitForTimeout(300);
    const after = spoken(server);
    record(where, "one tap on a tile says the phrase", after.length === before + 1 && after.at(-1).text === "Thank you." && after.at(-1).phrase_id === "g3", JSON.stringify(after.at(-1)));
    record(where, "board: nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "board: no text is cut off", page);
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- My phrases
async function manage(browser, [width, height]) {
  const where = `${width}x${height} My phrases`;
  const phone = Math.min(width, height) < 768;
  const server = makeServer({ flags: { ...FLAGS, phrase_board: true }, preferences: returningPerson(), phrases: PHRASES() });
  const { context, page } = await openPerson(browser, { width, height, phone, server });
  try {
    await goto(page, WEB, "/conversation/speaking", ".sfm-page h1");
    const down = page.getByRole("button", { name: "Move down: Could you say that again, please?" });
    await down.waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    const heads = await texts(page.locator(".sfm-set-head h2"));
    record(where, "every set, with the quick requests", heads.slice(0, 3).join("|") === "My phrases|Quick requests|Everyday" && heads.at(-1) === "Eating out", heads.join("|"));
    const b = await sizes(page.locator(".sfm-manage-row__actions .ant-btn"));
    record(where, "every button of a phrase is at least 44 px high and wide", b.every((x) => x.h >= 44 && x.w >= 44), JSON.stringify(b.filter((x) => x.h < 44 || x.w < 44).slice(0, 4)));
    record(where, "nothing scrolls sideways", (await sideways(page)) <= 1);
    let scan = await axe(page);
    record(where, "no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
    await recordText(recorder, where, "no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `P-manage-${width}x${height}.png`), fullPage: true });

    await down.scrollIntoViewIfNeeded();
    await down.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    const order = server.phraseCalls.filter((c) => c[1] === "/phrases/order");
    record(where, "Move down sends the whole set in its new order", order.length === 1 && order[0][2].ids.join(",") === "r2,r1,r3,r4,r5,r6,r7", JSON.stringify(order));
    const rows = await texts(page.locator(".sfm-manage-row__text"));
    record(where, "the list shows the new order", rows.indexOf("Slower: Please speak more slowly.") + 1 === rows.indexOf("Say it again: Could you say that again, please?"), rows.slice(2, 5).join(" | "));
    record(where, "the focus is still on the button that was pressed", await down.evaluate((el) => el === document.activeElement));
    record(where, "and the move is said for a screen reader", (await page.locator(".sfm-page p[role=status].tm-visually-hidden").innerText().catch(() => "")).includes("Moved down. Now 2 of 7."));
    const up = page.getByRole("button", { name: "Move up: I am Deaf. Please face me when you speak." });
    record(where, "at the top, Move up says it is unavailable and stays focusable", await up.evaluate((el) => el.getAttribute("aria-disabled") === "true" && el.disabled === false && el.tabIndex >= 0));

    const star = page.getByRole("button", { name: "Favourite: Yes." });
    await star.scrollIntoViewIfNeeded();
    await star.click();
    await page.waitForTimeout(400);
    record(where, "Favourite marks a built-in phrase, and says it is marked", server.phraseCalls.some((c) => c[0] === "PUT" && c[1] === "/phrases/g1/favourite") && (await star.getAttribute("aria-pressed")) === "true");
    // from the top of the page: further down, rows pass under the bar at the top, as on every page
    await toTop(page);
    scan = await axe(page);
    record(where, "after the changes: no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
  } finally {
    await context.close();
  }
}

const browser = await launch();
try {
  await Promise.all([[320, 568], [390, 844], [844, 390], [1440, 900]].map((size) => thePage(browser, size)));
  await Promise.all([[320, 568], [390, 844], [844, 390], [1440, 900]].map((size) => inConversation(browser, size)));
  await inConversation(browser, [390, 844], { workspace: false });
  await Promise.all([[390, 844], [1440, 900]].map((size) => manage(browser, size)));
} finally {
  await browser.close();
}
process.exit(finish());
