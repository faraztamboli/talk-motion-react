/* eslint-env node */
// Journey M: without a connection (Deaf-first WP15, flag `offline_mode` on).
//   kept     in a conversation, what is being written is kept in the tab: after a reload it is
//            back in the typing box, the screen says where it came from, and nothing was sent or
//            said by bringing it back;
//   lost     the conversation's connection is cut: the screen says, before anyone taps, that Speak
//            now uses the device's own voice and that those words are not in the conversation;
//            Speak says them once on the device; when the connection is back nothing of it is
//            sent, and the next Speak goes to the server once, as always;
//   none     the device says it has no network: the conversation says so in its own words;
//   voice    a device with no voice of its own: Speak waits for the connection, the words are kept;
//   off      without the flag: nothing is kept, Speak waits, no service worker;
//   open     the app is opened with no connection at all (its own web server is stopped here, and
//            every call to the API fails): Show text, the phrase board and the Communication Pass
//            open from what the device kept; a page that was not kept says it needs a connection
//            and names the pages that work; back online it carries on by itself; with the flag
//            taken away the worker and everything it kept are removed.
// The device's voice is a stand-in (headless Chrome has none): what is checked is what the page
// asks a voice to say, not what a person hears. A real phone's voice, a phone that drops the page
// in the background, and a real network going away are for a person to check.
// Usage: node journey-m.mjs <webUrl> <outDir> <distDir>
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { FLAGS, axe, axeText, goto, launch, makeRecorder, makeServer, openPerson, recordText, returningPerson, sideways } from "./lib.mjs";

const [WEB, OUT, DIST] = process.argv.slice(2);
const recorder = makeRecorder("M", OUT);
const { record, note, finish } = recorder;

const TALK = { ...FLAGS, workspace: true, show_text: true, offline_mode: true };
const PAGES = { ...FLAGS, show_text: true, phrase_board: true, communication_pass: true, offline_mode: true };
const DRAFT = "Could you write the name of the medicine down for me?";
const WORDS = "Where is platform 4, please?";
const LINES = [
  "Good morning. What can I do for you today?",
  "This one is taken twice a day, with food.",
];
const PHRASES = [
  { id: "g1", phrase_set: "general", text: "Yes.", own: false },
  { id: "g2", phrase_set: "general", text: "Thank you.", own: false },
  { id: "m1", phrase_set: "mine", text: "I am Deaf. Please face me when you speak.", own: true },
];
const CARD = { version: 1, name: "Dana", methods: ["typing", "captions"], requests: ["face_me"], lines: [] };
const SPEAK_HERE = "Until then, Speak uses this device's own voice: those words are not added to the conversation.";
const SIZES = [[320, 568], [390, 844], [1440, 900]];

const typingBox = (page) => page.getByRole("textbox", { name: "Type what you want to say" });
const speakButton = (page) => page.getByRole("button", { name: "Speak", exact: true });
const connection = (page) => page.locator(".conv-connection").innerText().then((s) => s.trim());
const said = (page) => page.evaluate(() => window.__tmVoice.said);
const keptDraft = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem("tm_conv_draft") || "null"));
const online = (page, timeout = 45000) => page.waitForFunction(() => document.querySelector(".conv-connection")?.innerText.trim() === "You: Online", null, { timeout });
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
const onScreen = (locator) => locator.evaluate((el) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1;
});
// A one-letter word of the other person's sentence that can be tapped is narrower than 24 px;
// inside a sentence WCAG 2.5.8 excepts it, axe-core does not (see journey W). Only those are left out.
const sentenceWords = (violations) => violations
  .map((v) => (v.id === "target-size" ? { ...v, nodes: v.nodes.filter((n) => !/\.conv-text > \.conv-word/.test(n.target)) } : v))
  .filter((v) => v.id !== "target-size" || v.nodes.length > 0);
const checked = async (where, what, page) => {
  const found = sentenceWords(await axe(page));
  record(where, `${what}: no axe-core WCAG A/AA violation`, found.length === 0, axeText(found));
  record(where, `${what}: nothing scrolls sideways`, (await sideways(page)) <= 1);
};

