/* eslint-env node */
// Journey F: understand a document (Deaf-first WP14, flag document_check on).
//   notice   before anything is chosen the page says who the document is sent to, by the name
//            the server gives; when the server cannot be asked, nothing can be chosen or sent;
//   pages    a real PDF of two pages is opened by the real pdf.js in this browser and becomes two
//            pictures on the device, with a photo as a third; choosing them sends nothing;
//   send     each page is sent to be read, in order, as a JPEG that fits the limit, then one text
//            with both pages is sent to be explained; one photo alone is sent as a photo;
//   result   the explanation with the original: side by side on a wide screen, one at a time on
//            a narrow one; what the server names as not in the document is marked "Check the
//            original" in words beside the part it is in; an answer to a question is marked the
//            same way; the saved text carries the marks;
//   limits   more pages than the server takes, a file that is not a PDF, a file that is neither;
//   scans    a PDF whose page is a JPEG 2000 picture is drawn by pdf.js 6 with its decoder, which
//            comes from this site and from nowhere else; when that file cannot be had the
//            plain-JavaScript one draws the same page; a browser too old for pdf.js 6 is
//            offered photos only and told why; the build holds the two decoders and their
//            licences and nothing of pdf.js's script sandbox;
//   off      with the flag off the page is the one from before.
// The server here is a stand-in (lib.mjs): it decides nothing about what is in a document. It
// answers with marks that this journey gave it, so that the page's handling of them is seen.
// Whether a detail is in a document is the API's check (server/api/tests/test_document_check.py).
// Not covered: the real API and a real language service, whether a real letter is read rightly,
// a real phone and its camera, a screen reader, and whether the sentences are the ones people
// want (Deaf and hard of hearing reviewers).
// Usage: node journey-f.mjs <webUrl> <outDir> [<the build's folder>]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FLAGS, axe, axeText, goto, launch, makePdf, makePdfWithoutItsFont, makeRecorder, makeScanPdf, makeServer, openPerson, recordText, returningPerson, sideways, tabTo } from "./lib.mjs";

const [WEB, OUT, DIST] = process.argv.slice(2);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const recorder = makeRecorder("F", OUT);
const { record, note, finish } = recorder;

const ON = { ...FLAGS, document_check: true };
const THEME_PREFS = { light: {}, dark: { theme: "dark" }, "high-contrast": { contrast: "high" } };
const Q = (s) => `\u201c${s}\u201d`;

const COMPARED_KINDS = ["date", "time", "amount", "number"];
const INFO = {
  available: true,
  provider: "OpenAI",
  outside: true,
  max_pages: 6,
  max_page_bytes: 921600,
  max_chars: 20000,
  checks: COMPARED_KINDS,
  check: { version: 3, compared: COMPARED_KINDS, compared_with: "document_text" },
};
// The page's sentences about the comparison (src/features/explain/understand.js).
const NOTE = "What was compared with your document";
const LIMITS = "Only those details were compared. Days of the week, words like \u201ctomorrow\u201d, time zones, percentages, lengths of time and doses are not compared. The check does not look at names, addresses, numbers written as words, short numbers or what the words mean. It does not show that the explanation is right, or that nothing is missing.";
const YOURSELF = "Compare each date, time, amount of money and number with the original yourself.";
// What no sentence about a comparison may say (REVIEW-R65, R65-W1).
const OVERCLAIM = /\bevery\b|(?<!Not )Checked:|was checked|verified|confirmed|\bcorrect\b|accurate/i;
const PAGE_1 = ["City Water", "Account 12345678", "Your balance of $42.10", "is due December 5, 2026."];
const PAGE_2 = ["Pay before 5 pm.", "Questions: (555) 123-4567"];
const READ = [
  "City Water\nAccount 12345678\nYour balance of $42.10 is due December 5, 2026.",
  "Pay before 5 pm.\nQuestions: (555) 123-4567",
];
const JOINED = `[Page 1]\n${READ[0]}\n\n[Page 2]\n${READ[1]}`;
const EXPLAINED = {
  title: "Bill from City Water",
  summary: "You owe $42.10 for water. Pay it by December 9, 2026.",
  actions: [
    { what: "Pay $42.10", when: "by December 5, 2026, before 6 pm" },
    { what: "Call (555) 123-4567 if you have questions", when: null },
  ],
  key_facts: ["Account 12345678", "Amount due: $42.10", "A late fee of 5% is added after 14 days"],
  hard_words: [{ word: "balance", meaning: "the money you still owe" }],
  important: true,
  unreadable: null,
  model: "stand-in",
};
// What the stand-in names as not in the document: a date in the summary, a time in the first
// thing to do. A photo alone is answered with nothing named.
const NAMED = [
  { part: "summary", index: null, kind: "date", value: "December 9, 2026" },
  { part: "action", index: 0, kind: "time", value: "6 pm" },
];
// What it names as recognised and not compared: two details in the third key fact.
const UNSURE = [
  { part: "key_fact", index: 2, kind: "percentage", value: "5%", reason: "kind_not_compared" },
  { part: "key_fact", index: 2, kind: "length_of_time", value: "14 days", reason: "kind_not_compared" },
];
const UNSURE_SENTENCE = `Not checked: ${Q("5%")} (percentage; this kind of detail is not compared), ${Q("14 days")} (length of time; this kind of detail is not compared). Look for them in the original.`;
/** Something the stand-in waits for before it answers, so the page is seen while it waits. */
const hold = () => {
  let open;
  const promise = new Promise((resolve) => {
    open = resolve;
  });
  return { promise, open };
};
// `firstRead`: the first page is not answered until it opens. `text`: the same for pasted text.
// `outcome`: how far the stand-in says its comparison went, { check_state, check_reason }; the
// default is a comparison that ran to its end.
const documents = ({ firstRead = null, text = null, outcome = null } = {}) => ({
  info: INFO,
  read: async (n) => {
    if (n === 1 && firstRead) await firstRead.promise;
    return READ[n - 1] ? { text: READ[n - 1], unreadable: n === 2 ? "The bottom line is cut off." : null, model: "stand-in" } : { text: `Page ${n}.`, unreadable: null, model: "stand-in" };
  },
  explain: async (sent) => {
    if (!sent.image && text) await text.promise;
    // As the API answers: when the comparison did not run to its end, the lists are empty.
    if (outcome) return { ...EXPLAINED, text: sent.text ?? READ[0], checked: false, ...outcome, unsupported: [], not_checked: [] };
    return { ...EXPLAINED, text: sent.text ?? READ[0], checked: true, check_state: "compared", check_reason: null, unsupported: sent.image ? [] : NAMED, not_checked: sent.image ? [] : UNSURE };
  },
  ask: () =>
    outcome
      ? { answer: "Pay by December 9.", model: "stand-in", checked: false, ...outcome, unsupported: [], not_checked: [] }
      : { answer: "Pay by December 9.", model: "stand-in", checked: true, check_state: "compared", check_reason: null, unsupported: [{ kind: "date", value: "December 9" }], not_checked: [] },
});

