/* eslint-env node */
// Caption readability on small phones (WP4/WP5 review: A-6b and R-LAYOUT, P1).
// Opens a conversation at 320 x 568, 375 x 667, 390 x 664 and 667 x 375 with a simulated
// conversation socket, and measures what a person can read: the lines of the newest caption that
// lie fully inside the screen, inside every scrolling box around it and clear of any fixed bar.
// Fails when, at the top of the page, the newest caption shows fewer than two of its lines (or
// all of them when it has fewer), or the caption area shows less than 120 px, in any of:
//   A  the interpreter notice open and reply suggestions showing,
//   B  the notice closed and suggestions showing,
//   H  suggestions hidden with "Hide" (they must come back with "Suggestions (3)"),
//   D  suggestions dismissed with "Not these",
//   NEW the page scrolled to the bottom (the person at the typing box, no keyboard) and then a
//       new caption arrives, without any scrolling by the check (reviewer W-4),
// for caption size A+ and A+++, a short and a long conversation, flags off and on, and the
// interface's extra-large text (flags on). Also fails on sideways scrolling, when caption size
// does not change the captions, when the interface text size changes them, and (UP, reviewer
// W-7) when a new caption moves a caption box the person scrolled up to read, or arrives there
// with no visible sign of it.
// Reported, not failed: BOT, the page at the bottom before the new caption.
// The on-screen keyboard is modelled as iOS Safari shows it: the page is not resized, the bottom
// 260 px (210 px on a phone on its side) are covered, and the visible area moves up just enough
// to show the focused typing box (the page scrolls first if it can). The page is told, as a
// real browser tells it, through window.visualViewport (height and offsetTop), with "resize" and
// "scroll" events; the keyboard itself is not drawn.
//   KNEW the typing box focused, keyboard open, and a new caption arrives while focus stays in
//        the typing box (user request: incoming captions readable while typing). Fails like NEW.
// Reported, not failed: K, the same before the new caption.
// AUDIO_INTENT=1: the flags-on scenarios run with the audio bar (the server says audio_intent in
// hello.ack, as the API does with the flag on), listening started from the bar's "Start
// listening" before anything is measured; names start with "aud-". Captions carry the API's
// acceptance result, "accepted"; with AUDIO_UNCLEAR=1 too, every caption is "uncertain" (the
// newest then shows its review buttons: the tallest a caption gets), names "audx-".
// Desktop Chrome with phone emulation; not a real phone and no screen reader.
// Usage: node caption-checks.mjs <webUrl> <outDir>
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const [WEB, OUT] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error("Google Chrome not found. Install it or set CHROME_PATH.");
  return found;
}

const KB_PORTRAIT = Number(process.env.KB_PORTRAIT || 260);
const KB_LANDSCAPE = Number(process.env.KB_LANDSCAPE || 210);
const WHILE_TYPING = "Please sit anywhere you like, by the window is fine.";
const SIZES = process.env.CAPTION_SIZES ? JSON.parse(process.env.CAPTION_SIZES) : [[320, 568], [375, 667], [390, 664], [667, 375]];
const FLAGS_OFF = { conversation_v2: true };
const AUDIO = process.env.AUDIO_INTENT === "1";
const UNCLEAR = AUDIO && process.env.AUDIO_UNCLEAR === "1";
// What the API adds to each speech caption with audio_intent on (AUD-4 acceptance).
const ACCEPTANCE = AUDIO
  ? { acceptance: UNCLEAR ? { outcome: "uncertain", reasons: ["low_confidence"], policy: "aud4-4" } : { outcome: "accepted", reasons: [], policy: "aud4-4" } }
  : {};
const FLAGS_ON = { conversation_v2: true, preferences: true, theme_choice: true, launcher: true, destinations: true, sign_input: true, ...(AUDIO ? { audio_intent: true } : {}) };
const SHORT = ["Where is the lift?", "It is on the left, after the pharmacy and the cafe.", "Do you need anything else?"];
const LONG = [
  ...Array.from({ length: 29 }, (_, i) => (i % 3 === 2 ? `Line ${i + 1}: thank you for waiting, we are nearly ready for you.` : `Line ${i + 1}: okay.`)),
  "The appointment has moved to Thursday at half past three, so please bring your letter, your medication list and the form from the front desk with you.",
];
const SUGGESTIONS = ["Thank you, that helps.", "Could you show me on the map?", "Can you write that down for me?"];
const ARRIVING = "Your table is ready now, please follow me to the back of the room.";
const LATER = "Here is the menu.";

