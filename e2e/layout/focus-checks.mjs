/* eslint-env node */
/**
 * W-5 keyboard check in a real browser: a button that removes itself must hand focus on, not drop
 * it on the page body. Drives the built web app with the keyboard only (Tab to the button, Enter),
 * against a simulated conversation socket, at phone upright, phone on its side and desktop sizes.
 *
 *   Hide            -> focus on "Suggestions (3)"
 *   Suggestions (3) -> focus on "Hide suggestions"
 *   Not these       -> focus on the typing box
 *   Start listening -> focus on the "Listen to speech" switch
 *
 * AUDIO_INTENT=1: the flag on and the server saying audio_intent, so listening is the audio bar's
 * one button: "Start listening" must keep focus as it turns into "Pause listening".
 *
 * Usage: node focus-checks.mjs <webUrl> <outFile.log>
 * Simulation: headless Chromium, no screen reader; what a screen reader announces is not checked.
 */
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const [WEB, OUT] = process.argv.slice(2);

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

const AUDIO = process.env.AUDIO_INTENT === "1";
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
const SUGGESTIONS = ["Thank you, that helps.", "Could you show me on the map?", "Can you write that down for me?"];
const SIZES = [[320, 568], [667, 375], [1280, 800]];
const FLAGS = { conversation_v2: true, ...(AUDIO ? { audio_intent: true } : {}) };

function apiStub(route) {
  const p = new URL(route.request().url()).pathname.replace(/^\/api\/v1/, "");
  let body = {};
  if (p === "/me") body = { id: 1, username: "signer", email: "signer@example.test", display_name: "Sam", flags: FLAGS, orgs: [] };
  else if (p === "/me/flags") body = FLAGS;
  else if (p === "/conversations") body = { items: [], total: 0 };
  else if (p === "/phrases" || p.startsWith("/voices")) body = [];
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

/** What has focus, in words. */
const focused = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return "BODY";
    const name = el.getAttribute("aria-label") || el.textContent.trim() || el.getAttribute("placeholder") || "";
    return `${el.getAttribute("role") || el.tagName.toLowerCase()}: ${name}`.slice(0, 60);
  });

/** Tab until `want` (a role + accessible name test run in the page) has focus; then Enter. */
async function tabToAndEnter(page, label, match) {
  await page.evaluate(() => document.activeElement?.blur());
  await page.evaluate(() => document.body.focus());
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate(match)) {
      await page.keyboard.press("Enter");
      await page.waitForTimeout(250);
      return true;
    }
  }
  throw new Error(`could not reach ${label} with Tab`);
}

const byName = (name) => `(() => { const el = document.activeElement; return !!el && ((el.getAttribute("aria-label") || el.textContent.trim()) === ${JSON.stringify(name)}); })()`;

const lines = [];
let bad = 0;
const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
try {
  for (const [w, h] of SIZES) {
    const phone = w < 768 || h <= 500;
    const context = await browser.newContext({ viewport: { width: w, height: h }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    await context.addInitScript((f) => {
      localStorage.setItem("token", "tok-signer");
      localStorage.setItem("tm_access_token", "api-tok-signer");
      localStorage.setItem("tm_refresh_token", "refresh-tok-signer");
      localStorage.setItem("tm_flags", f);
      // Opened from Home's one tap with captions: the router reads history.state.usr.
      if (location.pathname.startsWith("/conversation/") && !history.state?.usr) {
        history.replaceState({ usr: { startWith: "captions" }, key: "focus", idx: 0 }, "");
      }
      class FakeRecognition extends EventTarget { start() {} stop() {} abort() {} }
      window.SpeechRecognition = FakeRecognition;
      window.webkitSpeechRecognition = FakeRecognition;
    }, JSON.stringify(FLAGS));
    await context.route(/https:\/\/(i\.ytimg\.com|www\.googleapis\.com|www\.youtube\.com|js\.stripe\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\/.*/, (r) => r.fulfill({ status: 204, body: "" }));
    await context.route(/\/api\/v1\//, apiStub);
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
    const size = `${w}x${h}`;
    const row = (step, got, want) => {
      const ok = got === want || (want instanceof RegExp && want.test(got));
      if (!ok) bad++;
      lines.push(`${ok ? "ok  " : "FAIL"} ${size.padEnd(9)} ${step.padEnd(16)} focus -> ${got}`);
    };

    // Start listening (opened ready to listen; with audio_intent, the audio bar's button).
    if (AUDIO) {
      await tabToAndEnter(page, "Start listening (audio bar)", byName("Start listening"));
      row("Start listening", await focused(page), /^button: (Pause listening|Stop trying to listen|Resume listening)/);
    } else if (await page.getByRole("button", { name: "Start listening" }).count()) {
      await tabToAndEnter(page, "Start listening", byName("Start listening"));
      row("Start listening", await focused(page), /^switch: Listen to speech/);
    } else {
      lines.push(`--   ${size.padEnd(9)} Start listening  not shown`);
    }

    // Suggestions: a caption from the other person, then ask for replies.
    sock?.send(env("utterance.final", { id: 1, participant_id: "pat", source: "speech", modality: "speech_browser", text: "Where is the lift?", spoken_ts: "2026-12-18T10:00:00Z" }));
    await page.waitForTimeout(1500);
    if (!(await page.locator(".conv-chips").count())) {
      await page.getByRole("button", { name: /Suggest/ }).first().click({ timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(800);
    }
    if (!(await page.locator(".conv-chips").count())) {
      lines.push(`FAIL ${size.padEnd(9)} suggestions     none appeared (the check needs them)`);
      bad++;
    } else {
      await tabToAndEnter(page, "Hide", byName("Hide suggestions"));
      row("Hide", await focused(page), "button: Suggestions (3)");
      await tabToAndEnter(page, "Suggestions (3)", byName("Suggestions (3)"));
      row("Suggestions (3)", await focused(page), "button: Hide suggestions");
      await tabToAndEnter(page, "Not these", byName("Not these"));
      await page.waitForTimeout(600);
      row("Not these", await focused(page), /^textarea: /);
    }
    await context.close();
  }
} finally {
  await browser.close();
}
lines.push("", bad ? `${bad} focus check(s) failed.` : "Focus is handed on in every check.");
fs.writeFileSync(OUT, `${lines.join("\n")}\n`);
console.log(lines.join("\n"));
process.exitCode = bad ? 1 : 0;