// Words inside the summary can be tapped and are narrower than 24 px; WCAG 2.5.8 excepts a
// target inside a sentence and axe-core applies that to links only (as in journeys S, W, C, N).
// A control partly under the bar at the top at the moment of the scan is noted, not counted.
const sift = (violations, where, what) => violations
  .map((v) => {
    if (v.id !== "target-size") return v;
    const under = v.nodes.filter((n) => /partially obscured/.test(n.why));
    if (under.length) note(where, `${what}: a control partly under the top bar was not counted`, under.map((n) => n.target).join(", "));
    return { ...v, nodes: v.nodes.filter((n) => !/\.conv-word/.test(n.target) && !/partially obscured/.test(n.why)) };
  })
  .filter((v) => v.id !== "target-size" || v.nodes.length > 0);
const scan = async (page, where, what) => {
  const found = sift(await axe(page), where, what);
  record(where, `${what}: no axe-core WCAG A/AA violation`, found.length === 0, axeText(found));
};
const squash = (s) => String(s || "").replace(/\s+/g, " ").trim();
// A browser's form sends each line break as two characters (CR LF): that is what a server gets.
const lines = (s) => String(s ?? "").replace(/\r\n/g, "\n");
// What is going on is said in the part of the page that was used: "pages" or "text".
const status = async (page, part = "pages") => squash(await page.locator(`.ud-status[data-part=${part}]`).innerText());
const statusIs = async (page, text, part = "pages", timeout = 30000) => {
  await page.waitForFunction(([want, where]) => (document.querySelector(`.ud-status[data-part=${where}]`)?.textContent || "").replace(/\s+/g, " ").trim() === want, [text, part], { timeout }).catch(() => {});
  return status(page, part);
};
/** Where the line of a part is, against the button of that part: how far above it, and whether it is inside the screen's width. */
const besideButton = async (page, part, button) => {
  await page.getByRole("button", { name: button }).scrollIntoViewIfNeeded();
  return page.evaluate(([where, name]) => {
    const line = document.querySelector(`.ud-status[data-part=${where}]`);
    const b = [...document.querySelectorAll(".ud-root button")].find((el) => el.innerText.trim() === name);
    if (!line || !b) return null;
    const l = line.getBoundingClientRect();
    const r = b.getBoundingClientRect();
    return { same: line.closest("section") === b.closest("section"), above: Math.round(r.top - l.bottom), height: Math.round(l.height), left: Math.round(l.left), right: Math.round(l.right), wide: innerWidth };
  }, [part, button]);
};
/** Is the line of a part inside the screen, and is it what is seen there (nothing lies over it)? */
const onScreen = async (page, part) => {
  // The browser brings a button that takes focus onto the screen, and that movement can be a
  // smooth one: the line is looked at once the page has stopped moving (the same place twice, a
  // quarter of a second apart).
  await page.waitForFunction(() => {
    const now = document.scrollingElement.scrollTop;
    const still = window.udLastTop === now;
    window.udLastTop = now;
    return still;
  }, null, { polling: 250, timeout: 8000 }).catch(() => {});
  return page.evaluate((where) => {
  const line = document.querySelector(`.ud-status[data-part=${where}]`);
  const r = line.getBoundingClientRect();
  const seen = [[r.left + 4, r.top + 3], [r.left + r.width / 2, r.top + r.height / 2], [r.left + 4, r.bottom - 3]].map(([x, y]) => document.elementFromPoint(x, y));
  const s = document.scrollingElement;
  const bar = document.querySelector(".tm-tabbar")?.getBoundingClientRect();
  return { scroll: [Math.round(s.scrollTop), s.scrollHeight, s.clientHeight], bar: bar ? Math.round(bar.top) : null, rootBottom: Math.round(document.querySelector(".ud-root").getBoundingClientRect().bottom), top: Math.round(r.top), bottom: Math.round(r.bottom), high: innerHeight, inside: r.top >= 0 && r.bottom <= innerHeight && r.height > 0, uncovered: seen.every((el) => el && (el === line || line.contains(el) || el.contains(line) && el.closest(".ud-section"))), over: seen.map((el) => el?.className || el?.tagName).join(" | ") };
  }, part);
};
const nearButton = (at) => Boolean(at) && at.same && at.above >= 0 && at.above <= 120 && at.height > 0 && at.left >= 0 && at.right <= at.wide + 1;
const kinds = (server) => server.documentCalls.map((c) => c[0]).join(" ");
/** Everything a finger presses on the page that is smaller than 44 px or outside the screen. */
const targets = (page) => page.locator(".ud-root button:not(.conv-word), .ud-root a, .ud-root textarea, .ud-root input:not([type=file])").evaluateAll((els) => els
  .filter((el) => el.checkVisibility())
  .map((el) => {
    const r = el.getBoundingClientRect();
    return { name: (el.innerText || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 30), h: Math.round(r.height), w: Math.round(r.width), on: r.left >= -1 && r.right <= innerWidth + 1 };
  })
  .filter((b) => b.h < 44 || b.w < 44 || !b.on));
/** A photo of a page, made in the browser: black words on white, as a PNG. */
const photoBytes = async (page) => Buffer.from(await page.evaluate(() => {
  const c = document.createElement("canvas");
  c.width = 900;
  c.height = 1200;
  const x = c.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = "#000";
  x.font = "48px sans-serif";
  x.fillText("Pay $42.10 by December 5", 60, 200);
  return c.toDataURL("image/png").split(",")[1];
}), "base64");
/** For each picture: its size, and how many of its points are dark (words were drawn on it). */
const ink = (page, selector) => page.locator(selector).evaluateAll((imgs) => Promise.all(imgs.map(async (img) => {
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const x = c.getContext("2d");
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  let dark = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 384) dark += 1;
  return { w: c.width, h: c.height, dark };
})));
const shown = (page, selector) => page.locator(selector).first().evaluate((el) => el.checkVisibility()).catch(() => false);
const PDF = () => ({ name: "letter.pdf", mimeType: "application/pdf", buffer: makePdf([PAGE_1, PAGE_2]) });