const env = (type, payload) => JSON.stringify({ id: "x", type, conversation_id: "c1", payload });
const HELLO = env("hello.ack", {
  participant_id: "me", role: "primary", display_name: "Me", is_owner: true,
  conversation: { mode: "two_device", settings: {}, spoken_language: "en" },
  asr_provider: "browser", asr_server_side: false, tts_provider: "browser", llm_available: true, audio_intent: AUDIO,
  participants: [
    { participant_id: "me", role: "primary", display_name: "Me", online: true },
    { participant_id: "pat", role: "partner", display_name: "Pat", online: true },
  ],
});

function measure([kb, pan] = [0, 0]) {
  const vh = window.innerHeight - kb;
  const vw = window.innerWidth;
  let coverTop = 0;
  let coverBottom = kb ? Infinity : vh; // with the keyboard, the bottom bars are under it
  const probes = [[5, 2, true], [vw / 2, 2, true], [vw - 5, 2, true]];
  if (!kb) probes.push([vw / 2, vh - 2, false]);
  for (const [x, y, atTop] of probes) {
    for (let n = document.elementFromPoint(x, y); n && n !== document.body; n = n.parentElement) {
      const pos = getComputedStyle(n).position;
      if (pos === "fixed" || pos === "sticky") {
        // A bar across the screen (top bar, tab bar), not a side menu running its full height.
        const r = n.getBoundingClientRect();
        if (r.width < vw * 0.5 || r.height > vh * 0.4) continue;
        if (atTop) coverTop = Math.max(coverTop, r.bottom);
        else coverBottom = Math.min(coverBottom, r.top);
        break;
      }
    }
  }
  const caps = document.querySelector(".conv-captions");
  if (!caps) return null;
  const cb = caps.getBoundingClientRect();
  let top = cb.top, bot = cb.bottom, left = cb.left, right = cb.right;
  for (let n = caps.parentElement; n && n !== document.body; n = n.parentElement) {
    const s = getComputedStyle(n);
    const b = n.getBoundingClientRect();
    if (/(auto|scroll|hidden|clip)/.test(s.overflowY)) { top = Math.max(top, b.top); bot = Math.min(bot, b.bottom); }
    if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) { left = Math.max(left, b.left); right = Math.min(right, b.right); }
  }
  top = Math.max(top, pan, coverTop); bot = Math.min(bot, pan + vh, coverBottom); left = Math.max(left, 0); right = Math.min(right, vw);
  const lines = (el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const rows = [];
    for (const q of r.getClientRects()) {
      if (q.width < 1 || q.height < 1) continue;
      const row = rows.find((x) => Math.abs(x.top - q.top) < 3);
      if (row) { row.bottom = Math.max(row.bottom, q.bottom); row.left = Math.min(row.left, q.left); row.right = Math.max(row.right, q.right); }
      else rows.push({ top: q.top, bottom: q.bottom, left: q.left, right: q.right });
    }
    return rows;
  };
  const inside = (q) => q.top >= top - 1 && q.bottom <= bot + 1 && q.left >= left - 1 && q.right <= right + 1;
  const items = [...document.querySelectorAll(".conv-caption")];
  const last = items.at(-1);
  const text = last?.querySelector(".conv-text") || last;
  const rows = text ? lines(text) : [];
  return {
    visiblePx: Math.max(0, Math.round(bot - top)),
    lines: rows.length,
    linesVisible: rows.filter(inside).length,
    fontPx: text ? parseFloat(getComputedStyle(text).fontSize) : null,
    overflowX: document.documentElement.scrollWidth > vw + 1,
  };
}

function apiStub(flags, prefs) {
  const me = { id: 1, username: "signer", email: "signer@example.test", display_name: "Sam", flags, orgs: [] };
  return (route) => {
    const p = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, "");
    let body = {};
    if (p === "/me") body = me;
    else if (p === "/me/flags") body = flags;
    else if (p === "/me/preferences" && prefs) body = { saved: true, preferences: { version: 1, ...prefs }, updated_at: "2026-12-18T00:00:00Z" };
    else if (p === "/conversations") body = { items: [], total: 0 };
    else if (p === "/phrases" || p.startsWith("/voices")) body = [];
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  };
}

