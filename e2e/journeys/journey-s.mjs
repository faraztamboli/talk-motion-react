/* eslint-env node */
// Journey S: presets for situations (Deaf-first WP12, flag `situation_presets` on).
//   setup    the start page asks what the conversation is for, with nothing chosen; under a choice
//            it says, before the start, what will be different;
//   private  the choice stays on the device: it is not in the request that starts the
//            conversation, not in anything sent while talking, and not in the remembered setup;
//   health   a health-care conversation opens ready to read captions (the microphone still waits
//            for a tap), shows the reminder about interpreters whole although it was closed
//            before, asks for the interpreter first among the quick requests, and puts the
//            ready sentences first on the phrases; in the sign tray nothing is spoken by itself
//            and the person's own setting is left as it is;
//   kept     opened again from its address the conversation still has its situation; after the
//            end it is not kept;
//   other    a restaurant conversation opens on its sentences and claims nothing about speaking;
//   off      with the flag off there is no question and a kept situation changes nothing.
// The server here is a stand-in. Not covered: a real camera and real signing, a real phone, a
// screen reader, and whether the sentences are the ones people want (Deaf and hard of hearing
// reviewers).
// Usage: node journey-s.mjs <webUrl> <outDir>
import path from "node:path";
import { FLAGS, axe, axeText, goto, launch, makeRecorder, makeServer, openPerson, recordText, returningPerson, sideways } from "./lib.mjs";

const [WEB, OUT] = process.argv.slice(2);
const recorder = makeRecorder("S", OUT);
const { record, note, finish } = recorder;

const ON = { ...FLAGS, workspace: true, phrase_board: true, situation_presets: true, sign_input: true };
const REQUESTS = [
  ["Say it again", "Could you say that again, please?"],
  ["Slower", "Please speak more slowly."],
  ["Face me", "Please face me when you speak."],
  ["Write it down", "Could you write that down, please?"],
  ["One moment", "One moment, please."],
  ["I want to answer", "I would like to answer."],
  ["Interpreter", "I would like an interpreter, please."],
];
const PHRASES = [
  { id: "m1", phrase_set: "mine", text: "My name is Dana.", own: true },
  ...REQUESTS.map(([label, text], i) => ({ id: `r${i}`, phrase_set: "repair", text, label, own: false })),
  { id: "g1", phrase_set: "general", text: "Thank you.", own: false },
  { id: "d1", phrase_set: "doctor", text: "I have an appointment.", own: false },
  { id: "p1", phrase_set: "pharmacy", text: "How often should I take this?", own: false },
];
const HEALTH_FIRST = "I read what you say as captions on this phone. Please speak clearly and face me.";
const THEME_PREFS = { light: {}, dark: { theme: "dark" }, "high-contrast": { contrast: "high" } };
const SITUATION_WORDS = /health ?care|situation/i;

// One-letter words inside a caption can be tapped and are narrower than 24 px; WCAG 2.5.8 excepts
// a target inside a sentence and axe-core applies that to links only (as in journeys W and C).
const sift = (violations) => violations
  .map((v) => (v.id === "target-size" ? { ...v, nodes: v.nodes.filter((n) => !/\.conv-text > \.conv-word/.test(n.target)) } : v))
  .filter((v) => v.id !== "target-size" || v.nodes.length > 0);
const scan = async (page, where, what) => {
  const found = sift(await axe(page));
  record(where, `${what}: no axe-core WCAG A/AA violation`, found.length === 0, axeText(found));
};
const stored = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);
const choose = async (page, name) => {
  await page.locator(".conv-modes .ant-radio-button-wrapper").filter({ hasText: name }).click();
  await page.waitForTimeout(350);
};
const modeChosen = (page, name) => page.getByRole("radiogroup", { name: "How to take part" }).getByRole("radio", { name, exact: true }).isChecked();
/** Is the element inside the screen and inside every box that scrolls or clips it? */
const whole = (locator) => locator.evaluate((el) => {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  if (r.top < -1 || r.left < -1 || r.bottom > innerHeight + 1 || r.right > innerWidth + 1) return false;
  for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
    const s = getComputedStyle(box);
    if (!/(auto|scroll|hidden|clip)/.test(s.overflowX + s.overflowY)) continue;
    const b = box.getBoundingClientRect();
    if (r.top < b.top - 1 || r.bottom > b.bottom + 1 || r.left < b.left - 1 || r.right > b.right + 1) return false;
  }
  return true;
});
const situationChoice = (page, name) => page.getByRole("radiogroup", { name: "What is it for? (optional)" }).getByRole("radio", { name, exact: true });
const pick = async (page, name) => {
  await page.locator(".conv-situations .ant-radio-wrapper").filter({ hasText: name }).click();
  await page.waitForTimeout(200);
};