async function letter(browser, { width, height, theme }) {
  const where = `${width} ${theme}`;
  const wide = width >= 992;
  const firstRead = hold();
  const server = makeServer({ flags: ON, preferences: returningPerson(THEME_PREFS[theme]), documents: documents({ firstRead }) });
  const { context, page } = await openPerson(browser, { width, height, theme, server });
  try {
    // ---- the notice
    await goto(page, WEB, "/explain", ".ud-notice");
    const inTheme = await page.evaluate(() => document.documentElement.dataset.theme);
    record(where, `the page is in the ${theme} theme`, inTheme === theme, String(inTheme));
    record(where, "one level 1 heading: Understand a document", (await page.locator("h1").count()) === 1 && /Understand a document/.test(await page.locator("h1").innerText()));
    const notice = squash(await page.locator(".ud-notice").innerText());
    record(where, "before anything is chosen the page says who the document is sent to, by name, and that nothing leaves the device until then",
      notice.includes(`When you press ${Q("Explain")}, the pages or the text you chose are sent to OpenAI, an outside company`) && notice.includes("Until you press it, nothing you choose here leaves this device.") && notice.includes("TalkMotion does not keep the pages, the text or the explanation."), notice.slice(0, 300));
    const noticeBox = await page.locator(".ud-notice").boundingBox();
    const noticeFont = await page.locator(".ud-notice li").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    record(where, "the notice is above the buttons, whole on the page, at 14 px or larger", noticeBox.y < (await page.getByRole("button", { name: "Explain this page" }).boundingBox()).y && noticeBox.x >= 0 && noticeBox.x + noticeBox.width <= width + 1 && noticeFont >= 14, `${JSON.stringify(noticeBox)} ${noticeFont}px`);
    record(where, "the server was asked who, and nothing else", kinds(server) === "INFO", kinds(server));
    record(where, "with nothing chosen neither Explain button can be pressed", (await page.getByRole("button", { name: "Explain this page" }).isDisabled()) && (await page.getByRole("button", { name: "Explain this text" }).isDisabled()));
    record(where, "everything a finger presses is at least 44 px and inside the screen", (await targets(page)).length === 0, JSON.stringify(await targets(page)).slice(0, 400));
    record(where, "nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "the page before anything is chosen: no text is cut off", page);
    await scan(page, where, "Before anything is chosen");
    await page.screenshot({ path: path.join(OUT, `F-notice-${width}-${theme}.png`), fullPage: true });

    // ---- a PDF of two pages and a photo
    await page.setInputFiles("[data-testid=ud-files]", [PDF(), { name: "photo.png", mimeType: "image/png", buffer: await photoBytes(page) }]);
    const said = await statusIs(page, "3 pages added. 3 pages ready; nothing has been sent.");
    record(where, "a PDF of two pages and a photo become three pages, and the page says nothing has been sent", (await page.locator(".ud-pages li").count()) === 3 && said === "3 pages added. 3 pages ready; nothing has been sent.", said);
    record(where, "choosing them sent nothing to the server", kinds(server) === "INFO", kinds(server));
    const saidAt = await besideButton(page, "pages", "Explain these 3 pages");
    record(where, "that line is in the part with the pages, just above its buttons, and the line of the other part is empty", nearButton(saidAt) && (await status(page, "text")) === "", JSON.stringify(saidAt));
    const small = await ink(page, ".ud-pages img");
    record(where, "pdf.js drew the PDF's pages on this device: 1600 px on the long side, with words on each", small.length === 3 && small.slice(0, 2).every((p) => Math.max(p.w, p.h) === 1600 && p.dark > 2000) && small[2].dark > 500, JSON.stringify(small));
    record(where, "the first page has more words on it than the second, as in the PDF", small[0].dark > small[1].dark, JSON.stringify(small.map((p) => p.dark)));
    record(where, "with pages chosen: everything a finger presses is at least 44 px and inside the screen", (await targets(page)).length === 0, JSON.stringify(await targets(page)).slice(0, 400));
    record(where, "with pages chosen: nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "with pages chosen: no text is cut off", page);
    await scan(page, where, "Pages chosen");
    await page.screenshot({ path: path.join(OUT, `F-pages-${width}-${theme}.png`), fullPage: true });

    await page.getByRole("button", { name: "Remove page 3" }).click();
    const removed = await statusIs(page, "Page removed. 2 pages ready; nothing has been sent.");
    record(where, "a page is removed, and the page says what is left", (await page.locator(".ud-pages li").count()) === 2 && removed === "Page removed. 2 pages ready; nothing has been sent.", removed);

    // ---- send
    await page.getByRole("button", { name: "Explain these 2 pages" }).click();
    // The stand-in does not answer for the first page yet: the page is seen while it waits.
    const reading = "Reading page 1 of 2. Each page can take up to half a minute.";
    const waiting = await statusIs(page, reading);
    const waitingAt = await besideButton(page, "pages", "Explain these 2 pages");
    const inView = await onScreen(page, "pages");
    record(where, "while the first page is read the page says which page, just above the button that was pressed", waiting === reading && nearButton(waitingAt), `${waiting} ${JSON.stringify(waitingAt)}`);
    record(where, "that line is on the screen, with nothing over it (not the bar at the bottom of a phone either)", inView.inside && inView.uncovered, JSON.stringify(inView));
    record(where, "while it waits nothing can be pressed twice: both Explain buttons and Remove are off", (await page.getByRole("button", { name: "Explain these 2 pages" }).isDisabled()) && (await page.getByRole("button", { name: "Explain this text" }).isDisabled()) && (await page.getByRole("button", { name: "Remove page 1" }).isDisabled()));
    await page.screenshot({ path: path.join(OUT, `F-reading-${width}-${theme}.png`) });
    firstRead.open();
    await page.locator(".ud-explained h2").first().waitFor({ timeout: 60000 });
    const sent = server.documentCalls.slice(1);
    const pictures = sent.filter((c) => c[0] === "READ").map((c) => c[1].image || {});
    record(where, "each page was sent to be read, then one text to be explained, and nothing else", sent.map((c) => c[0]).join(" ") === "READ READ EXPLAIN", sent.map((c) => c[0]).join(" "));
    record(where, "each page went as a JPEG of 1600 px on the long side that fits the server's limit", pictures.length === 2 && pictures.every((p) => p.jpeg && Math.max(p.width, p.height) === 1600 && p.bytes <= INFO.max_page_bytes), JSON.stringify(pictures));
    record(where, "the text sent to be explained is both pages in order, each under its page number", lines(sent[2]?.[1].text) === JOINED && !sent[2][1].image, JSON.stringify(sent[2]?.[1]).slice(0, 200));

    // ---- the explanation
    record(where, "focus is on the heading of the explanation", await page.evaluate(() => document.activeElement?.tagName === "H2" && /Bill from City Water/.test(document.activeElement.textContent)));
    const checkNote = page.getByRole("note", { name: NOTE });
    const check = squash(await checkNote.innerText());
    record(where, "the page says how many details are not in the text read from the pages, what the check does not look at, and that the reading can be wrong",
      check.includes(`2 details in this explanation are not in the text read from your pages. They are marked ${Q("Check the original")}.`) && check.includes(LIMITS) && check.includes("That text was read from your pages by OpenAI. The reading can be wrong too: compare it with the page."), check);
    record(where, "apart from those, it says how many details could not be compared, and that it found no other one missing",
      check.includes(`2 details in this explanation could not be compared. They are marked ${Q("Not checked")}.`) && check.includes("The check found no other date, time, amount of money or long number in this explanation that is missing from the text read from your pages."), check);
    record(where, "it does not say the explanation was verified: no 'every', no 'Checked:', no tick", !OVERCLAIM.test(check) && (await checkNote.locator(".anticon-check-circle, .anticon-check").count()) === 0, check);
    const marks = (await page.locator(".ud-explained .ud-mark:not(.ud-mark--unsure)").allInnerTexts()).map(squash);
    record(where, "each one is marked in words: what, of what kind, and not in which text", marks.length === 2 && marks[0] === `Check the original. ${Q("December 9, 2026")} (date) is not in the text read from your pages.` && marks[1] === `Check the original. ${Q("6 pm")} (time) is not in the text read from your pages.`, marks.join(" | "));
    record(where, "the mark is beside the part it is about: after the summary, and inside the first thing to do",
      (await page.locator(".ud-explained .ex-summary + .ud-mark").count()) === 1 && (await page.locator(".ud-explained .ud-list").first().locator("li").first().locator(".ud-mark").count()) === 1 && (await page.locator(".ud-explained .ud-list").first().locator("li").nth(1).locator(".ud-mark").count()) === 0);
    const unsure = page.locator(".ud-explained .ud-mark--unsure");
    const unsureLook = await unsure.first().evaluate((el) => ({ border: getComputedStyle(el).borderLeftColor, icon: Boolean(el.querySelector(".anticon-question-circle")) })).catch(() => null);
    const findingLook = await page.locator(".ud-explained .ud-mark:not(.ud-mark--unsure)").first().evaluate((el) => ({ border: getComputedStyle(el).borderLeftColor, icon: Boolean(el.querySelector(".anticon-warning")) })).catch(() => null);
    record(where, "what could not be compared is marked apart, in its own words, inside the key fact it is about",
      (await unsure.count()) === 1 && squash(await unsure.first().innerText()) === UNSURE_SENTENCE && (await page.locator(".ud-explained .ud-list").nth(1).locator("li").nth(2).locator(".ud-mark--unsure").count()) === 1, squash(await unsure.first().innerText().catch(() => "")));
    record(where, "and it does not look like a finding: another icon, and another colour beside it", Boolean(unsureLook?.icon && findingLook?.icon) && unsureLook.border !== findingLook.border, JSON.stringify([unsureLook, findingLook]));
    const explained = squash(await page.locator(".ud-explained").innerText());
    record(where, "important, and what could not be read on page 2, are said in words", /Important\. This looks important/.test(explained) && explained.includes("Some parts could not be read. Page 2: The bottom line is cut off."), explained.slice(0, 200));

    if (wide) {
      const a = await page.locator(".ud-explained").boundingBox();
      const b = await page.locator(".ud-original").boundingBox();
      record(where, "wide screen: the explanation and the document are side by side, both on the screen, with no switch", Boolean(a && b) && b.x >= a.x + a.width - 1 && Math.abs(a.y - b.y) <= 2 && b.x + b.width <= width + 1 && !(await shown(page, ".ud-switch")), JSON.stringify([a, b]));
    } else {
      record(where, "narrow screen: the explanation is shown, the document is not, and two buttons say which", (await shown(page, ".ud-explained")) && !(await shown(page, ".ud-original")) && (await page.locator(".ud-switch button").count()) === 2 && (await page.locator(".ud-switch button[aria-pressed=true]").innerText()).includes("Explanation"));
    }
    const askButton = await page.getByRole("button", { name: "Ask", exact: true }).evaluate((b) => {
      // the lines the word itself takes: its text, not the boxes around it
      const walker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
      let word = walker.nextNode();
      while (word && !word.textContent.trim()) word = walker.nextNode();
      const range = document.createRange();
      range.selectNodeContents(word);
      return { rows: range.getClientRects().length, h: Math.round(b.getBoundingClientRect().height), w: Math.round(b.getBoundingClientRect().width), box: Math.round(b.closest(".ex-row").querySelector("input").getBoundingClientRect().width) };
    });
    record(where, "the Ask button's word is on one line, and the question box beside it is at least 150 px wide", askButton.rows === 1 && askButton.h <= 48 && askButton.box >= 150, JSON.stringify(askButton));
    record(where, "the explanation: everything a finger presses is at least 44 px and inside the screen", (await targets(page)).length === 0, JSON.stringify(await targets(page)).slice(0, 400));
    record(where, "the explanation: nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "the explanation: no text is cut off", page);
    await scan(page, where, "The explanation");
    await page.screenshot({ path: path.join(OUT, `F-explained-${width}-${theme}.png`), fullPage: true });

    // ---- the original
    if (!wide) {
      await page.locator(".ud-switch").getByRole("button", { name: "Your document" }).click();
      record(where, "narrow screen: Your document shows the document and not the explanation, and the button says so", (await shown(page, ".ud-original")) && !(await shown(page, ".ud-explained")) && (await page.locator(".ud-switch button[aria-pressed=true]").innerText()).includes("Your document"));
    }
    const pictureAlts = await page.locator(".ud-original img").evaluateAll((imgs) => imgs.map((i) => i.alt));
    const big = await page.locator(".ud-original img").evaluateAll((imgs) => imgs.map((i) => { const r = i.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) }; }));
    record(where, "the document's pages are shown as pictures with their page numbers, inside the screen", pictureAlts.join("|") === "Page 1 of 2 of your document|Page 2 of 2 of your document" && big.every((r) => r.left >= 0 && r.right <= width + 1 && r.w >= Math.min(width, 280) - 60), JSON.stringify(big));
    const original = squash(await page.locator(".ud-original").innerText());
    record(where, "with the text that was read, and a line that says who read it and that it can be wrong", original.includes("The text read from your pages") && original.includes("Read by OpenAI. The reading can be wrong: compare it with the page.") && original.includes("[Page 1] City Water") && original.includes("[Page 2] Pay before 5 pm."), original.slice(0, 260));
    record(where, "the document: nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "the document: no text is cut off", page);
    await scan(page, where, "The document");
    await page.screenshot({ path: path.join(OUT, `F-original-${width}-${theme}.png`), fullPage: true });
    if (!wide) await page.locator(".ud-switch").getByRole("button", { name: "Explanation" }).click();

    // ---- a question
    await page.getByLabel("Your question").fill("When do I pay?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await page.locator(".ex-qa .ud-mark").waitFor({ timeout: 15000 }).catch(() => {});
    const asked = server.documentCalls.at(-1);
    record(where, "a question is sent with the text of the document, and nothing else", asked[0] === "ASK" && lines(asked[1].document_text) === JOINED && asked[1].question === "When do I pay?" && Object.keys(asked[1]).length === 2, JSON.stringify(asked).slice(0, 200));
    const answer = squash(await page.locator(".ex-qa").innerText());
    record(where, "the answer is marked like the explanation", answer.includes("Pay by December 9.") && answer.includes(`Check the original. ${Q("December 9")} (date) is not in the text read from your pages.`), answer);
    record(where, "the box for a question says where the question goes", squash(await page.locator(".ud-ask .ud-hint").innerText()).includes("Your question and the document's text are sent to OpenAI."));
    await scan(page, where, "The explanation with an answer");

    // ---- saved
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), page.getByRole("button", { name: "Save the explanation" }).click()]);
    const saved = fs.readFileSync(await download.path(), "utf8");
    record(where, "the saved text carries the marks, what could not be compared, the answer's mark, and what the check does not do",
      saved.includes(`[Check the original. ${Q("December 9, 2026")} (date) is not in the text read from your pages.]`) && saved.includes(`- A late fee of 5% is added after 14 days\n  [${UNSURE_SENTENCE}]`) && saved.includes(`A: Pay by December 9.\n  [Check the original. ${Q("December 9")} (date) is not in the text read from your pages.]`) && saved.includes(LIMITS) && !OVERCLAIM.test(saved), saved.slice(0, 300));

    // ---- another document
    await page.getByRole("button", { name: "Another document" }).click();
    await page.locator(".ud-notice").waitFor({ timeout: 15000 });
    record(where, "Another document: the pages and the explanation are gone from the page", (await page.locator(".ud-pages li").count()) === 0 && (await page.locator(".ud-explained").count()) === 0 && (await page.getByLabel("Text of the document").inputValue()) === "");
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    firstRead.open();
    await context.close();
  }
}