const scenarios = [];
for (const on of AUDIO ? [true] : [false, true])
  for (const [w, h] of SIZES)
    for (const size of ["m", "xl"])
      for (const talk of ["short", "long"]) scenarios.push({ on, w, h, size, talk, ui: "m" });
for (const [w, h] of SIZES.filter(([width]) => width < 400)) for (const talk of ["short", "long"]) scenarios.push({ on: true, w, h, size: "m", talk, ui: "xl" });

const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
const results = [];
const failures = [];
try {
  for (const s of scenarios) {
    const flags = s.on ? FLAGS_ON : FLAGS_OFF;
    const prefs = s.on ? { accessibility: { caption_size: s.size, text_size: s.ui } } : null;
    const context = await browser.newContext({
      viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    });
    await context.addInitScript(([f, size]) => {
      localStorage.setItem("token", "tok-signer");
      localStorage.setItem("tm_access_token", "api-tok-signer");
      localStorage.setItem("tm_refresh_token", "refresh-tok-signer");
      localStorage.setItem("tm_flags", f);
      localStorage.setItem("tm_conv_text_size", size);
      // The simulated on-screen keyboard, reported the way browsers report a real one.
      window.__tmKeyboard = { kb: 0, pan: 0 };
      const vvp = window.VisualViewport && window.VisualViewport.prototype;
      if (vvp) {
        const height = Object.getOwnPropertyDescriptor(vvp, "height");
        const offsetTop = Object.getOwnPropertyDescriptor(vvp, "offsetTop");
        Object.defineProperty(vvp, "height", { configurable: true, get() { return window.__tmKeyboard.kb ? window.innerHeight - window.__tmKeyboard.kb : height.get.call(this); } });
        Object.defineProperty(vvp, "offsetTop", { configurable: true, get() { return window.__tmKeyboard.kb ? window.__tmKeyboard.pan : offsetTop.get.call(this); } });
      }
      class FakeRecognition extends EventTarget { start() {} stop() {} abort() {} }
      window.SpeechRecognition = FakeRecognition;
      window.webkitSpeechRecognition = FakeRecognition;
    }, [JSON.stringify(flags), s.size]);
    await context.route(/https:\/\/(i\.ytimg\.com|www\.googleapis\.com|www\.youtube\.com|js\.stripe\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\/.*/, (r) => r.fulfill({ status: 204, body: "" }));
    await context.route(/\/api\/v1\//, apiStub(flags, prefs));
    // Only the simulated conversation socket is answered; every other socket is closed.
    await context.routeWebSocket((url) => !/\/ws\/conversations\//.test(url.href), (ws) => ws.close());
    const page = await context.newPage();
    let sock = null;
    await page.routeWebSocket(/\/ws\/conversations\//, (ws) => {
      sock = ws;
      ws.onMessage((raw) => {
        const m = JSON.parse(String(raw));
        if (m.type === "hello") ws.send(HELLO);
        if (m.type === "draft.request" && m.payload?.kind === "predictive_replies") {
          ws.send(env("draft.suggestions", { kind: "predictive_replies", request_id: m.payload.request_id, draft_id: "d1", available: true, items: SUGGESTIONS.map((text) => ({ text })) }));
        }
      });
    });
    await page.goto(`${WEB}/conversation/c1`, { waitUntil: "domcontentloaded", timeout: 240000 });
    await page.waitForSelector(".conv-captions", { timeout: 60000 });
    await page.waitForTimeout(800);
    let id = 1;
    for (const line of s.talk === "long" ? LONG : SHORT) {
      sock?.send(env("utterance.final", { id: id++, participant_id: "pat", source: "speech", modality: "speech_browser", ...ACCEPTANCE, text: line, spoken_ts: "2026-12-18T10:00:00Z" }));
      await page.waitForTimeout(s.talk === "long" ? 60 : 300);
    }
    await page.waitForTimeout(1800);
    if (!(await page.locator(".conv-chips").count())) {
      await page.getByRole("button", { name: /Suggest/ }).first().click({ timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(800);
    }
    if (AUDIO) {
      await page.locator(".conv-audio-bar__action").filter({ hasText: "Start listening" }).first().click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(500);
    }
    const name = `${UNCLEAR ? "audx-" : AUDIO ? "aud-" : ""}${s.on ? "on" : "off"}-${s.w}x${s.h}-${s.size}${s.ui === "xl" ? "-uiXL" : ""}-${s.talk}`;
    const atTop = async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(150);
      return page.evaluate(measure, [0, 0]);
    };
    const states = {};
    states.A = await atTop();
    await page.screenshot({ path: path.join(OUT, `captions-${name}-A.png`) });
    await page.locator(".conv-interpreter .ant-alert-close-icon").click({ timeout: 1500 }).catch(() => {});
    await page.waitForTimeout(300);
    states.B = await atTop();
    states.chips = await page.locator(".conv-chips").count();
    const KB = s.w > s.h ? KB_LANDSCAPE : KB_PORTRAIT;
    // The keyboard opens on the typing box: scroll the page if it can, then move the visible
    // area up just enough to show the box (at most the keyboard's height), as iOS Safari does.
    const typingView = () =>
      page.evaluate((kb) => {
        const ta = document.querySelector(".conv-tray textarea");
        if (!ta) return [kb, 0];
        const want = window.innerHeight - kb - 8;
        let r = ta.getBoundingClientRect();
        if (r.bottom > want || r.top < 0) window.scrollBy(0, r.bottom - want);
        r = ta.getBoundingClientRect();
        const pan = Math.max(0, Math.min(kb, Math.round(r.bottom + 8 - (window.innerHeight - kb))));
        window.__tmKeyboard = { kb, pan };
        window.visualViewport?.dispatchEvent(new Event("resize"));
        window.visualViewport?.dispatchEvent(new Event("scroll"));
        return [kb, pan];
      }, KB);
    await page.locator(".conv-tray textarea").focus().catch(() => {});
    await page.waitForTimeout(150);
    const kView = await typingView();
    await page.waitForTimeout(150);
    states.K = await page.evaluate(measure, kView);
    sock?.send(env("utterance.final", { id: id++, participant_id: "pat", source: "speech", modality: "speech_browser", ...ACCEPTANCE, text: WHILE_TYPING, spoken_ts: "2026-12-18T10:00:30Z" }));
    await page.waitForTimeout(600);
    states.KNEWfocus = await page.evaluate(() => document.activeElement?.tagName === "TEXTAREA");
    states.KNEWtext = await page.evaluate(() => [...document.querySelectorAll(".conv-caption .conv-text")].at(-1)?.textContent || "");
    const view = await typingView();
    await page.waitForTimeout(150);
    states.KNEW = await page.evaluate(measure, view);
    // What the person sees: the band above the keyboard.
    await page.screenshot({ path: path.join(OUT, `captions-${name}-KNEW.png`), clip: { x: 0, y: view[1], width: s.w, height: s.h - view[0] } });
    await page.evaluate(() => {
      document.activeElement?.blur();
      window.__tmKeyboard = { kb: 0, pan: 0 };
      window.visualViewport?.dispatchEvent(new Event("resize"));
    });
    if (await page.locator(".conv-chips-hide").count()) {
      await page.locator(".conv-chips-hide").click();
      await page.waitForTimeout(300);
      states.H = await atTop();
      states.Hrestore = await page.locator(".conv-chips-show").count();
      await page.locator(".conv-chips-show").click().catch(() => {});
      await page.waitForTimeout(300);
    } else {
      states.H = null;
    }
    await page.getByRole("button", { name: "Not these" }).first().click({ timeout: 1500 }).catch(() => {});
    await page.waitForTimeout(300);
    states.D = await atTop();
    await page.screenshot({ path: path.join(OUT, `captions-${name}-D.png`) });
    // W-4: at the typing box (page at the bottom, no keyboard), then a new caption arrives.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(200);
    states.BOT = await page.evaluate(measure, [0, 0]);
    sock?.send(env("utterance.final", { id: id++, participant_id: "pat", source: "speech", modality: "speech_browser", ...ACCEPTANCE, text: ARRIVING, spoken_ts: "2026-12-18T10:01:00Z" }));
    await page.waitForTimeout(700);
    states.NEW = await page.evaluate(measure, [0, 0]);
    states.NEWtext = await page.evaluate(() => [...document.querySelectorAll(".conv-caption .conv-text")].at(-1)?.textContent || "");
    await page.screenshot({ path: path.join(OUT, `captions-${name}-NEW.png`) });
    // W-7: the person scrolls the caption box up to read; a new caption must not move it.
    await page.evaluate(() => window.scrollTo(0, 0));
    states.UPscrollable = await page.evaluate(() => {
      const box = document.querySelector(".conv-captions");
      box.scrollTop = 0;
      box.dispatchEvent(new Event("scroll"));
      return box.scrollHeight > box.clientHeight + 24;
    });
    await page.waitForTimeout(250);
    sock?.send(env("utterance.final", { id: id++, participant_id: "pat", source: "speech", modality: "speech_browser", ...ACCEPTANCE, text: LATER, spoken_ts: "2026-12-18T10:02:00Z" }));
    await page.waitForTimeout(600);
    states.UP = await page.evaluate(() => {
      const box = document.querySelector(".conv-captions");
      const cue = document.querySelector(".conv-new-captions");
      const r = cue?.getBoundingClientRect();
      return { scrollTop: Math.round(box.scrollTop), cue: Boolean(cue && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight), cueText: cue?.textContent || null };
    });
    await page.screenshot({ path: path.join(OUT, `captions-${name}-UP.png`) });
    await context.close();

    const problems = [];
    if (!states.chips) problems.push("no reply suggestions appeared (the check needs them)");
    if (states.H === null) problems.push("no Hide button on the suggestions");
    else if (!states.Hrestore) problems.push("hidden suggestions cannot be brought back");
    if (states.NEWtext !== ARRIVING) problems.push(`NEW: the newest caption is "${states.NEWtext}"`);
    if (states.KNEWtext !== WHILE_TYPING) problems.push(`KNEW: the newest caption is "${states.KNEWtext}"`);
    if (!states.KNEWfocus) problems.push("KNEW: the typing box lost focus when the caption arrived");
    if (states.UPscrollable && states.UP.scrollTop > 5) problems.push(`UP: a new caption moved the caption box the person scrolled up (scrollTop ${states.UP.scrollTop})`);
    if (states.UPscrollable && !states.UP.cue) problems.push("UP: no visible sign of the new caption below");
    for (const k of ["A", "B", "H", "D", "NEW", "KNEW"]) {
      const m = states[k];
      if (!m) continue;
      const need = Math.min(2, m.lines);
      if (m.linesVisible < need) problems.push(`${k}: newest caption ${m.linesVisible}/${m.lines} lines readable`);
      // Above a keyboard the whole band is small; what counts there is the lines read.
      if (k !== "KNEW" && m.visiblePx < 120) problems.push(`${k}: caption area ${m.visiblePx} px`);
      if (m.overflowX) problems.push(`${k}: sideways scrolling`);
    }
    const row = { name, ...s, states, problems };
    results.push(row);
    if (problems.length) failures.push(`${name}: ${problems.join("; ")}`);
    const f = (m) => (m ? `${m.linesVisible}/${m.lines} ${m.visiblePx}px` : "-");
    const up = states.UPscrollable ? `${states.UP.scrollTop > 5 ? "jumped" : "stayed"}${states.UP.cue ? "+cue" : ""}` : "n/a";
    console.log(`${problems.length ? "FAIL" : "ok  "} ${name.padEnd(28)} A ${f(states.A)}  B ${f(states.B)}  H ${f(states.H)}  D ${f(states.D)}  NEW ${f(states.NEW)}  KNEW ${f(states.KNEW)}  UP ${up}  | reported: BOT ${f(states.BOT)} K ${f(states.K)}  | font ${states.B?.fontPx}`);
  }
  // Caption size is its own setting: A+++ is larger than A+, and the interface text size leaves captions alone.
  const font = (pred) => results.find(pred)?.states.B?.fontPx;
  for (const on of AUDIO ? [true] : [false, true]) {
    const m = font((r) => r.on === on && r.size === "m" && r.ui === "m");
    const xl = font((r) => r.on === on && r.size === "xl" && r.ui === "m");
    if (!(xl > m)) failures.push(`caption size ${on ? "flags on" : "flags off"}: A+++ ${xl}px is not larger than A+ ${m}px`);
  }
  const uiM = font((r) => r.on && r.size === "m" && r.ui === "m");
  const uiXL = font((r) => r.on && r.size === "m" && r.ui === "xl");
  if (uiXL !== undefined && Math.abs(uiXL - uiM) > 0.5) failures.push(`extra-large interface text changed the captions: ${uiM}px -> ${uiXL}px`);
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, "results-captions.json"), JSON.stringify(results, null, 1));
if (failures.length) {
  console.log(`\n${failures.length} caption readability problem(s):\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`\nCaptions readable in all ${results.length} phone scenarios.`);