/** The start page, then a health-care conversation from beginning to end. */
async function health(browser, { width, height, theme }) {
  const where = `${width} ${theme}`;
  const server = makeServer({ flags: ON, preferences: returningPerson(THEME_PREFS[theme]), phrases: PHRASES });
  const { context, page } = await openPerson(browser, {
    width, height, theme, server,
    // closed before on this device; and this person has chosen that clear signs are spoken by themselves
    storage: { tm_interpreter_notice_dismissed: "1", tm_conv_sign_autospeak: "1" },
  });
  try {
    // ---- setup
    await goto(page, WEB, "/conversation", ".conv-choice");
    await page.locator(".conv-situations").waitFor({ timeout: 20000 });
    const shown = await page.evaluate(() => document.documentElement.dataset.theme);
    record(where, `the page is in the ${theme} theme`, shown === theme, String(shown));
    const names = (await page.locator(".conv-situations .ant-radio-wrapper").allInnerTexts()).map((s) => s.trim());
    record(where, "the question is there with seven choices, and nothing special is chosen", names.join("|") === "Nothing special|Health care|Restaurant|Work|Travel|Education|Shopping" && (await situationChoice(page, "Nothing special").isChecked()), names.join("|"));
    const sizes = await page.locator(".conv-situations .ant-radio-wrapper").evaluateAll((els) => els.map((el) => {
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), on: r.left >= 0 && r.right <= innerWidth + 1 };
    }));
    record(where, "each choice is at least 44 px high and wide, inside the screen", sizes.every((b) => b.h >= 44 && b.w >= 44 && b.on), JSON.stringify(sizes));
    await scan(page, where, "Start page, nothing chosen");

    await pick(page, "Health care");
    const about = (await page.locator(".conv-situation__about").innerText()).replace(/\s+/g, " ");
    record(where, "chosen: the page says what it opens with, and that the microphone waits for a tap", /It opens ready to read captions\. The microphone starts only when you tap Start listening\./.test(about), about);
    record(where, "and that nothing is spoken by itself, with the person's own setting left as it is", /On this device nothing is spoken by itself in this conversation\. If you sign, you tap Speak each time\. Your own setting stays as it is for other conversations, and on your other devices\./.test(about), about);
    record(where, "and that the reminder about interpreters is shown whole", /The reminder about interpreters is shown whole at the start\./.test(about), about);
    record(where, "and that the choice stays on the device", /This choice is kept on this device only, for this conversation\. It is not sent to TalkMotion\./.test(about), about);
    await scan(page, where, "Start page, Health care chosen");
    record(where, "Start page: nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "Start page: no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `S-start-${width}-${theme}.png`), fullPage: true });

    if (width >= 1024) {
      // the keyboard: the choices are one group, moved through with the arrow keys
      await situationChoice(page, "Health care").focus();
      await page.keyboard.press("ArrowRight");
      const next = await situationChoice(page, "Restaurant").isChecked();
      await page.keyboard.press("ArrowLeft");
      record(where, "arrow keys move between the choices", next && (await situationChoice(page, "Health care").isChecked()));
      const ring = await page.evaluate(() => {
        const el = document.activeElement?.closest(".ant-radio-wrapper");
        const s = el ? getComputedStyle(document.activeElement.closest(".ant-radio") || el) : null;
        return s ? `${s.outlineStyle} ${s.outlineWidth} / ${s.boxShadow.slice(0, 40)}` : "none";
      });
      note(where, "the focus mark on a choice, for a person to judge", ring);
    }

    await page.getByRole("button", { name: "Start", exact: true }).click();
    await page.waitForSelector(".conv-captions");
    await page.locator(".conv-modes").waitFor();

    // ---- private
    const created = JSON.stringify(server.created);
    record(where, "the request that starts the conversation says nothing about the situation", server.created.length === 1 && !SITUATION_WORDS.test(created) && JSON.stringify(Object.keys(server.created[0]).sort()) === '["mode","owner_role","settings"]', created);
    record(where, "the device keeps it for this conversation, as two ids", (await stored(page, "tm_conv_situations")) === '[["c1","healthcare"]]', String(await stored(page, "tm_conv_situations")));
    const last = await stored(page, "tm_conv_last_setup");
    record(where, "the remembered setup does not hold it", typeof last === "string" && !SITUATION_WORDS.test(last), String(last));

    // ---- health: opens ready to read captions
    record(where, "it opens on Captions", await modeChosen(page, "Captions"));
    const startListening = page.getByRole("button", { name: "Start listening" });
    record(where, "Start listening is offered, and the microphone has not started", (await startListening.isVisible().catch(() => false)) && (await page.evaluate(() => window.__tmRecognition.started)) === 0);

    // the reminder about interpreters, whole although it was closed before on this device
    const notice = page.locator(".conv-interpreter");
    record(where, "the reminder about interpreters is whole, although it was closed before", (await notice.count()) === 1 && /does not replace one/i.test(await notice.innerText()), await notice.innerText().catch(() => "not there"));
    if (!(await whole(notice).catch(() => false))) note(where, "the whole reminder is below what the screen shows at first", "it is reached by scrolling the part under the captions");
    await scan(page, where, "Conversation, as it opens");
    await page.screenshot({ path: path.join(OUT, `S-open-${width}-${theme}.png`) });
    await notice.scrollIntoViewIfNeeded().catch(() => {});
    await notice.getByRole("button", { name: /close/i }).click();
    const line = page.locator(".conv-interpreter-line");
    record(where, "closed, it is the one line with the request still there", (await line.count()) === 1 && (await line.getByRole("button", { name: "Ask for an interpreter" }).count()) === 1 && (await notice.count()) === 0);

    // quick requests: the interpreter first
    // the requests are drawn once the person's phrases have loaded
    await page.locator(".conv-requests").waitFor({ timeout: 8000 });
    const toggle = page.locator(".conv-requests__toggle");
    if (await toggle.count()) await toggle.click();
    await page.locator(".conv-requests__item").first().waitFor({ timeout: 8000 });
    const labels = await page.locator(".conv-requests__label").allInnerTexts();
    record(where, "quick requests: Interpreter, Write it down, Say it again, Slower come first; all seven are there", labels.slice(0, 4).join("|") === "Interpreter|Write it down|Say it again|Slower" && labels.length === 7, labels.join("|"));
    const words = await page.locator(".conv-requests__words").first().innerText();
    record(where, "each request shows the words it says", words.trim() === "Say: I would like an interpreter, please.", words);
    await scan(page, where, "Quick requests open");
    if (await toggle.count()) await toggle.click();

    // captions still come first
    server.say(1, "Good morning. Do you have your appointment letter with you?");
    await page.getByText("Do you have your appointment letter with you?").first().waitFor();
    await page.waitForTimeout(300);
    const newest = page.locator('.conv-captions [role="log"] > .conv-caption .conv-text').last();
    const room = await newest.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const b = el.closest(".conv-captions").getBoundingClientRect();
      return { caption: [Math.round(r.top), Math.round(r.bottom)], box: [Math.round(b.top), Math.round(b.bottom)], font: getComputedStyle(el).fontSize };
    });
    await page.screenshot({ path: path.join(OUT, `S-caption-${width}-${theme}.png`) });
    record(where, "a caption that arrives is whole on the screen", await whole(newest), JSON.stringify(room));

    // ---- phrases: the situation's sentences first
    await choose(page, "Phrases");
    const first = page.getByRole("button", { name: `Say: ${HEALTH_FIRST}`, exact: true });
    await first.waitFor({ timeout: 8000 }).catch(() => {});
    const sets = (await page.locator(".sfm-tab").allInnerTexts()).map((s) => s.trim());
    record(where, "Phrases: the sets are Health care, Doctor, Pharmacy, then the person's own", sets.slice(0, 4).join("|") === "Health care|Doctor|Pharmacy|My phrases", sets.join("|"));
    record(where, "Phrases: Health care is the set shown", (await page.getByRole("button", { name: "Health care", exact: true }).getAttribute("aria-pressed")) === "true" && (await first.count()) === 1);
    const tiles = await page.locator(".sfm-tile").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
    record(where, "Phrases: every sentence is a button at least 44 px high", tiles.length === 6 && tiles.every((h) => h >= 44), JSON.stringify(tiles));
    record(where, "Phrases: nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "Phrases: no text is cut off", page);
    await scan(page, where, "Phrases");
    await page.screenshot({ path: path.join(OUT, `S-phrases-${width}-${theme}.png`) });
    await first.scrollIntoViewIfNeeded().catch(() => {});
    await first.click();
    await page.locator(".conv-caption").filter({ hasText: HEALTH_FIRST }).first().waitFor({ timeout: 8000 }).catch(() => {});
    const spoken = server.sent.filter((m) => m.type === "speak.confirm");
    record(where, "one tap says the sentence, as words the person chose, without an id", spoken.length === 1 && spoken[0].payload.text === HEALTH_FIRST && spoken[0].payload.modality === "quick_phrase" && !("phrase_id" in spoken[0].payload), JSON.stringify(spoken.map((m) => m.payload)));
    const everything = JSON.stringify(server.sent.map((m) => ({ ...m, payload: { ...m.payload, text: undefined } })));
    record(where, "nothing sent in the conversation names the situation", !/healthcare|situation/i.test(everything), everything.slice(0, 300));

    // ---- the sign tray: nothing is spoken by itself
    if (await page.locator(".conv-modes .ant-radio-button-wrapper").filter({ hasText: "Signs" }).count()) {
      await choose(page, "Signs");
      const tray = page.getByRole("region", { name: "Sign to speak" });
      await tray.waitFor({ timeout: 20000 });
      const sw = tray.getByRole("switch").first();
      const offNote = tray.locator(".tm-si-autospeak-off");
      record(where, "Signs: the switch for speaking by itself is off and cannot be turned on", (await sw.getAttribute("aria-checked")) === "false" && (await sw.isDisabled()));
      const said = (await offNote.innerText().catch(() => "")).replace(/\s+/g, " ");
      record(where, "Signs: the tray says why, in words", /^Health care: on this device nothing is spoken by itself in this conversation\. Tap Speak each time\. Your own setting stays as it is for other conversations\.$/.test(said), said);
      record(where, "Signs: the person's own setting is still on, for other conversations", (await stored(page, "tm_conv_sign_autospeak")) === "1");
      const noteBox = await offNote.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { on: r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1, font: parseFloat(getComputedStyle(el).fontSize) };
      }).catch(() => null);
      record(where, "Signs: the words are inside the screen, at 14 px or larger", Boolean(noteBox) && noteBox.on && noteBox.font >= 14, JSON.stringify(noteBox));
      const trayAxe = sift(await axe(page));
      record(where, "Signs: no axe-core WCAG A/AA violation", trayAxe.length === 0, axeText(trayAxe));
      await page.screenshot({ path: path.join(OUT, `S-signs-${width}-${theme}.png`) });
      record(where, "Signs: opening the tray spoke nothing", server.sent.filter((m) => m.type === "speak.confirm").length === 1);
      await choose(page, "Type");
    } else {
      note(where, "signing was not offered in this run, so the sign tray was not looked at", "the unit tests cover it (presets.test.jsx)");
    }

    // ---- kept: opened again from its address
    await goto(page, WEB, "/conversation/c1", ".conv-captions");
    await page.locator(".conv-modes").waitFor();
    await choose(page, "Phrases");
    await page.getByRole("button", { name: "Health care", exact: true }).waitFor({ timeout: 8000 }).catch(() => {});
    record(where, "opened again from its address, it is still a health-care conversation", (await page.getByRole("button", { name: "Health care", exact: true }).getAttribute("aria-pressed").catch(() => null)) === "true");
    record(where, "and the reminder about interpreters is whole again", (await page.locator(".conv-interpreter").count()) === 1);

    // ---- the end
    server.socket.send(JSON.stringify({ id: "end", type: "conversation.ended", conversation_id: "c1", payload: {} }));
    await page.waitForFunction(() => localStorage.getItem("tm_conv_situations") === null, null, { timeout: 8000 }).catch(() => {});
    record(where, "after the end the situation is not kept on the device", (await stored(page, "tm_conv_situations")) === null, String(await stored(page, "tm_conv_situations")));
    record(where, "the person's own setting for signs was never changed", (await stored(page, "tm_conv_sign_autospeak")) === "1");
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
    await page.screenshot({ path: path.join(OUT, `S-stopped-${width}-${theme}.png`) }).catch(() => {});
  } finally {
    await context.close();
  }
}

