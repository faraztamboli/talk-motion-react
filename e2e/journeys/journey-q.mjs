/* eslint-env node */
// Journey Q: the Communication Pass (Deaf-first WP10, TM-PASS-001…003, flag `communication_pass`
// on): a card a person writes to show someone how to communicate with them.
//   write    /pass with no card: the form; everything optional; nothing about health; a save
//            shows the card and sends exactly what was chosen;
//   card     the card on the page; shown large on this screen without asking the server; copied
//            as text; saved as a picture (a real file, 1080 px wide, with dark text on white);
//   full     the largest card the rules allow, with long words and other scripts: nothing cut
//            off, nothing scrolling sideways, in the picture too;
//   kept     when the card cannot be loaded, the copy kept on this device is shown and the page
//            says so; it can be shown and copied, not changed;
//   talk     "Talk on their phone" starts a new conversation for two phones and opens it with its
//            code as a QR code;
//   off      without the flag the page is the not-found page.
// Signing out removing the kept card, another account's kept card, and the API's own rules are
// covered by unit and API tests, not here. The QR code is not read by a camera here.
// Usage: node journey-q.mjs <webUrl> <outDir>
import fs from "node:fs";
import path from "node:path";
import { FLAGS, axe, axeText, goto, launch, makeRecorder, makeServer, openPerson, recordText, returningPerson, settledBox, sideways } from "./lib.mjs";

const [WEB, OUT] = process.argv.slice(2);
const recorder = makeRecorder("Q", OUT);
const { record, note, finish } = recorder;
const ON = { ...FLAGS, communication_pass: true };

const CARD = {
  version: 1,
  name: "Dana",
  methods: ["typing", "captions"],
  requests: ["face_me", "write_it_down"],
  lines: ["Tap my shoulder to get my attention."],
};
const CARD_TEXT = [
  "How to communicate with me",
  "My name is Dana.",
  "",
  "How I communicate:",
  "- I type on my phone.",
  "- I read captions of what you say.",
  "",
  "What helps me:",
  "- Please face me when you speak.",
  "- Please write down what is important.",
  "",
  "Tap my shoulder to get my attention.",
].join("\n");
const CARD_LARGE = [
  "My name is Dana.",
  "",
  "I type on my phone.",
  "I read captions of what you say.",
  "",
  "Please face me when you speak.",
  "Please write down what is important.",
  "",
  "Tap my shoulder to get my attention.",
].join("\n");
// The largest card the rules allow: a 60-character name, every choice, six lines of 140
// characters, one of them a single word with no space, one in other scripts.
const FULL = {
  version: 1,
  name: "Alexandria Konstantinopoulou-Featherstonehaugh de la Fuente",
  methods: ["typing", "captions", "signing", "lip_reading", "writing", "speech", "interpreter"],
  requests: ["face_me", "speak_clearly", "slower", "one_at_a_time", "get_attention", "write_it_down", "quiet_place", "be_patient"],
  lines: [
    "W".repeat(140),
    "\u624b\u8a71\u3067\u8a71\u3057\u307e\u3059\u3002 \u0623\u0646\u0627 \u0623\u0633\u062a\u062e\u062f\u0645 \u0644\u063a\u0629 \u0627\u0644\u0625\u0634\u0627\u0631\u0629. \u042f \u0447\u0438\u0442\u0430\u044e \u0441\u0443\u0431\u0442\u0438\u0442\u0440\u044b. \ud83d\udc4b",
    "If I do not answer, I have not seen you: please come round to where I can see your face before you start to speak to me, thank you so much.",
    "At the counter I would rather read the amount on the screen than hear it; please turn the screen towards me when you are ready to show me.",
    "In a group, it helps a great deal if one person speaks at a time and says my name first, so that I know where to look before they begin.",
    "My phone can speak for me. When you hear a voice from it, those are my words, typed by me just now, and I am waiting for your answer to them.",
  ],
};

const quiet = (context) => context.addInitScript(() => {
  window.__tmSpoken = 0;
  if (window.speechSynthesis) window.speechSynthesis.speak = () => { window.__tmSpoken += 1; };
});
const sizes = (locator) => locator.evaluateAll((els) => els.map((el) => {
  const r = el.getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height), font: parseFloat(getComputedStyle(el).fontSize) };
}));
const card = (page) => page.getByRole("article", { name: "How to communicate with me" });
const status = (page) => page.locator(".tm-pass-page__status");
const toTop = async (page) => {
  await page.evaluate(() => {
    scrollTo({ top: 0, behavior: "instant" });
    document.querySelectorAll("*").forEach((el) => { if (el.scrollTop > 0) el.scrollTo({ top: 0, behavior: "instant" }); });
  });
  await page.waitForTimeout(400);
};