/** One photo alone is sent as a photo; pasted text is sent as text, with the keyboard only. */
async function photoAndText(browser, { width, height, theme }) {
  const where = `${width} ${theme} one photo, then text`;
  const text = hold();
  const server = makeServer({ flags: ON, preferences: returningPerson(THEME_PREFS[theme]), documents: documents({ text }) });
  const { context, page } = await openPerson(browser, { width, height, theme, server });
  try {
    await goto(page, WEB, "/explain", ".ud-notice");
    await page.setInputFiles("[data-testid=ud-files]", [{ name: "photo.png", mimeType: "image/png", buffer: await photoBytes(page) }]);
    await statusIs(page, "1 page added. 1 page ready; nothing has been sent.");
    record(where, "one photo chosen: nothing sent yet", kinds(server) === "INFO", kinds(server));
    await page.getByRole("button", { name: "Explain this page" }).click();
    await page.locator(".ud-explained h2").first().waitFor({ timeout: 60000 });
    const sent = server.documentCalls.slice(1);
    record(where, "one photo is sent once, as a JPEG photo to be explained, not read first", sent.length === 1 && sent[0][0] === "EXPLAIN" && Boolean(sent[0][1].image?.jpeg) && sent[0][1].image.bytes <= INFO.max_page_bytes && !("text" in sent[0][1]), JSON.stringify(sent).slice(0, 200));
    const checkNote = page.getByRole("note", { name: NOTE });
    const check = squash(await checkNote.innerText());
    record(where, "nothing named: the page says what the check found and what it does not look at, and marks nothing", check.includes("The check found no date, time, amount of money or long number in this explanation that is missing from the text read from your photo.") && check.includes(LIMITS) && (await page.locator(".ud-mark").count()) === 0, check);
    record(where, "nothing named is not shown as a pass: no 'every', no 'Checked:', no tick, no green", !OVERCLAIM.test(check) && (await checkNote.locator(".anticon-check-circle, .anticon-check").count()) === 0 && (await checkNote.locator(".anticon-info-circle").count()) === 1, check);
    await page.screenshot({ path: path.join(OUT, `F-nothing-named-${width}-${theme}.png`) });
    await scan(page, where, "The explanation of one photo");
    await page.getByRole("button", { name: "Another document" }).click();
    await page.locator(".ud-notice").waitFor({ timeout: 15000 });

    // ---- pasted text, keyboard only
    const before = server.documentCalls.length;
    const box = await tabTo(page, "Text of the document");
    record(where, "Tab reaches the box for pasted text", box, "not reached in 80 stops");
    await page.keyboard.type("  Your balance of $42.10 is due December 5, 2026.  ");
    const button = await tabTo(page, "Explain this text");
    record(where, "Tab reaches Explain this text", button, "not reached in 80 stops");
    await page.keyboard.press("Enter");
    const reading = "Reading it. This can take up to half a minute.";
    const waiting = await statusIs(page, reading, "text");
    const waitingAt = await besideButton(page, "text", "Explain this text");
    record(where, "while the text is read the page says so just above Explain this text, and the line of the pages part is empty", waiting === reading && nearButton(waitingAt) && (await status(page, "pages")) === "", `${waiting} ${JSON.stringify(waitingAt)}`);
    const textInView = await onScreen(page, "text");
    record(where, "that line is on the screen, with nothing over it", textInView.inside && textInView.uncovered, JSON.stringify(textInView));
    await page.screenshot({ path: path.join(OUT, `F-reading-text-${width}-${theme}.png`) });
    text.open();
    await page.locator(".ud-explained h2").first().waitFor({ timeout: 60000 });
    const pasted = server.documentCalls.slice(before);
    record(where, "Enter sends the text once, trimmed, as text", pasted.length === 1 && pasted[0][0] === "EXPLAIN" && pasted[0][1].text === "Your balance of $42.10 is due December 5, 2026." && !pasted[0][1].image, JSON.stringify(pasted).slice(0, 200));
    const original = squash(await page.locator(".ud-original").evaluate((el) => el.textContent));
    record(where, "the original is the text that was pasted, with no line about a reading", original.includes("The text you pasted") && original.includes("Your balance of $42.10 is due December 5, 2026.") && !original.includes("Read by"), original.slice(0, 200));
    record(where, "the marks name the pasted text", squash(await page.locator(".ud-explained .ud-mark").first().innerText()) === `Check the original. ${Q("December 9, 2026")} (date) is not in the text you pasted.`);
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    text.open();
    await context.close();
  }
}