// On a phone everything under the captions is one part that takes at most 40% of the screen and
// scrolls by itself (reviewed with WP4/WP5, W-4), so Speak may be below its edge. What is checked:
// the typing box is on the screen, and Speak comes onto it by scrolling that part, not the page.
const reach = async (where, what, page) => {
  record(where, `${what}: the typing box is on the screen`, await onScreen(typingBox(page)));
  const before = await onScreen(speakButton(page));
  await speakButton(page).scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  record(where, `${what}: Speak is on the screen, or comes onto it without the page itself scrolling`, (await onScreen(speakButton(page))) && (await page.evaluate(() => Math.round(scrollY))) === 0);
  if (!before) note(where, `${what}: Speak was below the edge of the part under the captions`, "that part scrolls by itself; the captions do not move");
};

/** Everything a page sends that carries the reply being written. */
function watchFor(context, word) {
  const carried = [];
  context.on("request", (r) => {
    if ((r.postData() || "").includes(word) || decodeURIComponent(r.url()).includes(word)) carried.push(r.url());
  });
  return carried;
}

// --------------------------------------------------------------------------- in a conversation

async function talk(browser, [width, height]) {
  const where = `talk ${width}`;
  const server = makeServer({ flags: TALK, preferences: returningPerson() });
  const { context, page } = await openPerson(browser, { width, height, server, voice: "local" });
  const carried = watchFor(context, "medicine");
  try {
    await goto(page, WEB, "/conversation/c1", ".conv-captions");
    await typingBox(page).waitFor();
    await online(page);

    // ---- kept
    await typingBox(page).fill(DRAFT);
    await page.waitForFunction((d) => JSON.parse(sessionStorage.getItem("tm_conv_draft") || "{}").text === d, DRAFT, { timeout: 5000 }).catch(() => {});
    const kept = await keptDraft(page);
    record(where, "what is being written is kept in this tab: the conversation, the time and the words, nothing else",
      kept?.c === "c1" && kept.text === DRAFT && kept.held === "" && Object.keys(kept).sort().join(",") === "at,c,held,text", JSON.stringify(kept));
    const elsewhere = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    record(where, "and nowhere else: not in the device's lasting storage, in no request, in nothing sent to the conversation",
      !elsewhere.includes("medicine") && carried.length === 0 && !JSON.stringify(server.sent).includes("medicine"), carried.join(" | "));

    const sentBefore = server.sent.length;
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".conv-captions");
    await typingBox(page).waitFor();
    await page.waitForFunction((d) => document.querySelector(".conv-kept__restored") && [...document.querySelectorAll("textarea")].some((el) => el.value === d), DRAFT, { timeout: 15000 }).catch(() => {});
    record(where, "after the page is loaded again the words are back in the typing box", (await typingBox(page).inputValue()) === DRAFT, await typingBox(page).inputValue());
    const row = page.locator(".conv-kept__restored");
    const rowText = (await row.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    record(where, "and the screen says where they came from, and that they were not sent or said", rowText.startsWith("Kept from before the page was reloaded. Not sent, and not said."), rowText);
    await online(page);
    server.say(1, LINES[0]);
    server.say(2, LINES[1]);
    await page.getByText(LINES[1]).first().waitFor();
    await page.waitForTimeout(400);
    const afterReload = server.sent.slice(sentBefore);
    record(where, "bringing them back sent nothing of them and said nothing",
      afterReload.every((m) => m.type !== "speak.confirm") && !JSON.stringify(afterReload).includes("medicine") && carried.length === 0 && (await said(page)).length === 0, [...new Set(afterReload.map((m) => m.type))].join(","));
    record(where, "Kept: the newest caption is whole on the screen, at 20 px or larger", (await newestWhole(page)).ok && (await newestWhole(page)).font >= 20, JSON.stringify({ ...(await newestWhole(page)), box: await captionBox(page) }));
    await reach(where, "Kept", page);
    await checked(where, "Kept", page);
    await recordText(recorder, where, "Kept: no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `M-kept-${width}.png`) });
    await row.getByRole("button", { name: "OK", exact: true }).click();
    await page.waitForTimeout(300);
    record(where, "OK takes the line away and leaves the words", (await page.locator(".conv-kept__restored").count()) === 0 && (await typingBox(page).inputValue()) === DRAFT);

    // ---- lost
    const roomOnline = await captionBox(page);
    const sentAtDrop = server.sent.length;
    server.socketDown = true;
    server.drop();
    const banner = page.locator(".conv-speak-here");
    await banner.waitFor({ timeout: 20000 });
    const bannerText = (await banner.innerText()).replace(/\s+/g, " ").trim();
    record(where, "connection cut: the screen says, before any tap, that Speak now uses this device's voice and that those words are not in the conversation",
      bannerText === `Connection lost. Reconnecting… ${SPEAK_HERE}`, bannerText);
    record(where, "the short line says so too", (await connection(page)) === "You: Reconnecting", await connection(page));
    record(where, "Speak can still be tapped, with the words still in the box", (await speakButton(page).isEnabled()) && (await typingBox(page).inputValue()) === DRAFT);
    await page.waitForTimeout(400);
    const lost = await newestWhole(page);
    const roomLost = await captionBox(page);
    record(where, "Lost: the newest caption is whole on the screen", lost.ok, JSON.stringify({ ...lost, box: roomLost }));
    note(where, "caption room in px", `connected ${roomOnline.height}, connection lost ${roomLost.height}`);
    await checked(where, "Lost", page);
    await recordText(recorder, where, "Lost: no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `M-lost-${width}.png`) });
    await reach(where, "Lost", page);
    record(where, "Lost: and the newest caption is still whole on the screen then", (await newestWhole(page)).ok, JSON.stringify(await newestWhole(page)));

    await speakButton(page).click();
    const panel = page.locator(".conv-said-here");
    await panel.waitFor({ timeout: 8000 });
    await panel.getByText("Said by this device only.", { exact: false }).waitFor({ timeout: 8000 }).catch(() => {});
    const spoken = await said(page);
    record(where, "Speak: the device's own voice is asked to say the words, once, with a voice that runs on the device",
      spoken.length === 1 && spoken[0].text === DRAFT && spoken[0].voice === "Device voice", JSON.stringify(spoken));
    const panelText = (await panel.innerText()).replace(/\s+/g, " ").trim();
    record(where, "the screen says they were said by this device only and are not in the conversation, with the words",
      panelText.includes("Said by this device only. It is not in the conversation.") && (await panel.locator("q").evaluate((el) => el.textContent)) === DRAFT, panelText);
    record(where, "the typing box is empty and nothing is kept any more", (await typingBox(page).inputValue()) === "" && (await keptDraft(page)) === null, JSON.stringify(await keptDraft(page)));
    record(where, "the words are not shown as a caption of the conversation", (await page.locator(".conv-captions").getByText(DRAFT).count()) === 0);
    await page.waitForTimeout(300);
    record(where, "Said: the newest caption is whole on the screen", (await newestWhole(page)).ok, JSON.stringify({ ...(await newestWhole(page)), box: await captionBox(page) }));
    await checked(where, "Said", page);
    await recordText(recorder, where, "Said: no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `M-said-${width}.png`) });

    server.socketDown = false;
    await online(page);
    await page.waitForTimeout(800);
    const back = server.sent.slice(sentAtDrop);
    record(where, "connection back: hello first, and nothing of those words is sent, so nothing is said a second time",
      back[0]?.type === "hello" && back.every((m) => m.type !== "speak.confirm") && !JSON.stringify(back).includes("medicine") && carried.length === 0, [...new Set(back.map((m) => m.type))].join(","));
    record(where, "the line about the connection is gone; what was said here stays until it is dismissed", (await page.locator(".conv-speak-here").count()) === 0 && (await panel.isVisible()));
    await panel.getByRole("button", { name: "Dismiss", exact: true }).click();
    await typingBox(page).fill("Thank you.");
    await speakButton(page).click();
    await page.getByText("Thank you.").first().waitFor({ timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(500);
    const confirms = server.sent.filter((m) => m.type === "speak.confirm");
    record(where, "connected: Speak goes to the conversation once, with an id of its own, and the device's voice is not used",
      confirms.length === 1 && confirms[0].payload.text === "Thank you." && typeof confirms[0].payload.client_msg_id === "string" && confirms[0].payload.client_msg_id.length > 8 && (await said(page)).length === 1, JSON.stringify(confirms.map((m) => m.payload)));

    // ---- none: the device says there is no network
    server.socketDown = true;
    await context.setOffline(true);
    server.drop();
    const none = page.locator(".conv-no-internet");
    await none.waitFor({ timeout: 20000 });
    const noneText = (await none.innerText()).replace(/\s+/g, " ").trim();
    record(where, "no network: the conversation says so in its own words, and what Speak does meanwhile",
      noneText === "No internet connection. Captions have stopped. Until it is back, Speak uses this device's own voice: those words are not added to the conversation.", noneText);
    record(where, "and the app's own line is not shown as well", (await page.locator(".tm-offline").count()) === 0);
    await page.waitForTimeout(400);
    record(where, "No network: the newest caption is whole on the screen", (await newestWhole(page)).ok, JSON.stringify({ ...(await newestWhole(page)), box: await captionBox(page) }));
    await checked(where, "No network", page);
    await recordText(recorder, where, "No network: no text is cut off", page);
    await page.screenshot({ path: path.join(OUT, `M-no-network-${width}.png`) });
    await context.setOffline(false);
    server.socketDown = false;
    await online(page);
    record(where, "network back: the conversation is connected again and the line is gone", (await page.locator(".conv-no-internet").count()) === 0 && (await page.locator(".conv-speak-here").count()) === 0);
  } catch (ex) {
    record(where, "the conversation works to the end", false, ex.message.split("\n")[0]);
    await page.screenshot({ path: path.join(OUT, `M-talk-stopped-${width}.png`) }).catch(() => {});
  } finally {
    await context.close();
  }
}

/** A device with no voice of its own: nothing is promised, Speak waits, the words are kept. */
async function noVoice(browser) {
  const where = "no voice";
  const server = makeServer({ flags: TALK, preferences: returningPerson() });
  const { context, page } = await openPerson(browser, { width: 390, height: 844, server, voice: "none" });
  try {
    await goto(page, WEB, "/conversation/c1", ".conv-captions");
    await typingBox(page).waitFor();
    await online(page);
    await typingBox(page).fill(DRAFT);
    server.socketDown = true;
    server.drop();
    await page.waitForFunction(() => document.querySelector(".conv-connection")?.innerText.trim() === "You: Reconnecting", null, { timeout: 20000 });
    await page.waitForTimeout(500);
    const text = (await page.locator(".conv-root .ant-alert").first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    record(where, "connection cut: the screen says it is reconnecting, and does not promise a voice", text === "Connection lost. Reconnecting…" && (await page.locator(".conv-speak-here").count()) === 0, text);
    record(where, "Speak waits for the connection", await speakButton(page).isDisabled());
    record(where, "and the words are kept", (await keptDraft(page))?.text === DRAFT && (await typingBox(page).inputValue()) === DRAFT);
    record(where, "nothing was said and nothing sent", (await said(page)).length === 0 && server.sent.every((m) => m.type !== "speak.confirm"));
    await page.screenshot({ path: path.join(OUT, "M-no-voice-390.png") });
  } catch (ex) {
    record(where, "a device with no voice works to the end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

/** Without the flag everything is as before. */
async function flagOff(browser) {
  const where = "flag off";
  const server = makeServer({ flags: { ...FLAGS, workspace: true, show_text: true }, preferences: returningPerson() });
  const { context, page } = await openPerson(browser, { width: 390, height: 844, server, voice: "local" });
  try {
    await goto(page, WEB, "/conversation/c1", ".conv-captions");
    await typingBox(page).waitFor();
    await online(page);
    await typingBox(page).fill(DRAFT);
    await page.waitForTimeout(600);
    record(where, "what is being written is not kept in any storage", (await keptDraft(page)) === null && !(await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))).includes("medicine"));
    server.socketDown = true;
    server.drop();
    await page.waitForFunction(() => document.querySelector(".conv-connection")?.innerText.trim() === "You: Reconnecting", null, { timeout: 20000 });
    await page.waitForTimeout(500);
    const text = (await page.locator(".conv-root .ant-alert").first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    record(where, "connection cut: the words on the screen are the ones from before", text === "Connection lost. Reconnecting…", text);
    record(where, "Speak waits for the connection; the device's voice is not offered", (await speakButton(page).isDisabled()) && (await page.locator(".conv-speak-here").count()) === 0 && (await said(page)).length === 0);
    server.socketDown = false;
    await page.reload({ waitUntil: "domcontentloaded" });
    await typingBox(page).waitFor();
    await page.waitForTimeout(800);
    record(where, "after a reload the typing box is empty, as before", (await typingBox(page).inputValue()) === "" && (await page.locator(".conv-kept__restored").count()) === 0);
    const device = await page.evaluate(async () => ({
      workers: (await navigator.serviceWorker.getRegistrations()).length,
      caches: (await caches.keys()).filter((n) => n.startsWith("tm-offline-")).length,
      flags: localStorage.getItem("tm_flags_last"),
      mark: document.documentElement.getAttribute("data-tm-offline-shell"),
    }));
    record(where, "no service worker, nothing kept by one, no copy of the flags", device.workers === 0 && device.caches === 0 && device.flags === null && device.mark === null, JSON.stringify(device));
  } catch (ex) {
    record(where, "the flag off works to the end", false, ex.message.split("\n")[0]);
  } finally {
    await context.close();
  }
}

// --------------------------------------------------------------------------- opened with no connection

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".wasm": "application/wasm", ".woff2": "font/woff2" };

/** The build on a web server of its own that can be stopped and started again at the same address. */
function ownWebServer(dist) {
  let port = 0;
  let server = null;
  const asked = [];
  const handler = (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
    asked.push(pathname);
    const file = path.normalize(path.join(dist, pathname));
    const found = file.startsWith(dist + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile();
    if (!found && path.extname(file)) {
      res.writeHead(404).end();
      return;
    }
    const send = found ? file : path.join(dist, "index.html");
    res.writeHead(200, { "Content-Type": TYPES[path.extname(send)] || "application/octet-stream", "Cache-Control": "no-cache" });
    fs.createReadStream(send).pipe(res);
  };
  return {
    asked,
    async start() {
      server = http.createServer(handler);
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", resolve);
      });
      port = server.address().port;
      return `http://127.0.0.1:${port}`;
    },
    async stop() {
      if (!server) return;
      const closing = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections();
      await closing;
      server = null;
    },
  };
}

const offlineNotice = (page) => page.locator(".tm-offline");
const links = (locator) => locator.getByRole("link").evaluateAll((els) => els.map((a) => `${a.textContent.trim()}>${a.getAttribute("href")}`).join("|"));
const stageWords = (page) => page.getByRole("group", { name: "The words you are showing" });
const device = (page) => page.evaluate(async () => {
  const names = (await caches.keys()).filter((n) => n.startsWith("tm-offline-"));
  const kept = [];
  for (const name of names) for (const request of await (await caches.open(name)).keys()) kept.push(new URL(request.url).pathname + new URL(request.url).search);
  return {
    workers: (await navigator.serviceWorker.getRegistrations()).map((r) => new URL((r.active || r.waiting || r.installing).scriptURL).pathname),
    controlled: Boolean(navigator.serviceWorker.controller),
    caches: names,
    kept: kept.sort(),
    flags: JSON.parse(localStorage.getItem("tm_flags_last") || "null"),
    mark: document.documentElement.getAttribute("data-tm-offline-shell"),
  };
});

async function openWithoutConnection(browser) {
  if (!DIST || !fs.existsSync(path.join(DIST, "sw.js")) || !fs.existsSync(path.join(DIST, "offline-files.json"))) {
    record("open", "the build has the service worker and its list of files", false, `no sw.js or offline-files.json in ${DIST}`);
    return;
  }
  const list = JSON.parse(fs.readFileSync(path.join(DIST, "offline-files.json"), "utf8"));
  const bytes = list.files.reduce((n, f) => n + fs.statSync(path.join(DIST, f)).size, 0);
  note("open", "what the build asks a device to keep", `${list.files.length} program files, ${bytes} bytes, and the app's page`);
  const web = ownWebServer(DIST);
  const url = await web.start();

  const people = await Promise.all(SIZES.map(async ([width, height]) => {
    const server = makeServer({ flags: PAGES, preferences: returningPerson(), phrases: PHRASES, pass: CARD });
    // The device's own flag overrides are not set: every flag is the server's, as for a real person.
    const { context, page } = await openPerson(browser, { width, height, server, account: "1", ownFlags: false });
    // The classic connection too is gone when there is no connection.
    const net = { down: false };
    await context.routeWebSocket(/^wss?:\/\/localhost:\d+/, (ws) => {
      if (net.down) ws.close({ code: 1012, reason: "down" });
      else ws.connectToServer();
    });
    return { where: `open ${width}`, width, server, context, page, net, alive: true };
  }));
  const each = (what, step) => Promise.all(people.filter((p) => p.alive).map(async (p) => {
    try {
      await step(p);
    } catch (ex) {
      p.alive = false;
      record(p.where, `${what}: works to the end`, false, ex.message.split("\n")[0]);
      await p.page.screenshot({ path: path.join(OUT, `M-open-stopped-${p.width}.png`) }).catch(() => {});
    }
  }));

  try {
    // ---- with a connection: the device is made ready
    await each("made ready", async (p) => {
      const { where, page, server } = p;
      await goto(page, url, "/dashboard", ".tm-first__primary");
      await page.waitForSelector('html[data-tm-offline-shell="ready"]', { timeout: 90000, state: "attached" });
      const d = await device(page);
      const want = [...list.files, "/index.html"].sort();
      record(where, "one service worker, TalkMotion's own", d.workers.join(",") === "/sw.js", JSON.stringify(d.workers));
      record(where, "the device keeps the app's page and exactly the files on the build's list, nothing else", JSON.stringify(d.kept) === JSON.stringify(want), `${d.kept.length} kept, ${want.length} wanted; not wanted: ${d.kept.filter((k) => !want.includes(k)).slice(0, 5).join(" ")}`);
      record(where, "the flags as the server gave them are kept for this account: the account's id, the time, true or false per flag",
        d.flags?.u === "1" && d.flags.flags.offline_mode === true && Object.keys(d.flags).sort().join(",") === "at,flags,u" && Object.values(d.flags.flags).every((v) => typeof v === "boolean"), JSON.stringify(d.flags));
      // each page once with a connection: the phrase board and the card keep their own copy (WP9, WP10)
      const passBefore = server.passCalls.length;
      await goto(page, url, "/phrases", ".sfm-phrases-page h1");
      await page.locator(".sfm-tiles .sfm-tile").first().waitFor({ timeout: 15000 });
      await goto(page, url, "/pass", ".tm-pass-page h1");
      await page.getByText("My name is Dana.").first().waitFor({ timeout: 15000 });
      record(where, "with the worker in place the page is the worker's, and the server is still asked as before", (await device(page)).controlled && server.passCalls.length > passBefore);
    });

    // ---- the server cannot be reached; the device still believes it has a network
    await web.stop();
    people.forEach((p) => {
      p.server.offline = true;
      p.server.socketDown = true;
      p.net.down = true;
    });
    await each("server gone", async (p) => {
      const { where, width, context } = p;
      await p.page.close();
      const page = await context.newPage(); // as when the app is opened again later
      p.page = page;
      await goto(page, url, "/show", ".tm-show-page h1");
      const box = page.getByRole("textbox", { name: "What do you want to show?" });
      await box.fill(WORDS);
      await page.getByRole("button", { name: "Show it large", exact: true }).click();
      await stageWords(page).waitFor({ timeout: 8000 });
      record(where, "server gone: Show text opens and shows words large", (await stageWords(page).innerText()).trim() === WORDS);
      await page.keyboard.press("Escape");
      record(where, "the device has not said it is offline, so no line claims so", (await offlineNotice(page).count()) === 0);

      await goto(page, url, "/phrases", ".sfm-phrases-page h1");
      await page.locator(".sfm-tiles .sfm-tile").first().waitFor({ timeout: 15000 });
      const line = await page.locator(".sfm-board-note", { hasText: "kept on this device" }).first().innerText({ timeout: 15000 }).catch(() => "");
      record(where, "server gone: the phrase board opens with the phrases kept on this device, and says so", /kept on this device/.test(line) && (await page.locator(".sfm-tiles .sfm-tile").count()) > 0, line);

      await goto(page, url, "/pass", ".tm-pass-page h1");
      await page.getByText("My name is Dana.").first().waitFor({ timeout: 15000 });
      record(where, "server gone: the Communication Pass opens with the card kept on this device, and says so", await page.getByText("This is the card kept on this device. It could not be loaded just now.").isVisible().catch(() => false));

      // a page that needs the server: it says so, and names the pages that work
      await page.goto(`${url}/dashboard`, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.getByText("We can't reach the TalkMotion server").waitFor({ timeout: 60000 });
      const wall = offlineNotice(page);
      await wall.waitFor({ timeout: 5000 }).catch(() => {});
      const wallText = (await wall.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
      record(where, "server gone: Home says it cannot reach the server, and names the pages that work, as links",
        wallText.startsWith("Some pages work without the server. These work on this device:") && (await links(wall)) === "Show text>/show|My phrases>/phrases|Communication Pass>/pass", `${wallText} [${await links(wall)}]`);
      const foundWall = await axe(page);
      record(where, "Server gone, Home: no axe-core WCAG A/AA violation", foundWall.length === 0, axeText(foundWall));
      record(where, "Server gone, Home: nothing scrolls sideways", (await sideways(page)) <= 1);
      await recordText(recorder, where, "Server gone, Home: no text is cut off", page);
      await page.screenshot({ path: path.join(OUT, `M-server-gone-home-${width}.png`), fullPage: true });
      await wall.getByRole("link", { name: "Show text" }).click();
      await page.locator(".tm-show-page h1").waitFor({ timeout: 15000 });
      record(where, "and such a link opens its page", new URL(page.url()).pathname === "/show");
    });

    // ---- the device says it has no network
    await each("no network", async (p) => {
      const { where, width, context, page } = p;
      await context.setOffline(true);
      await goto(page, url, "/show", ".tm-show-page h1");
      const notice = offlineNotice(page);
      await notice.waitFor({ timeout: 15000 });
      const text = (await notice.innerText()).replace(/\s+/g, " ").trim();
      record(where, "no network: Show text opens, and a line says there is no connection, that this page works and which others do",
        text.startsWith("No internet connection. This page still works. So do:") && (await links(notice)) === "My phrases>/phrases|Communication Pass>/pass", `${text} [${await links(notice)}]`);
      const found = await axe(page);
      record(where, "No network, Show text: no axe-core WCAG A/AA violation", found.length === 0, axeText(found));
      record(where, "No network, Show text: nothing scrolls sideways", (await sideways(page)) <= 1);
      await recordText(recorder, where, "No network, Show text: no text is cut off", page);
      const targets = await notice.getByRole("link").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
      record(where, "each link in the line is at least 24 px high", targets.every((h) => h >= 24), JSON.stringify(targets));
      const high = await notice.evaluate((el) => [Math.round(el.getBoundingClientRect().height), innerHeight]);
      record(where, "the line leaves the page the screen: it takes less than a quarter of it", high[0] < high[1] / 4, `${high[0]} of ${high[1]} px`);
      await page.screenshot({ path: path.join(OUT, `M-no-network-show-${width}.png`), fullPage: true });

      await notice.getByRole("link", { name: "My phrases" }).click();
      await page.locator(".sfm-tiles .sfm-tile").first().waitFor({ timeout: 15000 });
      record(where, "no network: its link opens the phrase board with the kept phrases", new URL(page.url()).pathname === "/phrases" && (await links(offlineNotice(page))) === "Show text>/show|Communication Pass>/pass", await links(offlineNotice(page)));
      await page.screenshot({ path: path.join(OUT, `M-no-network-phrases-${width}.png`), fullPage: true });

      await offlineNotice(page).getByRole("link", { name: "Communication Pass" }).click();
      await page.getByText("My name is Dana.").first().waitFor({ timeout: 15000 });
      record(where, "no network: and the Communication Pass with the kept card", new URL(page.url()).pathname === "/pass");
      const foundPass = await axe(page);
      record(where, "No network, Communication Pass: no axe-core WCAG A/AA violation", foundPass.length === 0, axeText(foundPass));
      await page.screenshot({ path: path.join(OUT, `M-no-network-pass-${width}.png`), fullPage: true });

      // a page whose program file the device did not keep
      await page.goto(`${url}/me/accessibility`, { waitUntil: "domcontentloaded", timeout: 60000 });
      const needs = page.locator(".tm-offline-page");
      await needs.waitFor({ timeout: 30000 });
      const needsText = (await needs.innerText()).replace(/\s+/g, " ").trim();
      record(where, "no network: a page that was not kept says it needs a connection, names the pages that work and offers to try again",
        needsText.startsWith("This page needs an internet connection It could not be loaded, and opens by itself when the connection is back. These work without a connection:") && (await links(needs)) === "Show text>/show|My phrases>/phrases|Communication Pass>/pass" && (await needs.getByRole("button", { name: "Try again", exact: true }).isVisible()), `${needsText} [${await links(needs)}]`);
      record(where, "and not that something went wrong", !/Something went wrong/i.test(await page.locator("body").innerText()));
      const foundNeeds = await axe(page);
      record(where, "No network, page not kept: no axe-core WCAG A/AA violation", foundNeeds.length === 0, axeText(foundNeeds));
      record(where, "No network, page not kept: nothing scrolls sideways", (await sideways(page)) <= 1);
      await recordText(recorder, where, "No network, page not kept: no text is cut off", page);
      await page.screenshot({ path: path.join(OUT, `M-no-network-page-${width}.png`), fullPage: true });
    });

    // ---- the connection is back
    await web.start();
    people.forEach((p) => {
      p.server.offline = false;
      p.server.socketDown = false;
      p.net.down = false;
    });
    await each("back", async (p) => {
      const { where, context, page } = p;
      await context.setOffline(false);
      await page.locator(".tm-offline-page").waitFor({ state: "detached", timeout: 30000 }).catch(() => {});
      await page.getByRole("heading", { level: 1 }).first().waitFor({ timeout: 30000 }).catch(() => {});
      const body = (await page.locator("body").innerText()).replace(/\s+/g, " ");
      record(where, "network back: the page that could not be loaded opens by itself, and the lines are gone",
        (await page.locator(".tm-offline-page").count()) === 0 && (await offlineNotice(page).count()) === 0 && new URL(page.url()).pathname === "/me/accessibility" && !/needs an internet connection|Something went wrong/i.test(body), body.slice(0, 160));
    });

    // ---- the flag is taken away: the worker and what it kept are removed
    people.forEach((p) => p.server.setFlags({ ...PAGES, offline_mode: false }));
    await each("flag taken away", async (p) => {
      const { where, page } = p;
      await page.goto(`${url}/show`, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.locator(".tm-show-page h1").waitFor({ timeout: 30000 });
      await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistrations()).length === 0 && !localStorage.getItem("tm_flags_last"), null, { timeout: 30000 }).catch(() => {});
      const d = await device(page);
      record(where, "flag taken away: the worker is removed, with every file it kept and the copy of the flags", d.workers.length === 0 && d.caches.length === 0 && d.flags === null && d.mark === null, JSON.stringify({ ...d, kept: d.kept.length }));
    });
    await web.stop();
    await each("flag taken away, no connection", async (p) => {
      const { where, page } = p;
      const opened = await page.goto(`${url}/show`, { waitUntil: "domcontentloaded", timeout: 20000 }).then(() => true, () => false);
      record(where, "and then, with no connection, the app does not open: nothing was left on the device", !opened);
    });
  } finally {
    await web.stop().catch(() => {});
    await Promise.all(people.map((p) => p.context.close().catch(() => {})));
  }
}

const browser = await launch();
try {
  await Promise.all([
    ...SIZES.map((size) => talk(browser, size)),
    noVoice(browser),
    flagOff(browser),
    openWithoutConnection(browser),
  ]);
  note("all", "what a person still has to check", "a real phone's own voice saying the words; a phone that drops the page in the background; a real network going away and coming back; a screen reader reading the lines");
} finally {
  await browser.close();
}
process.exit(finish());