/** A PNG file's width and height (its IHDR), or null when it is not a PNG. */
function pngSize(file) {
  const b = fs.readFileSync(file);
  const png = b.length > 24 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return png ? { width: b.readUInt32BE(16), height: b.readUInt32BE(20), bytes: b.length } : null;
}

/** How the picture looks, measured in the browser: share of dark pixels, and whether its edge rows are paper. */
const inkOf = (page, file) => page.evaluate(async (data) => {
  const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const px = ctx.getImageData(0, 0, image.width, image.height).data;
  let dark = 0;
  let rightmost = 0;
  let lowest = 0;
  // inside the frame (it is drawn 24 px in, 6 px thick): where the words are
  for (let y = 40; y < image.height - 40; y += 1) {
    for (let x = 40; x < image.width - 40; x += 1) {
      const i = (y * image.width + x) * 4;
      if (px[i] + px[i + 1] + px[i + 2] < 300) {
        dark += 1;
        if (x > rightmost) rightmost = x;
        if (y > lowest) lowest = y;
      }
    }
  }
  const corner = [px[0], px[1], px[2]];
  return { share: dark / ((image.width - 80) * (image.height - 80)), rightmost, lowest, corner, width: image.width, height: image.height };
}, fs.readFileSync(file).toString("base64"));

async function download(page, where, name) {
  const [file] = await Promise.all([
    page.waitForEvent("download", { timeout: 15000 }),
    page.getByRole("button", { name: "Save as a picture" }).click(),
  ]);
  const to = path.join(OUT, `Q-picture-${name}-${where}.png`);
  await file.saveAs(to);
  return { to, suggested: file.suggestedFilename() };
}