/** More pages than the server takes; files that cannot become pages. */
async function limits(browser, { width, height }) {
  const where = `${width} limits`;
  const server = makeServer({ flags: ON, preferences: returningPerson(), documents: documents() });
  const { context, page } = await openPerson(browser, { width, height, server });
  try {
    await goto(page, WEB, "/explain", ".ud-notice");
    const nine = Array.from({ length: 9 }, (_, i) => [`Page ${i + 1} of nine`]);
    await page.setInputFiles("[data-testid=ud-files]", [{ name: "long.pdf", mimeType: "application/pdf", buffer: makePdf(nine) }]);
    const want = `6 pages added. 6 pages ready; nothing has been sent. ${Q("long.pdf")} has 9 pages: only the first 6 were added.`;
    // Drawing six pages takes this browser a few seconds, and much longer on a loaded machine
    // (REVIEW-R66 measured about 34 s in its most loaded run, where 30 s was waited). This waits
    // for the page to say it is done, up to 90 s, and notes how long it took: the check below
    // still fails when it never says so. How long a real phone takes is for a person to measure.
    const started = Date.now();
    const said = await statusIs(page, want, "pages", 90000);
    const took = Date.now() - started;
    note(where, "six pages of a nine-page PDF were drawn on the device", `${took} ms`);
    if (took > 15000) note(where, "drawing the pages took long", `${took} ms: a loaded machine, or a slow one`);
    record(where, "a PDF of nine pages: the first six are added and the page says so", (await page.locator(".ud-pages li").count()) === 6 && said === want, said);
    record(where, "no more can be added, and the page says why", (await page.getByRole("button", { name: "Add another page" }).isDisabled()) && squash(await page.locator(".ud-root").innerText()).includes("6 pages at most. Remove one to add another."));
    await scan(page, where, "Six pages chosen");
    await page.getByRole("button", { name: "Remove page 6" }).click();
    await page.getByRole("button", { name: "Remove page 5" }).click();
    await statusIs(page, "Page removed. 4 pages ready; nothing has been sent.");
    await page.setInputFiles("[data-testid=ud-files]", [{ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("this is not a PDF at all") }]);
    await page.locator(".ud-root [role=alert]").waitFor({ timeout: 30000 }).catch(() => {});
    const alert = squash(await page.locator(".ud-root [role=alert]").innerText().catch(() => ""));
    record(where, "a file that is not a PDF inside: the page says it could not be opened and what to do; the pages chosen stay", alert.includes(`${Q("broken.pdf")} could not be opened as a PDF. Take photos of the pages instead.`) && (await page.locator(".ud-pages li").count()) === 4, alert);
    await page.setInputFiles("[data-testid=ud-files]", [{ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") }]);
    const refused = `${Q("notes.txt")} was not added: it is not a photo or a PDF.`;
    record(where, "a file that is neither a photo nor a PDF is refused by name", (await statusIs(page, refused)) === refused, await status(page));
    record(where, "none of this sent anything to the server", kinds(server) === "INFO", kinds(server));
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

/** The server cannot be asked who the document goes to: nothing can be chosen or sent. */
async function down(browser, { width, height }) {
  const where = `${width} no connection`;
  const server = makeServer({ flags: ON, preferences: returningPerson(), documents: documents() });
  server.documentsDown = true;
  const { context, page } = await openPerson(browser, { width, height, server });
  try {
    await goto(page, WEB, "/explain", ".ud-root [role=alert]");
    const alert = squash(await page.locator(".ud-root [role=alert]").innerText());
    record(where, "the page says it could not be loaded, so nothing can be sent", alert.includes("This page could not be loaded, so nothing can be sent."), alert);
    record(where, "there is nothing to choose a file with, no box for text and no Explain button", (await page.locator("[data-testid=ud-files]").count()) === 0 && (await page.locator(".ud-root textarea").count()) === 0 && (await page.getByRole("button", { name: /Explain/ }).count()) === 0);
    await scan(page, where, "The page that could not be loaded");
    server.documentsDown = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.locator(".ud-notice").waitFor({ timeout: 15000 }).catch(() => {});
    record(where, "Try again loads it, with the notice", (await page.locator(".ud-notice").count()) === 1 && (await page.locator("[data-testid=ud-files]").count()) === 1);
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

/** Where the page is listed, by its name with the flag; the page from before without it. */
async function names(browser, { width, height }) {
  const where = `${width} names`;
  const on = makeServer({ flags: ON, preferences: returningPerson(), documents: documents() });
  const first = await openPerson(browser, { width, height, server: on });
  try {
    await goto(first.page, WEB, "/communicate", "h1");
    await first.page.getByRole("link", { name: /Understand a document/ }).first().waitFor({ timeout: 15000 }).catch(() => {});
    record(where, "flag on: Communicate lists Understand a document, and not the name from before", (await first.page.getByRole("link", { name: /Understand a document/ }).count()) >= 1 && (await first.page.getByRole("link", { name: /Understand a letter or form/ }).count()) === 0);
  } catch (ex) {
    record(where, "the journey ran to its end (flag on)", false, ex.message.split("\n")[0]);
  } finally {
    await first.context.close();
  }
  const off = makeServer({ flags: FLAGS, preferences: returningPerson(), documents: null });
  const second = await openPerson(browser, { width, height, server: off });
  try {
    await goto(second.page, WEB, "/explain", ".ex-page");
    await second.page.waitForTimeout(1500);
    record(where, "flag off: the page is the one from before, with its button for one photo, and no notice of the new kind", /Understand a letter or form/.test(await second.page.locator(".ex-page").innerText()) && (await second.page.locator("[data-testid=ex-photo]").count()) === 1 && (await second.page.locator(".ud-notice").count()) === 0);
    record(where, "flag off: the server is not asked the new question", off.documentCalls.length === 0, kinds(off));
    await goto(second.page, WEB, "/communicate", "h1");
    await second.page.getByRole("link", { name: /Understand a letter or form/ }).first().waitFor({ timeout: 15000 }).catch(() => {});
    record(where, "flag off: Communicate lists the name from before", (await second.page.getByRole("link", { name: /Understand a letter or form/ }).count()) >= 1 && (await second.page.getByRole("link", { name: /Understand a document/ }).count()) === 0);
  } catch (ex) {
    record(where, "the journey ran to its end (flag off)", false, ex.message.split("\n")[0]);
  } finally {
    await second.context.close();
  }
}

/**
 * The comparison did not run to its end, or was not made (REVIEW-R65): the page says which, marks
 * nothing, and says nothing that belongs to a finished comparison.
 */
async function unfinished(browser, { width, height, theme, outcome, first, name }) {
  const where = `${width} ${theme} ${name}`;
  const server = makeServer({ flags: ON, preferences: returningPerson(THEME_PREFS[theme]), documents: documents({ outcome }) });
  const { context, page } = await openPerson(browser, { width, height, theme, server });
  try {
    await goto(page, WEB, "/explain", ".ud-notice");
    await page.getByLabel("Text of the document").fill("Your balance of $42.10 is due December 5, 2026.");
    await page.getByRole("button", { name: "Explain this text" }).click();
    await page.locator(".ud-explained h2").first().waitFor({ timeout: 60000 });
    const checkNote = page.getByRole("note", { name: NOTE });
    const check = squash(await checkNote.innerText());
    record(where, "the page says so first, and to compare the details with the original yourself", check.startsWith(first) && check.includes(YOURSELF), check);
    record(where, "it says nothing that belongs to a finished comparison, and marks nothing", !/The check found no|Check the original|Not checked:|Only those details were compared/.test(squash(await page.locator(".ud-explained").innerText())) && (await page.locator(".ud-explained .ud-mark").count()) === 0 && !OVERCLAIM.test(check), check);
    record(where, "the explanation itself is still shown", (await page.locator(".ud-explained .ud-list li").count()) >= 3);
    await page.getByLabel("Your question").fill("When do I pay?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await page.locator(".ex-qa .ud-mark").waitFor({ timeout: 15000 }).catch(() => {});
    const answer = squash(await page.locator(".ex-qa").innerText().catch(() => ""));
    record(where, "an answer says the same about itself, and is not marked as compared", answer.includes("Pay by December 9.") && (outcome.check_state === "incomplete" ? /The check of this answer could not be completed.*Nothing in it was compared with the document\./.test(answer) : answer.includes("This answer was not compared with the document.")) && !answer.includes("Check the original"), answer);
    record(where, "nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "no text is cut off", page);
    await scan(page, where, "The explanation");
    await page.screenshot({ path: path.join(OUT, `F-${name.replace(/\s+/g, "-")}-${width}-${theme}.png`), fullPage: true });
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

/**
 * A small tablet turned, or a window made narrow, while a document is being worked on
 * (REVIEW-R66, R66-W1): the page used to be built again when the layout changed between wide and
 * phone, and the chosen pages, the typed text and the explanation were lost.
 */
async function turned(browser, { wide, narrow, name }) {
  const where = name;
  const server = makeServer({ flags: ON, preferences: returningPerson(), documents: documents() });
  const { context, page } = await openPerson(browser, { ...wide, server });
  const layout = () => page.evaluate(() => (document.querySelector(".tm-phone") ? "phone" : "wide"));
  try {
    await goto(page, WEB, "/explain", ".ud-notice");
    await page.setInputFiles("[data-testid=ud-files]", [{ name: "photo.png", mimeType: "image/png", buffer: await photoBytes(page) }]);
    await statusIs(page, "1 page added. 1 page ready; nothing has been sent.");
    await page.getByLabel("Text of the document").fill("Typed before turning.");
    const before = await layout();
    await page.setViewportSize(narrow);
    await page.waitForFunction((was) => (document.querySelector(".tm-phone") ? "phone" : "wide") !== was, before, { timeout: 8000 }).catch(() => {});
    const after = await layout();
    record(where, "the layout changed between wide and phone (else this checks nothing)", before === "wide" && after === "phone", `${before} -> ${after}`);
    record(where, "the page chosen and the text typed are still there, and the server was not asked again", (await page.locator(".ud-pages li").count()) === 1 && (await page.getByLabel("Text of the document").inputValue()) === "Typed before turning." && kinds(server) === "INFO", `${await page.locator(".ud-pages li").count()} page(s) | ${kinds(server)}`);
    await page.getByRole("button", { name: "Explain this page" }).click();
    await page.locator(".ud-explained h2").first().waitFor({ timeout: 60000 });
    const sent = kinds(server);
    await page.setViewportSize({ width: wide.width, height: wide.height });
    await page.waitForFunction(() => !document.querySelector(".tm-phone"), null, { timeout: 8000 }).catch(() => {});
    record(where, "turned back with the explanation on the screen: it is still there, and nothing was sent again", (await layout()) === "wide" && (await page.locator(".ud-explained h2").count()) === 1 && kinds(server) === sent && sent === "INFO EXPLAIN", kinds(server));
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

// The files of pdf.js that the build may hold besides its code (vite.config.js: PDF_DECODER_FILES).
const DECODER_FILES = ["LICENSE_JBIG2", "LICENSE_OPENJPEG", "LICENSE_PDFJS_JBIG2", "LICENSE_PDFJS_OPENJPEG", "jbig2.wasm", "jbig2_nowasm_fallback.js", "openjpeg.wasm", "openjpeg_nowasm_fallback.js"];

/** What the build holds of pdf.js besides its code: the two decoders, and never the sandbox. */
function shipped() {
  const where = "the build";
  if (!DIST) {
    note(where, "the build's folder was not given: what it holds of pdf.js was not looked at");
    return;
  }
  const folder = path.join(DIST, "pdfjs-decoders");
  const held = fs.existsSync(folder) ? fs.readdirSync(folder).sort() : [];
  record(where, "pdfjs-decoders/ holds the two image decoders, their plain-JavaScript stand-ins and their licences, and nothing else", JSON.stringify(held) === JSON.stringify([...DECODER_FILES].sort()), held.join(", "));
  const all = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : all.push(path.relative(DIST, path.join(dir, e.name)))));
  walk(DIST);
  const never = all.filter((f) => /quickjs|sandbox|qcms|\.bcmap$|standard_fonts|pdf\.renderer/i.test(f));
  record(where, "nothing of pdf.js's script sandbox, colour profiles, character maps, fonts or renderer worker is in the build", never.length === 0, never.join(", "));
  const outside = all.filter((f) => /\.wasm$/i.test(f) && !f.startsWith("pdfjs-decoders"));
  note(where, "other .wasm files in the build (not pdf.js's)", outside.join(", ") || "none");
}

/** How much of the left and of the right half of a drawn page is dark. */
const halves = (page, selector) => page.locator(selector).first().evaluate(async (img) => {
  if (!img.complete) await new Promise((r) => { img.onload = r; img.onerror = r; });
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const x = c.getContext("2d");
  x.drawImage(img, 0, 0);
  const share = (from, to) => {
    const d = x.getImageData(from, 0, to - from, c.height).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 384) dark += 1;
    return Math.round((1000 * dark) / (d.length / 4)) / 10;
  };
  const mid = Math.floor(c.width / 2);
  // a few pixels beside the middle are left out: the edge between the halves is not sharp
  return { w: c.width, h: c.height, left: share(0, mid - 8), right: share(mid + 8, c.width) };
});

/**
 * A scan kept as JPEG 2000 (pdf.js 6 keeps the decoder for it in a file of its own; pdf.js 4
 * carried it inside). `how`: "decoder" = as shipped; "plain" = the decoder file cannot be had
 * (here the web server answers 404 for it; a browser with WebAssembly switched off, as an iPhone
 * in Lockdown Mode, ends the same way inside pdf.js): the plain-JavaScript stand-in, which the
 * worker loads by itself, must draw the same page.
 */
async function scans(browser, { width, height, name, how }) {
  const where = `${width} ${name}`;
  const server = makeServer({ flags: ON, preferences: returningPerson(), documents: documents() });
  const { context, page } = await openPerson(browser, { width, height, server });
  const asked = [];
  const heard = [];
  try {
    await goto(page, WEB, "/explain", ".ud-notice");
    // every request for a decoder file, also the worker's own, passes here
    await page.route("**/pdfjs-decoders/**", (route) => {
      asked.push(route.request().url());
      return how === "plain" && route.request().url().endsWith("/openjpeg.wasm") ? route.fulfill({ status: 404, body: "" }) : route.continue();
    });
    page.on("request", (request) => asked.push(request.url()));
    // what pdf.js says while it works (it reports a picture it could not decode as a warning)
    page.on("console", (message) => heard.push(message.text().slice(0, 200)));
    page.on("pageerror", (error) => heard.push(String(error).slice(0, 200)));
    const picture = fs.readFileSync(path.join(HERE, "fixtures", "left-black-right-white.jp2"));
    await page.setInputFiles("[data-testid=ud-files]", [{ name: "scan.pdf", mimeType: "application/pdf", buffer: makeScanPdf(picture, { width: 400, height: 200 }) }]);
    const want = "1 page added. 1 page ready; nothing has been sent.";
    const said = await statusIs(page, want, "pages", 90000);
    const alert = squash(await page.locator(".ud-root [role=alert]").innerText().catch(() => ""));
    record(where, "a PDF whose page is a JPEG 2000 picture becomes a page", said === want && (await page.locator(".ud-pages li").count()) === 1, `${said} ${alert}`);
    const drawn = await halves(page, ".ud-pages img").catch((ex) => ({ error: ex.message.split("\n")[0] }));
    record(where, "the picture was decoded and drawn: the left half of the page is black and the right half white, as in the file", Math.max(drawn.w, drawn.h) === 1600 && drawn.left > 95 && drawn.right < 5, `${JSON.stringify(drawn)} ${heard.join(" | ")}`);
    const own = new URL(WEB).origin;
    const elsewhere = asked.filter((u) => !u.startsWith("blob:") && !u.startsWith("data:") && new URL(u).origin !== own);
    const paths = [...new Set(asked.filter((u) => u.startsWith(own)).map((u) => new URL(u).pathname))];
    record(where, "opening the PDF asked no other site for anything", elsewhere.length === 0, elsewhere.join(" "));
    const decoders = paths.filter((p) => p.startsWith("/pdfjs-decoders/"));
    const others = paths.filter((p) => !p.startsWith("/pdfjs-decoders/") && !p.startsWith("/assets/"));
    record(where, "from this site it asked only for the app's own program files and pdf.js's decoder", others.length === 0, others.join(" "));
    if (how === "plain") record(where, "the decoder file could not be had, and the plain-JavaScript one was used in its place", JSON.stringify([...decoders].sort()) === JSON.stringify(["/pdfjs-decoders/openjpeg.wasm", "/pdfjs-decoders/openjpeg_nowasm_fallback.js"]), decoders.join(" "));
    else record(where, "the decoder asked for is the JPEG 2000 one, and only that", JSON.stringify(decoders) === JSON.stringify(["/pdfjs-decoders/openjpeg.wasm"]), decoders.join(" "));
    record(where, "none of this sent anything to the server", kinds(server) === "INFO", kinds(server));
    await page.screenshot({ path: path.join(OUT, `F-${name.replace(/[\s,]+/g, "-")}-${width}.png`), fullPage: true });
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

/**
 * Pages pdf.js can draw only in part (REVIEW-R68, R68-W4): it leaves the rest out and reports
 * nothing. None may be offered as a page that is ready. `noDecoder`: the web server answers
 * every decoder file with the app's page and 200, as the live one does for a file it lacks.
 */
async function partlyDrawn(browser, { width, height }) {
  const where = `${width} a page that can only be drawn in part`;
  const server = makeServer({ flags: ON, preferences: returningPerson(), documents: documents() });
  const { context, page } = await openPerson(browser, { width, height, server });
  try {
    await goto(page, WEB, "/explain", ".ud-notice");
    let noDecoder = false;
    await page.route("**/pdfjs-decoders/**", (route) => (noDecoder ? route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>TalkMotion</title>" }) : route.continue()));
    const picture = fs.readFileSync(path.join(HERE, "fixtures", "left-black-right-white.jp2"));
    const damaged = Buffer.from(picture);
    damaged.fill(0x5a, Math.floor(picture.length * 0.35)); // its data; its header is whole
    const size = { width: 400, height: 200 };
    const cases = [
      ["a scan with damaged data", "damaged.pdf", makeScanPdf(damaged, size), false],
      ["a scan cut off after its header", "cut.pdf", makeScanPdf(picture.subarray(0, 60), size), false],
      ["Japanese text in a font that is not in the file", "japanese.pdf", makePdfWithoutItsFont(), false],
      ["a good scan, with the decoder files answered by a web page", "scan.pdf", makeScanPdf(picture, size), true],
    ];
    for (const [what, name, buffer, without] of cases) {
      noDecoder = without;
      await page.setInputFiles("[data-testid=ud-files]", [{ name, mimeType: "application/pdf", buffer }]);
      const want = `Part of page 1 of ${Q(name)} could not be drawn here, so words or pictures would be missing. Open the PDF in another app and take a photo or a screenshot of each page instead.`;
      const alert = page.locator(".ud-root [role=alert]").filter({ hasText: Q(name) });
      await alert.waitFor({ timeout: 90000 }).catch(() => {});
      const said = squash(await alert.innerText().catch(() => ""));
      record(where, `${what}: no page is added, and the page says what to do`, said.includes(want) && (await page.locator(".ud-pages li").count()) === 0, said || squash(await page.locator(".ud-root").innerText()).slice(0, 200));
    }
    record(where, "none of this sent anything to the server", kinds(server) === "INFO", kinds(server));
    await recordText(recorder, where, "no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `F-partly-drawn-${width}.png`), fullPage: true });
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

/**
 * A browser too old for pdf.js 6 (it has no Promise.withResolvers: Safari before 17.4, Chrome
 * before 119): photos only, and the page says why. Photos still work.
 */
async function tooOld(browser, { width, height }) {
  const where = `${width} a browser too old for PDFs`;
  const server = makeServer({ flags: ON, preferences: returningPerson(), documents: documents() });
  const { context, page } = await openPerson(browser, { width, height, server });
  try {
    await context.addInitScript(() => { delete Promise.withResolvers; });
    await goto(page, WEB, "/explain", ".ud-notice");
    record(where, "this browser has no Promise.withResolvers (else this checks nothing)", await page.evaluate(() => typeof Promise.withResolvers === "undefined"));
    const hint = squash(await page.locator("[data-testid=ud-no-pdf]").innerText().catch(() => ""));
    record(where, "the page offers photos only, and says PDFs cannot be opened in this browser and what to do", (await page.getByRole("heading", { name: "Photos", exact: true }).count()) === 1 && (await page.getByRole("button", { name: "Choose photos", exact: true }).count()) === 1 && (await page.locator("[data-testid=ud-files]").getAttribute("accept")) === "image/*" && hint === "PDFs cannot be opened in this browser: it is too old for that. Take a photo of each page instead.", hint);
    await page.setInputFiles("[data-testid=ud-files]", [PDF(), { name: "photo.png", mimeType: "image/png", buffer: await photoBytes(page) }]);
    const want = `1 page added. 1 page ready; nothing has been sent. ${Q("letter.pdf")} was not added: PDFs cannot be opened in this browser. Take photos of the pages instead.`;
    const said = await statusIs(page, want, "pages", 30000);
    record(where, "a PDF chosen anyway is refused by name; the photo chosen with it is added", said === want && (await page.locator(".ud-pages li").count()) === 1, said);
    record(where, "everything a finger presses is at least 44 px and inside the screen", (await targets(page)).length === 0, JSON.stringify(await targets(page)).slice(0, 400));
    record(where, "nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "no text is cut off", page);
    await scan(page, where, "Photos only");
    await page.screenshot({ path: path.join(OUT, `F-too-old-for-pdf-${width}.png`), fullPage: true });
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

const browser = await launch();
try {
  shipped();
  await Promise.all([
    scans(browser, { width: 390, height: 844, name: "scan", how: "decoder" }),
    partlyDrawn(browser, { width: 390, height: 844 }),
    scans(browser, { width: 1440, height: 900, name: "scan, plain JavaScript", how: "plain" }),
    tooOld(browser, { width: 390, height: 844 }),
    unfinished(browser, { width: 390, height: 844, theme: "light", name: "check not completed", outcome: { check_state: "incomplete", check_reason: "check_timed_out" }, first: "The check could not be completed: it took too long. Nothing in this explanation was compared with your document." }),
    unfinished(browser, { width: 1440, height: 900, theme: "dark", name: "check not completed", outcome: { check_state: "incomplete", check_reason: "check_failed" }, first: "The check could not be completed: it stopped with an error. Nothing in this explanation was compared with your document." }),
    unfinished(browser, { width: 320, height: 568, theme: "high-contrast", name: "not compared", outcome: { check_state: "not_compared", check_reason: "check_off" }, first: "This explanation was not compared with your document." }),
    turned(browser, { wide: { width: 960, height: 600 }, narrow: { width: 600, height: 960 }, name: "small tablet turned" }),
    turned(browser, { wide: { width: 1440, height: 900 }, narrow: { width: 600, height: 900 }, name: "desktop window narrowed" }),
    letter(browser, { width: 320, height: 568, theme: "light" }),
    letter(browser, { width: 390, height: 844, theme: "dark" }),
    letter(browser, { width: 390, height: 844, theme: "high-contrast" }),
    letter(browser, { width: 1440, height: 900, theme: "light" }),
    photoAndText(browser, { width: 1440, height: 900, theme: "light" }),
    photoAndText(browser, { width: 390, height: 844, theme: "dark" }),
    limits(browser, { width: 390, height: 844 }),
    down(browser, { width: 390, height: 844 }),
    names(browser, { width: 390, height: 844 }),
  ]);
} finally {
  await browser.close();
}
process.exit(finish());