/** A situation that leaves speaking to the person: a restaurant. */
async function restaurant(browser, { width, height }) {
  const where = `restaurant ${width}`;
  const server = makeServer({ flags: ON, preferences: returningPerson(), phrases: PHRASES });
  const { context, page } = await openPerson(browser, { width, height, server, storage: { tm_interpreter_notice_dismissed: "1" } });
  try {
    await goto(page, WEB, "/conversation", ".conv-choice");
    await page.locator(".conv-situations").waitFor({ timeout: 20000 });
    await pick(page, "Restaurant");
    const about = (await page.locator(".conv-situation__about").innerText()).replace(/\s+/g, " ");
    record(where, "the page says it opens on the phrases, with an example", /It opens on your phrases\./.test(about) && /A table, please\./.test(about), about);
    record(where, "and claims nothing about speaking or the reminder", !/spoken by itself|shown whole/.test(about), about);
    await pick(page, "Nothing special");
    record(where, "'Nothing special' takes the choice back", /You can leave it out/.test(await page.locator(".conv-situation__about").innerText()));
    await pick(page, "Restaurant");
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await page.waitForSelector(".conv-captions");
    await page.locator(".conv-modes").waitFor();
    const table = page.getByRole("button", { name: "Say: A table, please.", exact: true });
    await table.waitFor({ timeout: 8000 }).catch(() => {});
    record(where, "it opens on Phrases, on the Restaurant set", (await modeChosen(page, "Phrases")) && (await page.getByRole("button", { name: "Restaurant", exact: true }).getAttribute("aria-pressed").catch(() => null)) === "true" && (await table.count()) === 1);
    if (!(await whole(page.locator(".conv-modes__row")).catch(() => false))) note(where, "the row of ways to take part is not whole on the screen as it opens on Phrases", "the part under the captions keeps the typing box in view; the row is reached by scrolling that part");
    record(where, "the reminder about interpreters is as the person left it: the one line", (await page.locator(".conv-interpreter").count()) === 0 && (await page.locator(".conv-interpreter-line").count()) === 1);
    record(where, "the typing box is there too: a ready sentence is one way, not the only one", (await page.getByRole("textbox", { name: "Type what you want to say" }).count()) === 1);
    await scan(page, where, "Restaurant conversation");
    record(where, "nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `S-restaurant-${width}.png`) });
    record(where, "starting spoke nothing", server.sent.filter((m) => m.type === "speak.confirm").length === 0);
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

/** Flag off: no question, and a situation kept on the device changes nothing. */
async function flagOff(browser, { width, height }) {
  const where = `flag off ${width}`;
  const server = makeServer({ flags: { ...FLAGS, workspace: true, phrase_board: true }, preferences: returningPerson(), phrases: PHRASES });
  const { context, page } = await openPerson(browser, {
    width, height, server,
    storage: { tm_interpreter_notice_dismissed: "1", tm_conv_situations: '[["c1","healthcare"]]' },
  });
  try {
    await goto(page, WEB, "/conversation", ".conv-choice");
    await page.waitForTimeout(1500);
    record(where, "the start page has no question about what it is for", (await page.locator(".conv-situations").count()) === 0 && !/What is it for/.test(await page.locator(".conv-root").innerText()));
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await page.waitForSelector(".conv-captions");
    await page.locator(".conv-modes").waitFor();
    record(where, "it opens on Type, as before", await modeChosen(page, "Type"));
    record(where, "the reminder about interpreters is the one line the person left", (await page.locator(".conv-interpreter").count()) === 0 && (await page.locator(".conv-interpreter-line").count()) === 1);
    // on a phone the quick requests are with the captions; while typing they are a set on the board
    await choose(page, "Captions");
    // the requests are drawn once the person's phrases have loaded
    await page.locator(".conv-requests").waitFor({ timeout: 8000 });
    const toggle = page.locator(".conv-requests__toggle");
    if (await toggle.count()) await toggle.click();
    await page.locator(".conv-requests__item").first().waitFor({ timeout: 8000 });
    const labels = await page.locator(".conv-requests__label").allInnerTexts();
    record(where, "the quick requests are in their usual order", labels.join("|") === REQUESTS.map(([label]) => label).join("|"), labels.join("|"));
    if (await toggle.count()) await toggle.click();
    await choose(page, "Phrases");
    await page.locator(".sfm-tab").first().waitFor({ timeout: 8000 });
    const sets = (await page.locator(".sfm-tab").allInnerTexts()).map((s) => s.trim());
    record(where, "the phrases have no Health care set", !sets.includes("Health care") && sets.length > 0, sets.join("|"));
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

const browser = await launch();
try {
  await Promise.all([
    health(browser, { width: 320, height: 568, theme: "light" }),
    health(browser, { width: 390, height: 844, theme: "light" }),
    health(browser, { width: 390, height: 844, theme: "dark" }),
    health(browser, { width: 390, height: 844, theme: "high-contrast" }),
    health(browser, { width: 1440, height: 900, theme: "light" }),
    restaurant(browser, { width: 320, height: 568 }),
    restaurant(browser, { width: 1440, height: 900 }),
    flagOff(browser, { width: 390, height: 844 }),
  ]);
} finally {
  await browser.close();
}
process.exit(finish());