// ---------------------------------------------------------------- write it, then use it
async function writeAndUse(browser, [width, height]) {
  const where = `${width}x${height}`;
  const phone = Math.min(width, height) < 768;
  const server = makeServer({ flags: ON, preferences: returningPerson() });
  const { context, page } = await openPerson(browser, { width, height, phone, server });
  await quiet(context);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  try {
    await goto(page, WEB, "/pass", ".tm-pass-page h1");
    const name = page.getByRole("textbox", { name: "Your name, if you want it on the card" });
    await name.waitFor({ timeout: 15000 });
    await page.waitForTimeout(400);

    // ---- the form
    record(where, "with no card the page opens on the form", (await card(page).count()) === 0 && (await name.isVisible()));
    const words = (await page.locator(".tm-pass-page").innerText()).toLowerCase();
    record(where, "the form says the card is for other people to read and that everything is optional", /for showing to other people/.test(words) && /everything is optional/.test(words));
    const asks = ["allerg", "diagnos", "medical", "medication", "hearing loss", "deaf", "disab", "emergency contact", "date of birth", "address"].filter((w) => words.replace("nothing here asks about your health or your hearing", "").includes(w));
    record(where, "no question about health, hearing or identity is on the form", asks.length === 0, asks.join(", "));
    const how = page.getByRole("group", { name: "How I communicate" });
    const helps = page.getByRole("group", { name: "What helps me" });
    record(where, "seven ways to communicate and eight things that help, as checkboxes with their sentence", (await how.getByRole("checkbox").count()) === 7 && (await helps.getByRole("checkbox").count()) === 8);
    const boxes = await sizes(page.locator(".tm-pass-form__group .ant-checkbox-wrapper"));
    record(where, "each choice is at least 44 px high and not wider than the screen", boxes.every((b) => b.h >= 44 && b.w <= width), JSON.stringify(boxes.filter((b) => b.h < 44 || b.w > width).slice(0, 3)));
    record(where, "Save is not offered for an empty card", await page.getByRole("button", { name: "Save my card" }).isDisabled());
    record(where, "the form: nothing scrolls sideways", (await sideways(page)) <= 1);
    let scan = await axe(page);
    record(where, "the form: no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
    await recordText(recorder, where, "the form: no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `Q-form-${where}.png`), fullPage: true });

    // ---- fill it in and save
    await name.fill("Dana");
    await page.getByRole("checkbox", { name: "I type on my phone." }).check();
    await page.getByRole("checkbox", { name: "I read captions of what you say." }).check();
    await page.getByRole("checkbox", { name: "Please face me when you speak." }).check();
    await page.getByRole("checkbox", { name: "Please write down what is important." }).check();
    await page.getByRole("textbox", { name: "Line 1" }).fill("  Tap my shoulder to get my attention.  ");
    await page.getByRole("button", { name: "Add a line" }).click();
    await page.waitForTimeout(200);
    record(where, "Add a line gives a second box and puts the cursor in it", await page.getByRole("textbox", { name: "Line 2" }).evaluate((el) => el === document.activeElement));
    await page.getByRole("button", { name: "Save my card" }).click();
    await card(page).waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);
    const put = server.passCalls.filter(([m]) => m === "PUT");
    record(where, "saving sends exactly the card that was written, once", put.length === 1 && JSON.stringify(put[0][1]) === JSON.stringify(CARD), JSON.stringify(put.map((c) => c[1])));
    record(where, "the page says the card is saved, in words", (await status(page).innerText()).trim() === "Your card is saved.", await status(page).innerText());
    record(where, "after saving, the focus is on the page's heading", await page.locator(".tm-pass-page h1").evaluate((el) => el === document.activeElement));

    // ---- the card on the page
    const items = (await card(page).getByRole("listitem").allInnerTexts()).map((s) => s.trim());
    record(where, "the card shows the chosen sentences, the name and the person's own line", items.join("|") === "I type on my phone.|I read captions of what you say.|Please face me when you speak.|Please write down what is important." && (await card(page).getByText("My name is Dana.").isVisible()) && (await card(page).getByText("Tap my shoulder to get my attention.").isVisible()), items.join("|"));
    const letters = await sizes(card(page).locator("li, .tm-pass-card__line"));
    record(where, "the card's sentences are in letters of 20 px or more", letters.every((x) => x.font >= 20), JSON.stringify(letters.map((x) => x.font)));
    const buttons = await sizes(page.locator(".tm-pass-page .ant-btn"));
    record(where, "every button is at least 48 px high and not wider than the screen", buttons.every((b) => b.h >= 48 && b.w <= width), JSON.stringify(buttons.filter((b) => b.h < 48 || b.w > width)));
    record(where, "the card: nothing scrolls sideways", (await sideways(page)) <= 1);
    await toTop(page);
    scan = await axe(page);
    record(where, "the card: no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
    await recordText(recorder, where, "the card: no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `Q-card-${where}.png`), fullPage: true });

    // ---- large on this screen
    const before = server.passCalls.length;
    const asked = [];
    const onRequest = (r) => asked.push(r.url());
    page.on("request", onRequest);
    const showButton = page.getByRole("button", { name: "Show it large" });
    await showButton.click();
    const large = page.getByRole("dialog", { name: "Communication Pass" });
    await large.locator(".tm-show__words").waitFor({ timeout: 8000 });
    await page.waitForTimeout(500);
    const shown = await large.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const stage = el.querySelector(".tm-show__stage");
      const w = el.querySelector(".tm-show__words");
      return {
        covers: r.left <= 0 && r.top <= 0 && r.right >= innerWidth && r.bottom >= innerHeight,
        text: w.textContent,
        font: parseFloat(getComputedStyle(w).fontSize),
        fits: w.offsetHeight <= stage.clientHeight + 1 && w.scrollWidth <= w.clientWidth + 1,
      };
    });
    record(where, "Show it large covers the whole screen with the card's sentences", shown.covers && shown.text === CARD_LARGE, JSON.stringify(shown.text));
    record(where, "the words are 24 px or more and all on the screen", shown.font >= 24 && shown.fits, JSON.stringify({ font: shown.font, fits: shown.fits }));
    note(where, "size of the card's words when shown large", `${shown.font} px`);
    record(where, "there is no way to rewrite the card there", (await large.getByRole("button", { name: "Change the words" }).count()) === 0 && (await large.getByRole("textbox").count()) === 0);
    scan = await axe(page);
    record(where, "shown large: no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
    await page.screenshot({ path: path.join(OUT, `Q-large-${where}.png`) });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    page.off("request", onRequest);
    const network = asked.filter((u) => !u.startsWith("data:") && !u.startsWith("blob:"));
    const toServer = network.filter((u) => /\/api\/v1\/|\/ws\//.test(u));
    record(where, "showing it asked the server for nothing and nothing was spoken", toServer.length === 0 && server.passCalls.length === before && (await page.evaluate(() => window.__tmSpoken)) === 0, toServer.slice(0, 3).join(" | "));
    const other = network.filter((u) => !toServer.includes(u));
    if (other.length) note(where, "other requests while the card was shown large (none carries anything of the card)", other.map((u) => u.split("?")[0]).join(" | "));
    record(where, "no request made meanwhile carries a word of the card", !network.some((u) => /Dana|shoulder|type%20on|typing/i.test(decodeURIComponent(u))));
    record(where, "Escape goes back, with the focus on Show it large", (await large.count()) === 0 && (await showButton.evaluate((el) => el === document.activeElement)));

    // ---- as text
    await page.getByRole("button", { name: "Copy as text" }).click();
    await page.waitForTimeout(400);
    // Windows puts its own line ends on the clipboard; the words and the lines are what count.
    const copied = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n");
    record(where, "Copy as text puts the card on the clipboard, with headings", copied === CARD_TEXT, JSON.stringify(copied));
    record(where, "and says so in words", /^Copied\./.test((await status(page).innerText()).trim()), await status(page).innerText());

    // ---- as a picture
    const saved = await download(page, where, "card");
    await page.waitForTimeout(300);
    const size = pngSize(saved.to);
    record(where, "Save as a picture gives a PNG file named communication-pass.png, 1080 px wide", Boolean(size) && size.width === 1080 && saved.suggested === "communication-pass.png", JSON.stringify({ size, name: saved.suggested }));
    const ink = await inkOf(page, saved.to);
    record(where, "the picture is dark words on white, inside its frame", ink.corner.every((c) => c >= 250) && ink.share > 0.01 && ink.share < 0.3 && ink.rightmost <= ink.width - 80 && ink.lowest <= ink.height - 60, JSON.stringify(ink));
    record(where, "and the page says what happened, without saying it was saved (the page cannot know: R51-W2)", /was made and given to your browser/.test(await status(page).innerText()) && !/was saved/.test(await status(page).innerText()), await status(page).innerText());
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("tm_pass_cache") || "null"));
    record(where, "the card is kept on this device for when the connection is gone", kept?.v === 1 && kept.card?.name === "Dana");

    // ---- change it: the form starts from the card; Cancel changes nothing
    await page.getByRole("button", { name: "Change my card" }).click();
    await name.waitFor({ timeout: 5000 });
    record(where, "Change my card opens the form with what is on the card", (await name.inputValue()) === "Dana" && (await page.getByRole("checkbox", { name: "I type on my phone." }).isChecked()) && !(await page.getByRole("checkbox", { name: "I use sign language." }).isChecked()));
    await name.fill("Somebody else");
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.waitForTimeout(300);
    record(where, "Cancel leaves the card as it was and sends nothing", (await card(page).getByText("My name is Dana.").isVisible()) && server.passCalls.filter(([m]) => m === "PUT").length === 1);

    // ---- delete: asks first
    const del = page.getByRole("button", { name: "Delete my card" });
    await del.scrollIntoViewIfNeeded();
    await del.click();
    await page.waitForTimeout(250);
    record(where, "Delete asks first and has deleted nothing yet", (await page.getByRole("button", { name: "Yes, delete it" }).isVisible()) && server.passCalls.every(([m]) => m !== "DELETE"));
    scan = await axe(page);
    record(where, "the question: no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
    await page.getByRole("button", { name: "Yes, delete it" }).click();
    await name.waitFor({ timeout: 8000 });
    await page.waitForTimeout(300);
    record(where, "Yes deletes the card from the account and from this device, and the page says so", server.pass === null && (await page.evaluate(() => localStorage.getItem("tm_pass_cache"))) === null && /Your card is deleted/.test(await status(page).innerText()), await status(page).innerText());
  } catch (ex) {
    record(where, "the pass can be written and used", false, ex.message.split("\n")[0]);
    await page.screenshot({ path: path.join(OUT, `Q-error-write-${where}.png`), fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- the largest card
async function fullCard(browser, [width, height]) {
  const where = `full ${width}x${height}`;
  const phone = Math.min(width, height) < 768;
  const server = makeServer({ flags: ON, preferences: returningPerson(), pass: FULL });
  const { context, page } = await openPerson(browser, { width, height, phone, server });
  await quiet(context);
  try {
    await goto(page, WEB, "/pass", ".tm-pass-page h1");
    await card(page).waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    record(where, "the largest card: 15 chosen sentences and six lines are all there", (await card(page).getByRole("listitem").count()) === 15 && (await card(page).locator(".tm-pass-card__line").count()) === 6);
    record(where, "nothing scrolls sideways, also with a 140-letter word", (await sideways(page)) <= 1, String(await sideways(page)));
    const wide = await card(page).evaluate((el) => ({ inner: el.scrollWidth - el.clientWidth, w: Math.round(el.getBoundingClientRect().width) }));
    record(where, "the card is not wider than the screen and nothing inside it overflows", wide.inner <= 1 && wide.w <= width, JSON.stringify(wide));
    await recordText(recorder, where, "no text is cut off", page);
    const scan = await axe(page);
    record(where, "no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
    await page.screenshot({ path: path.join(OUT, `Q-full-${width}x${height}.png`), fullPage: true });

    await page.getByRole("button", { name: "Show it large" }).click();
    const large = page.getByRole("dialog", { name: "Communication Pass" });
    await large.locator(".tm-show__words").waitFor({ timeout: 8000 });
    await page.waitForTimeout(600);
    const shown = await large.evaluate((el) => {
      const stage = el.querySelector(".tm-show__stage");
      const w = el.querySelector(".tm-show__words");
      return { font: parseFloat(getComputedStyle(w).fontSize), inner: stage.scrollWidth - stage.clientWidth, more: stage.scrollHeight - stage.clientHeight, lines: w.textContent.split("\n").filter(Boolean).length };
    });
    record(where, "shown large: every sentence, never under 24 px, nothing off the side", shown.lines === 22 && shown.font >= 24 && shown.inner <= 1, JSON.stringify(shown));
    if (shown.more > 1) {
      await large.locator(".tm-show__stage").evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: "instant" }));
      await page.waitForTimeout(200);
      const end = await large.evaluate((el) => {
        const stage = el.querySelector(".tm-show__stage").getBoundingClientRect();
        const w = el.querySelector(".tm-show__words").getBoundingClientRect();
        return w.bottom <= stage.bottom + 1;
      });
      record(where, "a card longer than the screen scrolls to its last line", end);
      note(where, "the largest card does not fit one screen when shown large", `at 24 px it is ${shown.more} px longer than the screen and scrolls; a card with fewer sentences is shown larger and whole`);
    }
    await page.screenshot({ path: path.join(OUT, `Q-full-large-${width}x${height}.png`) });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);

    const saved = await download(page, `${width}x${height}`, "full");
    const size = pngSize(saved.to);
    const ink = await inkOf(page, saved.to);
    record(where, "the picture of the largest card: 1080 px wide, every word inside the frame", Boolean(size) && size.width === 1080 && size.height > 1500 && ink.rightmost <= ink.width - 80 && ink.lowest <= ink.height - 60 && ink.share > 0.02, JSON.stringify({ size, ink }));
    note(where, "size of the picture of the largest card", `${size.width} x ${size.height} px, ${Math.round(size.bytes / 1024)} KB`);
  } catch (ex) {
    record(where, "the largest card can be shown", false, ex.message.split("\n")[0]);
    await page.screenshot({ path: path.join(OUT, `Q-error-full-${width}x${height}.png`), fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- the copy kept on the device
async function keptCopy(browser, [width, height]) {
  const where = `kept ${width}x${height}`;
  const server = makeServer({ flags: ON, preferences: returningPerson(), pass: CARD });
  const { context, page } = await openPerson(browser, { width, height, server });
  await quiet(context);
  try {
    await goto(page, WEB, "/pass", ".tm-pass-page h1");
    await card(page).waitFor({ timeout: 15000 });
    await page.waitForTimeout(300);
    // The card cannot be loaded any more. (The page itself is loaded again from the build: the
    // app keeps no offline copy of its pages.)
    server.passDown = true;
    await page.reload({ waitUntil: "domcontentloaded" });
    await card(page).waitFor({ timeout: 15000 });
    await page.waitForTimeout(400);
    record(where, "when the card cannot be loaded, the kept card is shown and the page says which it is", (await page.getByText("This is the card kept on this device. It could not be loaded just now.").isVisible()) && (await card(page).getByText("My name is Dana.").isVisible()));
    record(where, "it can be shown and copied; it cannot be changed, deleted or used to start a conversation", (await page.getByRole("button", { name: "Show it large" }).isVisible()) && (await page.getByRole("button", { name: "Copy as text" }).isVisible()) && (await page.getByRole("button", { name: "Change my card" }).count()) === 0 && (await page.getByRole("button", { name: "Delete my card" }).count()) === 0 && (await page.getByRole("button", { name: "Start a conversation and show the code" }).count()) === 0);
    await page.getByRole("button", { name: "Show it large" }).click();
    const large = page.getByRole("dialog", { name: "Communication Pass" });
    await large.locator(".tm-show__words").waitFor({ timeout: 8000 });
    record(where, "the kept card opens large", (await large.locator(".tm-show__words").evaluate((el) => el.textContent)) === CARD_LARGE);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    const scan = await axe(page);
    record(where, "no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
    await page.screenshot({ path: path.join(OUT, `Q-kept-${width}x${height}.png`), fullPage: true });
    server.passDown = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByRole("button", { name: "Change my card" }).waitFor({ timeout: 8000 });
    record(where, "Try again loads the card, and the notice goes", (await page.getByText("kept on this device", { exact: false }).count()) === 0);
    note(where, "what was not simulated", "the whole connection gone before the page is opened: the app keeps no offline copy of its pages, so /pass must already be open");
  } catch (ex) {
    record(where, "the kept card is shown", false, ex.message.split("\n")[0]);
    await page.screenshot({ path: path.join(OUT, `Q-error-kept-${width}x${height}.png`), fullPage: true }).catch(() => {});
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- talk on their phone
async function talk(browser, [width, height]) {
  const where = `talk ${width}x${height}`;
  const phone = Math.min(width, height) < 768;
  const server = makeServer({ flags: ON, preferences: returningPerson(), pass: CARD });
  const { context, page } = await openPerson(browser, { width, height, phone, server });
  await quiet(context);
  try {
    await goto(page, WEB, "/pass", ".tm-pass-page h1");
    await card(page).waitFor({ timeout: 15000 });
    const start = page.getByRole("button", { name: "Start a conversation and show the code" });
    await start.scrollIntoViewIfNeeded();
    record(where, "the page says the other person sees that conversation only", await page.getByText("They see that conversation only", { exact: false }).isVisible());
    await start.click();
    await page.waitForURL(/\/conversation\/c1$/, { timeout: 15000 });
    const dialog = page.getByRole("dialog");
    await dialog.locator(".conv-code").waitFor({ timeout: 15000 });
    await page.waitForTimeout(700);
    record(where, "it starts one new conversation for two phones, with nothing of the card in it", server.created.length === 1 && server.created[0].mode === "two_device" && server.created[0].owner_role === "primary" && !/Dana|shoulder/.test(JSON.stringify(server.created)), JSON.stringify(server.created));
    const qr = dialog.getByRole("img", { name: /^QR code for the link / });
    const box = await settledBox(qr); // the dialog opens with an animation: measured once it is still (R57-T2)
    const label = await qr.getAttribute("aria-label");
    record(where, "the conversation opens with its code as a QR code that has a name", Boolean(box) && /\/c\/ABC234$/.test(label), label);
    record(where, "the QR code is at least 160 px, square and whole on the screen", Boolean(box) && box.width >= 160 && Math.abs(box.width - box.height) <= 2 && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height, JSON.stringify(box));
    const colours = await qr.locator("svg").evaluate((svg) => {
      const fills = [...svg.querySelectorAll("path")].map((p) => p.getAttribute("fill"));
      return { fills, paths: fills.length, modules: (svg.getAttribute("viewBox") || "").split(" ").slice(2).join("x") };
    });
    record(where, "it is black on white in every theme (what a camera reads)", colours.fills.includes("#000000") && colours.fills.includes("#ffffff"), JSON.stringify(colours));
    record(where, "the code and the link are also there in words", (await dialog.locator(".conv-code").innerText()).trim() === "ABC234" && (await dialog.getByText("/c/ABC234", { exact: false }).first().isVisible()));
    record(where, "the dialog: nothing scrolls sideways", (await sideways(page)) <= 1);
    const scan = await axe(page);
    record(where, "the dialog: no axe-core WCAG A/AA violation", scan.length === 0, axeText(scan));
    await page.screenshot({ path: path.join(OUT, `Q-talk-${width}x${height}.png`) });
    note(where, "what was not checked", "the QR code was not read by a phone camera, and no second phone joined: both need real devices");
  } catch (ex) {
    record(where, "Talk on their phone opens a conversation with its code", false, ex.message.split("\n")[0]);
    await page.screenshot({ path: path.join(OUT, `Q-error-talk-${width}x${height}.png`) }).catch(() => {});
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- dark theme, and the flag off
async function darkAndOff(browser) {
  {
    const where = "dark 390x844";
    const server = makeServer({ flags: ON, preferences: returningPerson({ theme: "dark" }), pass: CARD });
    const { context, page } = await openPerson(browser, { width: 390, height: 844, server, theme: "dark" });
    try {
      await goto(page, WEB, "/pass", ".tm-pass-page h1");
      await card(page).waitFor({ timeout: 15000 });
      await page.waitForTimeout(600);
      const theme = await page.evaluate(() => document.documentElement.dataset.theme);
      const scan = await axe(page);
      record(where, "the card in the dark theme: no axe-core WCAG A/AA violation", theme === "dark" && scan.length === 0, `${theme}; ${axeText(scan)}`);
      await page.screenshot({ path: path.join(OUT, "Q-card-dark.png"), fullPage: true });
      const saved = await download(page, "dark", "card");
      const ink = await inkOf(page, saved.to);
      record(where, "the picture is still dark words on white", ink.corner.every((c) => c >= 250) && ink.share > 0.01 && ink.share < 0.3, JSON.stringify(ink));
    } catch (ex) {
      record(where, "the card opens in the dark theme", false, ex.message.split("\n")[0]);
    } finally {
      await context.close();
    }
  }
  {
    const where = "flag off";
    const server = makeServer({ flags: FLAGS, preferences: returningPerson(), pass: CARD });
    const { context, page } = await openPerson(browser, { width: 390, height: 844, server });
    try {
      await page.goto(`${WEB}/pass`, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForTimeout(3000);
      const text = await page.locator("body").innerText();
      record(where, "without the flag /pass is not offered, asks for no card and nothing breaks", (await card(page).count()) === 0 && (await page.locator(".tm-pass-page").count()) === 0 && server.passCalls.length === 0 && !/Something went wrong/i.test(text), text.slice(0, 100).replace(/\s+/g, " "));
      await page.goto(`${WEB}/communicate`, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForTimeout(2000);
      record(where, "and it is not listed under Communicate", (await page.getByText("Communication Pass", { exact: false }).count()) === 0);
      note(where, "signed out with the flag on was not run in this build", "a visitor has no account, so only the build's own default applies: it needs a build made with VITE_FLAG_COMMUNICATION_PASS=true; the unit tests cover what the page says then");
    } catch (ex) {
      record(where, "the page answers with the flag off", false, ex.message.split("\n")[0]);
    } finally {
      await context.close();
    }
  }
  {
    const where = "listed";
    const server = makeServer({ flags: ON, preferences: returningPerson(), pass: CARD });
    const { context, page } = await openPerson(browser, { width: 390, height: 844, server });
    try {
      await goto(page, WEB, "/communicate", "h1");
      await page.waitForTimeout(1500);
      const link = page.getByRole("link", { name: /Communication Pass/ }).first();
      record(where, "with the flag it is listed under Communicate and opens /pass", (await link.count()) > 0 && /\/pass$/.test((await link.getAttribute("href")) || ""), (await link.count()) ? await link.getAttribute("href") : "no link");
    } catch (ex) {
      record(where, "Communicate lists the pass", false, ex.message.split("\n")[0]);
    } finally {
      await context.close();
    }
  }
}

const browser = await launch();
try {
  await Promise.all([[320, 568], [390, 844]].map((size) => writeAndUse(browser, size)));
  await Promise.all([[844, 390], [1440, 900]].map((size) => writeAndUse(browser, size)));
  await Promise.all([[320, 568], [390, 844], [1440, 900]].map((size) => fullCard(browser, size)));
  await Promise.all([[390, 844], [1440, 900]].map((size) => keptCopy(browser, size)));
  await Promise.all([[320, 568], [390, 844], [844, 390], [1440, 900]].map((size) => talk(browser, size)));
  await darkAndOff(browser);
} finally {
  await browser.close();
}
process.exit(finish());
