/* eslint-env node */
// Journey C: a guest joins a group by the link in the QR code (Deaf-first WP11, TM-COMM-002,
// TM-COMM-009, flag `group_conversation` of the person who starts the conversation).
//   invite   the host starts a conversation for several phones; the dialog has the code as a QR
//            code with a name, and says what inviting people means;
//   join     a guest opens that link in a browser with no account: no sign-up, only a name; they
//            are told what joining means before anything of theirs is shown; the microphone is off;
//   people   everyone has a number, a colour and a name, the same on every screen; the list says
//            in words who is the host, who is here, whose hand is up;
//   hand     raise hand, and the host lowering it;
//   unnamed  speech nobody can be named for says so, and does not get a device owner's name;
//   again    a dropped connection comes back by itself: same people, same numbers, the words said
//            meanwhile, nothing twice;
//   scope    the guest's page asks the server only for its own conversation, has no way to the
//            history, and the history page asks a guest to sign in;
//   remove   the host removes a guest, asked twice: that guest's page says so, keeps none of the
//            words, does not reconnect and cannot come back with the old link; the others keep
//            their numbers; the host makes a new code;
//   themes   the group bar, the list and the captions in dark and high contrast, and on 320 px.
//
// The server here is a stand-in that follows the API's rules for a group (server/api/tests/
// test_group.py tests the real ones): this journey shows what the pages do, not what the server
// refuses. The QR code is not read by a camera, the phones are browser windows, and no real
// speech is used.
// Usage: node journey-c.mjs <webUrl> <outDir>
import path from "node:path";
import { FLAGS, axe, axeText, goto, launch, makeRecorder, openPerson, recordText, returningPerson, settledBox, sideways } from "./lib.mjs";

const [WEB, OUT] = process.argv.slice(2);
const recorder = makeRecorder("C", OUT);
const { record, note, finish } = recorder;
const ON = { ...FLAGS, workspace: true, group_conversation: true };
const HOST_TOKEN = "api-tok-signer"; // what openPerson signs the host in with
const MAX_PEOPLE = 12;

const envelope = (type, payload) => JSON.stringify({ id: `e-${Math.random().toString(36).slice(2)}`, type, conversation_id: "c1", payload });

/** One group conversation shared by several browser windows: the API's rules for a group, small. */
function makeGroup({ flags = ON, preferences = returningPerson() } = {}) {
  let clock = Date.UTC(2026, 11, 25, 10, 0, 0);
  const stamp = () => new Date((clock += 60000)).toISOString();
  const host = { id: "host", name: "Dana", role: "primary", token: HOST_TOKEN, removed: false, hand: false, online: false, joinedAt: stamp(), sockets: new Set() };
  const g = {
    flags,
    code: "ABC234",
    people: [host],
    lines: [],
    calls: [], // { who, method, path } of every API call, by whose token
    opened: [], // whose socket opened, in order
    created: [],
    byToken: (token) => g.people.find((p) => p.token === token) || null,
    byName: (name) => g.people.find((p) => p.name === name),
    listed: () => g.people.map((p) => ({
      participant_id: p.id, user_id: p === host ? "1" : null, role: p.role, display_name: p.name, joined_at: p.joinedAt,
      left_at: null, removed: p.removed, online: p.online, hand_raised: p.hand,
    })),
    toAll(type, payload, except = null) {
      g.people.forEach((p) => p.sockets.forEach((ws) => { if (ws !== except) ws.send(envelope(type, payload)); }));
    },
    line(person, text, source) {
      const item = { id: g.lines.length + 1, conversation_id: "c1", participant_id: person.id, source, modality: source === "speech" ? "speech_browser" : "typed", text, spoken_ts: stamp() };
      g.lines.push(item);
      g.toAll("utterance.final", item);
      return item;
    },
    /** A phone that reads captions heard someone near it. */
    heard(name, text) {
      return g.line(g.byName(name), text, "speech");
    },
    /** The connection of one person drops (not a final close code: the page tries again). */
    drop(name) {
      [...g.byName(name).sockets].forEach((ws) => ws.close({ code: 1012, reason: "restart" }));
    },
    /** A person who is in the conversation without a browser window here. */
    stand(name, role = "partner") {
      const p = { id: `g${g.people.length}`, name, role, token: `guest-tok-${g.people.length}`, removed: false, hand: false, online: true, joinedAt: stamp(), sockets: new Set() };
      g.people.push(p);
      g.toAll("participant.joined", { participant_id: p.id, role: p.role, display_name: p.name, online: true, joined_at: p.joinedAt });
      return p;
    },
    handle(route) {
      const req = route.request();
      const url = new URL(req.url());
      const p = url.pathname.replace(/^\/api\/v1/, "");
      const token = (req.headers().authorization || "").replace(/^Bearer\s+/i, "") || null;
      const who = g.byToken(token);
      const method = req.method();
      g.calls.push({ who: who ? who.name : token ? "unknown token" : "no token", method, path: p });
      const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      const isHost = who === host;
      if (p === "/conversations/join" && method === "POST") {
        const body = req.postDataJSON();
        if (!g.code || String(body.join_code).toUpperCase() !== g.code) return json({ detail: "Invalid or expired join code" }, 404);
        if (g.people.filter((x) => !x.removed).length >= MAX_PEOPLE) return json({ detail: "This conversation is full" }, 403);
        const n = g.people.length;
        const person = { id: `g${n}`, name: body.display_name, role: body.role, token: `guest-tok-${n}`, removed: false, hand: false, online: false, joinedAt: stamp(), sockets: new Set() };
        g.people.push(person);
        return json({ conversation_id: "c1", participant_id: person.id, participant_token: person.token, role: person.role, ws_url: "/ws/conversations/c1" });
      }
      const inConv = p.match(/^\/conversations\/([^/]+)(\/.*)?$/);
      if (inConv) {
        if (!who) return json({ detail: "Missing token" }, 401);
        if (inConv[1] !== "c1") return json({ detail: "Token is for another conversation" }, 403);
        if (who.removed) return json({ detail: "You were removed from this conversation" }, 403);
        const rest = inConv[2] || "";
        if (rest.startsWith("/utterances")) {
          const after = Number(url.searchParams.get("after_id") || 0);
          return json({ items: g.lines.filter((l) => l.id > after) });
        }
        if (rest === "/join-code" && method === "POST") {
          if (!isHost) return json({ detail: "Only the owner can share the conversation" }, 403);
          g.code = "XYZ789";
          return json({ id: "c1", mode: "two_device", join_code: g.code, join_code_expires_at: "2026-12-25T12:30:00Z" });
        }
        const removing = rest.match(/^\/participants\/([^/]+)$/);
        if (removing && method === "DELETE") {
          if (!isHost) return json({ detail: "Only the person who started the conversation can remove someone" }, 403);
          const person = g.people.find((x) => x.id === removing[1]);
          if (!person) return json({ detail: "No such person in this conversation" }, 404);
          if (person === host) return json({ detail: "The person who started the conversation cannot be removed" }, 409);
          person.removed = true;
          person.online = false;
          person.hand = false;
          g.code = null;
          const theirs = [...person.sockets];
          person.sockets.clear();
          theirs.forEach((ws) => {
            ws.send(envelope("error", { code: "removed", message: "You were removed from this conversation", ref_id: null }));
            ws.close({ code: 4403, reason: "removed" });
          });
          g.toAll("participant.removed", { participant_id: person.id, display_name: person.name });
          return json({ id: "c1", mode: "two_device", join_code: null, join_code_expires_at: null });
        }
        return json({ id: "c1", mode: "two_device", join_code: isHost ? g.code : null });
      }
      // Everything else is about an account: only the host has one.
      if (p === "/conversations" && method === "POST" && isHost) {
        g.created.push(req.postDataJSON());
        return json({ id: "c1", mode: "two_device", join_code: g.code, join_code_expires_at: "2026-12-25T12:30:00Z" }, 201);
      }
      if (!isHost) return json({ detail: "Not authenticated" }, 401);
      if (p === "/me") return json({ id: 1, username: "dana", email: "dana@example.test", display_name: "Dana", flags, orgs: [] });
      if (p === "/me/flags") return json(flags);
      if (p === "/me/preferences") return json({ preferences, updated_at: "2026-12-25T09:00:00Z", saved: true });
      if (p === "/conversations") return json([]);
      if (p === "/phrases") return json({ items: [] });
      if (p.startsWith("/learn/sets")) return json({ sets: [] });
      if (p.startsWith("/learn/progress")) return json({ words: [] });
      if (p.startsWith("/voices")) return json([]);
      return json({});
    },
    onSocket(ws) {
      const token = new URL(ws.url()).searchParams.get("token");
      const person = g.byToken(token);
      g.opened.push(person ? person.name : "unknown");
      if (!person || person.removed) {
        ws.send(envelope("error", person ? { code: "removed", message: "You were removed from this conversation", ref_id: null } : { code: "forbidden", message: "Not a participant in this conversation", ref_id: null }));
        ws.close({ code: 4403, reason: "refused" });
        return;
      }
      ws.onClose(() => {
        if (!person.sockets.delete(ws) || person.sockets.size) return;
        person.online = false;
        person.hand = false;
        g.toAll("participant.left", { participant_id: person.id, role: person.role, display_name: person.name, online: false });
      });
      ws.onMessage((raw) => {
        if (typeof raw !== "string") return;
        const m = JSON.parse(raw);
        if (person.removed) return;
        if (m.type === "ping") {
          ws.send(envelope("pong", { ref_id: m.id }));
        } else if (m.type === "hello") {
          person.sockets.add(ws);
          person.online = true;
          ws.send(envelope("hello.ack", {
            participant_id: person.id, role: person.role, display_name: person.name, is_owner: person === host,
            conversation: { mode: "two_device", settings: {}, spoken_language: "en" },
            asr_provider: "browser", asr_server_side: false, tts_provider: "browser", llm_available: false, flags: person === host ? flags : {},
            audio_intent: false, workspace: Boolean(flags.workspace), phrase_board: false, group: true, host_participant_id: host.id,
            participants: g.listed(),
          }));
          g.toAll("participant.joined", { participant_id: person.id, role: person.role, display_name: person.name, online: true, joined_at: person.joinedAt }, ws);
        } else if (m.type === "speak.confirm") {
          g.line(person, m.payload.text, "typed");
        } else if (m.type === "caption.external" && m.payload.is_final) {
          g.line(person, m.payload.text, "speech");
        } else if (m.type === "typing.state") {
          g.toAll("typing.state", { participant_id: person.id, is_typing: Boolean(m.payload.is_typing) }, ws);
        } else if (m.type === "hand.state") {
          const target = m.payload.participant_id ? g.people.find((x) => x.id === m.payload.participant_id) : person;
          if (!target || (target !== person && (person !== host || m.payload.raised))) {
            ws.send(envelope("error", { code: "forbidden", message: "Only the host can lower another person's hand", ref_id: m.id }));
            return;
          }
          if (target.hand === m.payload.raised) return;
          target.hand = m.payload.raised;
          g.toAll("hand.state", { participant_id: target.id, raised: target.hand, by: person.id });
        }
      });
    },
  };
  return g;
}

/** What a person's saved choices say for each theme (the page takes its theme from them). */
const THEME_PREFS = { light: {}, dark: { theme: "dark" }, "high-contrast": { contrast: "high" } };

/** A browser with no account at all: what a guest's phone is. */
async function openGuest(browser, group, { width, height }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await context.addInitScript(() => {
    window.__tmRecognition = { started: 0 };
    class FakeRecognition extends EventTarget {
      start() { window.__tmRecognition.started += 1; this.onstart?.(); }
      stop() {}
      abort() {}
    }
    window.SpeechRecognition = FakeRecognition;
    window.webkitSpeechRecognition = FakeRecognition;
    window.__tmSpoken = 0;
    if (window.speechSynthesis) window.speechSynthesis.speak = () => { window.__tmSpoken += 1; };
  });
  await context.route(/https:\/\/(i\.ytimg\.com|www\.googleapis\.com|www\.youtube\.com|js\.stripe\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\/.*/, (r) => r.fulfill({ status: 204, body: "" }));
  await context.route(/\/api\/v1\//, (r) => group.handle(r));
  const page = await context.newPage();
  await page.routeWebSocket(/\/ws\/conversations\//, (ws) => group.onSocket(ws));
  return { context, page };
}

const groupLine = (page) => page.locator(".conv-group__line");
const peopleButton = (page) => page.getByRole("button", { name: /^People \(\d+\)$/ });
const peopleDialog = (page) => page.getByRole("dialog", { name: "People in this conversation" });
const rows = (dialog) => dialog.locator(".conv-people:not(.conv-people--gone) .conv-person").evaluateAll((els) => els.map((li) => ({
  number: li.querySelector(".conv-person-number")?.textContent || "",
  colour: getComputedStyle(li.querySelector(".conv-person-number")).backgroundColor,
  name: li.querySelector(".conv-person__name")?.textContent || "",
  facts: li.querySelector(".conv-person__facts")?.textContent || "",
  buttons: [...li.querySelectorAll("button")].map((b) => b.textContent.trim()),
})));
/** The captions on a page: the number shown, the name line, the words. */
const captions = (page) => page.locator(".conv-captions .conv-caption").evaluateAll((els) => els.map((el) => ({
  number: el.querySelector(".conv-person-number")?.textContent || "",
  colour: el.querySelector(".conv-person-number") ? getComputedStyle(el.querySelector(".conv-person-number")).backgroundColor : "",
  who: [...el.querySelector(".conv-speaker").childNodes].filter((n) => !(n.classList?.contains("sr-only") || n.classList?.contains("conv-person-number") || n.classList?.contains("anticon"))).map((n) => n.textContent).join("").trim(),
  text: el.querySelector(".conv-text")?.textContent || el.querySelector(".conv-partial")?.textContent || "",
})));
/**
 * What axe finds, without two things that are older than this work. Both are counted and written
 * down as notes, never dropped silently:
 *   words  a short word of a caption that can be tapped is narrower than 24 px; it is inside a
 *          sentence (WCAG 2.5.8 inline exception), left out as in journey W;
 *   blue   on a guest's page only: the toolkit's default blue (#1677ff), 4.1:1 with white. A guest
 *          has no account, so no chosen theme; it is how every page looks to a person without the
 *          `theme_choice` flag, and is recorded as a finding of its own.
 */
const WORD = /\.conv-word\b/;
const BLUE = /#1677ff/i;
function sift(violations, { guest = false } = {}) {
  let words = 0;
  let blue = 0;
  const left = violations.map((v) => {
    let keep = v.nodes;
    if (v.id === "target-size") {
      keep = v.nodes.filter((n) => !WORD.test(n.target));
      words += v.nodes.length - keep.length;
    } else if (guest && v.id === "color-contrast") {
      keep = v.nodes.filter((n) => !BLUE.test(n.why));
      blue += v.nodes.length - keep.length;
    }
    return keep.length === v.nodes.length ? v : { ...v, nodes: keep, count: keep.length };
  }).filter((v) => v.nodes.length > 0);
  return { left, words, blue };
}
async function scan(page, where, what, opts) {
  const { left, words, blue } = sift(await axe(page), opts);
  record(where, `${what}: no axe-core WCAG A/AA violation`, left.length === 0, axeText(left));
  if (words) note(where, `${what}: words of a sentence that can be tapped and are narrower than 24 px`, `${words}; inside a sentence (WCAG 2.5.8 inline exception), left out of the axe result as in journey W`);
  if (blue) note(where, `${what}: the toolkit's default blue with white, 4.1:1`, `${blue} place(s), left out of the axe result: the look of every page for a person with no chosen theme (a guest has none), older than this work, recorded as a finding`);
}
/** Is the element wholly in view: inside the screen and inside every ancestor that scrolls or clips? */
const whole = (locator) => locator.evaluate((el) => {
  const box = el.getBoundingClientRect();
  const out = { top: Math.round(box.top), bottom: Math.round(box.bottom), screen: window.innerHeight, cutBy: null };
  for (let up = el.parentElement; up && up !== document.documentElement; up = up.parentElement) {
    const style = getComputedStyle(up);
    if (!/hidden|clip|auto|scroll/.test(`${style.overflowX} ${style.overflowY}`)) continue;
    const outer = up.getBoundingClientRect();
    if (box.top < outer.top - 1 || box.bottom > outer.bottom + 1) { out.cutBy = `${up.className} ${Math.round(outer.top)}-${Math.round(outer.bottom)}`; break; }
  }
  out.ok = box.height > 0 && box.top >= 0 && box.bottom <= window.innerHeight + 1 && !out.cutBy;
  return out;
});
const heights = (page, selector) => page.locator(selector).evaluateAll((els) => els.filter((el) => el.offsetParent).map((el) => Math.round(el.getBoundingClientRect().height)));
const captionRoom = (page) => page.locator(".conv-captions").evaluate((el) => Math.round(el.getBoundingClientRect().height));
const say = async (page, text) => {
  const box = page.getByRole("textbox", { name: "Type what you want to say" });
  await box.fill(text);
  await box.press("Enter");
};
const closeDialog = async (page) => {
  await peopleDialog(page).getByRole("button", { name: "Done" }).click();
  await peopleDialog(page).waitFor({ state: "hidden", timeout: 10000 });
};

/** A guest opens the link, gives a name and joins. Returns their window. */
async function join(browser, group, link, name, size) {
  const guest = await openGuest(browser, group, size);
  await guest.page.goto(link, { waitUntil: "domcontentloaded", timeout: 60000 });
  await guest.page.getByLabel("Your name").waitFor({ timeout: 60000 });
  return guest;
}

async function hostStarts(browser, group, { width, height, theme = "light" }) {
  const { context, page } = await openPerson(browser, { width, height, server: group, theme });
  await goto(page, WEB, "/conversation", "h1");
  await page.getByRole("radio", { name: /Two phones/ }).check();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.waitForURL(/\/conversation\/c1$/, { timeout: 20000 });
  return { context, page };
}

// ---------------------------------------------------------------- the whole journey, three windows
async function threePhones(browser) {
  const group = makeGroup();
  const windows = [];
  let where = "invite";
  try {
    // ---- invite
    const host = await hostStarts(browser, group, { width: 1440, height: 900 });
    windows.push(host);
    const share = host.page.getByRole("dialog", { name: "Invite people" });
    await share.locator(".conv-code").waitFor({ timeout: 15000 });
    await host.page.waitForTimeout(600);
    const qr = share.getByRole("img", { name: /^QR code for the link / });
    const qrBox = await settledBox(qr); // measured once the dialog is still (R57-T2)
    const qrName = (await qr.getAttribute("aria-label")) || "";
    const link = qrName.replace(/^QR code for the link\s+/, "");
    record(where, "the host starts one conversation for several phones", group.created.length === 1 && group.created[0].mode === "two_device", JSON.stringify(group.created));
    record(where, "the dialog is named 'Invite people' and has the code as a QR code whose name is the link", Boolean(qrBox) && /\/c\/ABC234$/.test(link), qrName);
    record(where, "the QR code is at least 160 px and square", Boolean(qrBox) && qrBox.width >= 160 && Math.abs(qrBox.width - qrBox.height) <= 2, JSON.stringify(qrBox));
    const shareNote = await share.locator(".conv-share-group").innerText();
    record(where, "it says several people can join, that they can read what was said before, and that a person can be removed",
      /Several people can join with this code/.test(shareNote) && /read what was said before they came/.test(shareNote) && /remove a person under People/.test(shareNote), shareNote);
    await scan(host.page, where, "the invite dialog");
    await host.page.screenshot({ path: path.join(OUT, "C-invite-1440x900.png") });
    await share.getByRole("button", { name: "Done" }).click();
    record(where, "alone, there is no people list yet", (await peopleButton(host.page).count()) === 0);
    await say(host.page, "Welcome. We start in a minute.");
    await host.page.getByText("Welcome. We start in a minute.").first().waitFor({ timeout: 10000 });

    // ---- join (Riley, 390 px)
    where = "join";
    const riley = await join(browser, group, link, "Riley", { width: 390, height: 844 });
    windows.push(riley);
    const codeField = riley.page.getByLabel("Code from the other phone");
    record(where, "the link opens the join page with the code filled in, and asks for no account", (await codeField.inputValue()) === "ABC234" && /\/c\/ABC234$/.test(riley.page.url()) && (await riley.page.locator("input[type=password], input[type=email]").count()) === 0, riley.page.url());
    await scan(riley.page, where, "the join page", { guest: true });
    await riley.page.getByLabel("Your name").fill("Riley");
    await riley.page.getByRole("button", { name: "Join", exact: true }).click();
    await riley.page.waitForURL(/\/join\/live\/c1$/, { timeout: 20000 });
    const notice = riley.page.locator(".conv-group-notice");
    await notice.waitFor({ timeout: 15000 });
    const noticeText = await notice.innerText();
    record(where, "the guest is told what joining means: who sees their name and words, that it is kept, that they can read what came before, that the microphone is off",
      /You joined a group conversation/.test(noticeText) && /Everyone here sees your name, and what you say or type/.test(noticeText) && /kept with the conversation/.test(noticeText) && /read what was said before you came/.test(noticeText) && /microphone is off until you turn it on/.test(noticeText), noticeText);
    const before = await riley.page.evaluate(() => ({ listening: window.__tmRecognition.started, account: ["tm_access_token", "tm_refresh_token", "token"].filter((k) => localStorage.getItem(k)) }));
    record(where, "no account was made and nothing is listening: the microphone was not turned on", before.listening === 0 && !before.account.some((k) => k !== "token"), JSON.stringify(before));
    if (before.account.includes("token")) note(where, "the key 'token' on the guest's device", "the older server gives every browser that connects a session id of its own, an account or not (useClassicSession.js); here it comes from the stand-in for that server. It is not an account and the conversation's server does not accept it");
    record(where, "the notice is whole on the screen and nothing scrolls sideways", (await sideways(riley.page)) <= 1);
    await recordText(recorder, where, "the guest's page at 390 px: no words cut off", riley.page);
    await scan(riley.page, where, "the guest's page with the notice", { guest: true });
    await riley.page.screenshot({ path: path.join(OUT, "C-joined-390x844.png") });
    const understood = notice.getByRole("button", { name: "I understand" });
    record(where, "'I understand' is at least 44 px high", (await understood.boundingBox()).height >= 44, JSON.stringify(await understood.boundingBox()));
    await understood.click();
    record(where, "after 'I understand' the notice is gone", (await notice.count()) === 0);
    // What was said before they came is there, as the notice said.
    const seen = await captions(riley.page);
    record(where, "what was said before they came is shown, with the host's number and name", seen.length === 1 && seen[0].number === "1" && seen[0].who === "Dana" && /Welcome/.test(seen[0].text), JSON.stringify(seen));

    // ---- Sam, 320 px
    const sam = await join(browser, group, link, "Sam", { width: 320, height: 568 });
    windows.push(sam);
    await sam.page.getByLabel("Your name").fill("Sam");
    await sam.page.getByRole("button", { name: "Join", exact: true }).click();
    await sam.page.waitForURL(/\/join\/live\/c1$/, { timeout: 20000 });
    await sam.page.locator(".conv-group-notice").waitFor({ timeout: 15000 });
    record(where, "320 px: the notice and the page fit, nothing scrolls sideways", (await sideways(sam.page)) <= 1);
    await recordText(recorder, where, "the guest's page at 320 px with the notice: no words cut off", sam.page);
    await sam.page.screenshot({ path: path.join(OUT, "C-joined-320x568.png") });
    // How much of the page the notice takes on the smallest phone, and what is under it meanwhile.
    const under = await sam.page.evaluate(() => {
      const top = (sel) => { const el = document.querySelector(sel); return el ? Math.round(el.getBoundingClientRect().top) : null; };
      return { notice: Math.round(document.querySelector(".conv-group-notice").getBoundingClientRect().height), captions: Math.round(document.querySelector(".conv-captions").getBoundingClientRect().height), typingBoxTop: top("textarea, input[type=text]"), screen: window.innerHeight };
    });
    note(where, "320x568: the notice, the captions and where the typing box is while the notice is shown, in px", `${JSON.stringify(under)}; until 'I understand' is pressed the notice takes most of a small screen`);
    await sam.page.locator(".conv-group-notice").getByRole("button", { name: "I understand" }).click();

    // ---- people
    where = "people";
    await peopleButton(host.page).waitFor({ timeout: 10000 });
    await host.page.waitForFunction(() => /People \(3\)/.test(document.querySelector(".conv-group__people")?.textContent || ""), null, { timeout: 10000 });
    record(where, "the host is told who joined, in words", /3 Sam: joined the conversation/.test(await groupLine(host.page).innerText()), await groupLine(host.page).innerText());
    record(where, "the line that says so is a status a screen reader is told about", (await groupLine(host.page).getAttribute("role")) === "status");
    await say(riley.page, "Hello from Riley.");
    await say(sam.page, "Sam here.");
    await host.page.getByText("Sam here.").first().waitFor({ timeout: 10000 });
    await sam.page.getByText("Hello from Riley.").first().waitFor({ timeout: 10000 });
    const want = [["1", "Dana"], ["2", "Riley"], ["3", "Sam"]];
    const views = { Dana: await captions(host.page), Riley: await captions(riley.page), Sam: await captions(sam.page) };
    const labelled = (list, me) => list.map((c) => [c.number, c.who === "You" ? me : c.who]);
    record(where, "every caption has the person's number and name, the same numbers on all three screens",
      Object.entries(views).every(([me, list]) => JSON.stringify(labelled(list, me)) === JSON.stringify(want)), JSON.stringify(Object.fromEntries(Object.entries(views).map(([me, list]) => [me, labelled(list, me)]))));
    record(where, "a person's own captions say 'You', with their number", views.Riley[1].who === "You" && views.Riley[1].number === "2" && views.Sam[2].who === "You" && views.Sam[2].number === "3");
    const colours = views.Dana.map((c) => c.colour);
    record(where, "three people, three different colours, the same on every screen", new Set(colours).size === 3 && JSON.stringify(views.Riley.map((c) => c.colour)) === JSON.stringify(colours) && JSON.stringify(views.Sam.map((c) => c.colour)) === JSON.stringify(colours), JSON.stringify(colours));

    await peopleButton(host.page).click();
    await peopleDialog(host.page).waitFor({ timeout: 10000 });
    await host.page.waitForTimeout(500);
    const hostRows = await rows(peopleDialog(host.page));
    record(where, "the host's list: number, name, and in words you, host, here",
      JSON.stringify(hostRows.map((r) => [r.number, r.name, r.facts])) === JSON.stringify([["1", "Dana", "you · host · here"], ["2", "Riley", "here"], ["3", "Sam", "here"]]), JSON.stringify(hostRows));
    record(where, "the host can remove the others and not themself", hostRows[0].buttons.length === 0 && hostRows[1].buttons.some((b) => /^Remove/.test(b)) && hostRows[2].buttons.some((b) => /^Remove/.test(b)), JSON.stringify(hostRows.map((r) => r.buttons)));
    await scan(host.page, where, "the people list (host)");
    await host.page.screenshot({ path: path.join(OUT, "C-people-host-1440x900.png") });
    await closeDialog(host.page);

    await peopleButton(sam.page).click();
    await peopleDialog(sam.page).waitFor({ timeout: 10000 });
    await sam.page.waitForTimeout(500);
    const samRows = await rows(peopleDialog(sam.page));
    record(where, "a guest's list on 320 px: the same numbers and names, 'host' on the host, 'you' on themself, and no Remove",
      JSON.stringify(samRows.map((r) => [r.number, r.name, r.facts, r.buttons.length])) === JSON.stringify([["1", "Dana", "host · here", 0], ["2", "Riley", "here", 0], ["3", "Sam", "you · here", 0]]), JSON.stringify(samRows));
    record(where, "the guest's list says who can remove people", /The person marked host started the conversation and can remove people/.test(await peopleDialog(sam.page).innerText()));
    record(where, "320 px: the list fits, nothing scrolls sideways", (await sideways(sam.page)) <= 1);
    await recordText(recorder, where, "the people list at 320 px: no words cut off", sam.page);
    await scan(sam.page, where, "the people list (guest, 320 px)", { guest: true });
    await sam.page.screenshot({ path: path.join(OUT, "C-people-guest-320x568.png") });
    await closeDialog(sam.page);

    // ---- hand
    where = "hand";
    const raise = sam.page.getByRole("button", { name: "Raise hand", exact: true });
    record(where, "with three people there is a Raise hand button, not pressed, 44 px or more", (await raise.getAttribute("aria-pressed")) === "false" && (await raise.boundingBox()).height >= 44, JSON.stringify(await raise.boundingBox()));
    await raise.click();
    const lower = sam.page.getByRole("button", { name: "Lower hand", exact: true });
    await lower.waitFor({ timeout: 10000 });
    record(where, "pressed, it says 'Lower hand', is marked pressed, and the page says 'Your hand is up.'", (await lower.getAttribute("aria-pressed")) === "true" && /Your hand is up\./.test(await groupLine(sam.page).innerText()), await groupLine(sam.page).innerText());
    await host.page.waitForFunction(() => /Hand up/.test(document.querySelector(".conv-group__line")?.textContent || ""), null, { timeout: 10000 });
    record(where, "the others read whose hand is up, with number and name", /Hand up: 3 Sam\./.test(await groupLine(host.page).innerText()) && /Hand up: 3 Sam\./.test(await groupLine(riley.page).innerText()), `${await groupLine(host.page).innerText()} | ${await groupLine(riley.page).innerText()}`);
    await scan(sam.page, where, "the page with a hand up (guest, 320 px)", { guest: true });
    await sam.page.screenshot({ path: path.join(OUT, "C-hand-up-320x568.png") });
    await host.page.screenshot({ path: path.join(OUT, "C-hand-up-host-1440x900.png") });
    await peopleButton(host.page).click();
    await peopleDialog(host.page).waitFor({ timeout: 10000 });
    const samRow = peopleDialog(host.page).locator(".conv-person", { hasText: "Sam" });
    record(where, "the host's list says 'hand up' in words on that person", /here · hand up/.test(await samRow.locator(".conv-person__facts").innerText()), await samRow.locator(".conv-person__facts").innerText());
    await samRow.getByRole("button", { name: /^Lower hand/ }).click();
    await raise.waitFor({ timeout: 10000 });
    record(where, "the host lowers it: the guest's button is 'Raise hand' again and the line is gone", (await raise.getAttribute("aria-pressed")) === "false" && !/hand is up/.test(await groupLine(sam.page).innerText()));
    await closeDialog(host.page);

    // ---- unnamed
    where = "unnamed";
    group.heard("Dana", "Is anyone sitting here?");
    await riley.page.getByText("Is anyone sitting here?").first().waitFor({ timeout: 10000 });
    const lastOf = async (page) => (await captions(page)).at(-1);
    const onHost = await lastOf(host.page);
    const onRiley = await lastOf(riley.page);
    record(where, "speech the host's phone heard is 'Speaker not identified' on that phone, with no number and not as the host's own line", onHost.who === "Speaker not identified" && onHost.number === "", JSON.stringify(onHost));
    record(where, "on the other phones it says where it was heard, and is not given the host's number or name as its speaker", onRiley.who === "Speaker not identified (heard near Dana)" && onRiley.number === "", JSON.stringify(onRiley));
    await riley.page.screenshot({ path: path.join(OUT, "C-unnamed-390x844.png") });

    // ---- again
    where = "again";
    const socketsBefore = group.opened.filter((n) => n === "Riley").length;
    const countBefore = (await captions(riley.page)).length;
    group.drop("Riley");
    await riley.page.getByText(/Connection lost\. Reconnecting/).waitFor({ timeout: 10000 });
    record(where, "a dropped connection is said in words", true);
    await host.page.waitForFunction(() => /2 Riley: is away/.test(document.querySelector(".conv-group__line")?.textContent || ""), null, { timeout: 10000 }).catch(() => {});
    record(where, "the host is told that person is away", /2 Riley: is away/.test(await groupLine(host.page).innerText()), await groupLine(host.page).innerText());
    await say(host.page, "Riley, can you still read this?");
    await riley.page.getByText("Riley, can you still read this?").first().waitFor({ timeout: 30000 });
    const after = await captions(riley.page);
    record(where, "it comes back by itself, with one new connection", group.opened.filter((n) => n === "Riley").length === socketsBefore + 1, JSON.stringify(group.opened));
    record(where, "the words said meanwhile are there, once, and nothing earlier is shown twice", after.length === countBefore + 1 && new Set(after.map((c) => c.text)).size === after.length, JSON.stringify(after.map((c) => c.text)));
    record(where, "the same people with the same numbers after it", JSON.stringify(after.slice(0, 3).map((c) => [c.number, c.who])) === JSON.stringify([["1", "Dana"], ["2", "You"], ["3", "Sam"]]) && /People \(3\)/.test(await peopleButton(riley.page).innerText()), JSON.stringify(after.map((c) => [c.number, c.who])));
    record(where, "the notice about joining is not shown a second time", (await riley.page.locator(".conv-group-notice").count()) === 0);

    // ---- scope
    where = "scope";
    const guestCalls = group.calls.filter((c) => c.who === "Riley" || c.who === "Sam");
    const outside = guestCalls.filter((c) => !/^\/conversations\/c1(\/|$)/.test(c.path));
    const nameless = group.calls.filter((c) => c.who === "no token" && c.path !== "/conversations/join");
    record(where, "with their pass, the guests' pages asked the server only for this conversation", guestCalls.length > 0 && outside.length === 0, JSON.stringify(outside));
    note(where, "what the guests' pages asked without any pass", JSON.stringify([...new Set(nameless.map((c) => `${c.method} ${c.path}`))]));
    const historyLinks = await riley.page.locator('a[href*="history"]').count();
    record(where, "the guest's page has no link to the conversation history", historyLinks === 0);
    const stray = await openGuest(browser, group, { width: 390, height: 844 });
    windows.push(stray);
    const callsBefore = group.calls.length;
    await stray.page.goto(`${WEB}/conversation/history`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await stray.page.waitForTimeout(2500);
    const strayText = await stray.page.locator("body").innerText();
    const strayCalls = group.calls.slice(callsBefore).filter((c) => c.who !== "no token");
    const shows = /log ?in|sign ?in/i.test(`${stray.page.url()} ${strayText}`) ? "sign in" : /not found|404|does not exist|doesn't exist/i.test(strayText) ? "page not found" : "something else";
    record(where, "the history page, opened without an account, shows no conversation: it is 'page not found' or the sign-in page, and the server was asked for nothing with a pass",
      !/Welcome\. We start|Hello from Riley|My conversations/.test(strayText) && shows !== "something else" && strayCalls.length === 0, `${shows}; ${stray.page.url()}; ${strayText.replace(/\s+/g, " ").slice(0, 160)}`);
    note(where, "what the history page is without an account, in this build", `${shows} (this build has Conversation Mode off for a person with no account, so the page does not exist for them; in a build with it on, the page asks for an account before anything is asked of the server)`);
    await stray.context.close();

    // ---- remove
    where = "remove";
    const rileySockets = group.opened.filter((n) => n === "Riley").length;
    await peopleButton(host.page).click();
    await peopleDialog(host.page).waitFor({ timeout: 10000 });
    const rileyRow = peopleDialog(host.page).locator(".conv-person", { hasText: "Riley" });
    await rileyRow.getByRole("button", { name: /^Remove/ }).click();
    const ask = rileyRow.getByRole("group", { name: "Remove: Riley" });
    await ask.waitFor({ timeout: 10000 });
    const askText = await ask.innerText();
    record(where, "the first press only asks: it says what removing does and that the code stops working", !group.byName("Riley").removed && /will not be able to read or say anything more/.test(askText) && /join code stops working/.test(askText), askText);
    await host.page.waitForTimeout(400); // the question opens with a short movement
    const askButtons = await Promise.all(["Remove Riley", "Keep Riley"].map(async (name) => Math.round((await ask.getByRole("button", { name }).boundingBox())?.height || 0)));
    record(where, "'Remove Riley' and 'Keep Riley' are both there, 44 px or more", (await ask.getByRole("button", { name: "Remove Riley" }).count()) === 1 && (await ask.getByRole("button", { name: "Keep Riley" }).count()) === 1 && askButtons.every((h) => h >= 44), JSON.stringify(askButtons));
    await scan(host.page, where, "the question");
    await host.page.screenshot({ path: path.join(OUT, "C-remove-ask-1440x900.png") });
    await ask.getByRole("button", { name: "Remove Riley" }).click();
    await riley.page.getByRole("heading", { level: 1, name: "You were removed from this conversation" }).waitFor({ timeout: 15000 });
    const gone = await riley.page.locator("body").innerText();
    record(where, "the removed guest's page says so, and shows none of the conversation's words", !/Welcome\. We start|Hello from Riley|Sam here|Riley, can you still/.test(gone) && /can no longer read or send anything/.test(gone), gone.slice(0, 300));
    const pass = await riley.page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("tm_conv_guest:")));
    record(where, "its pass for the conversation is forgotten on the device", pass.length === 0, JSON.stringify(pass));
    await riley.page.waitForTimeout(3500);
    record(where, "it does not try to connect again", group.opened.filter((n) => n === "Riley").length === rileySockets, JSON.stringify(group.opened));
    await scan(riley.page, where, "the removed page", { guest: true });
    await riley.page.screenshot({ path: path.join(OUT, "C-removed-390x844.png") });
    await host.page.waitForFunction(() => /People \(2\)/.test(document.querySelector(".conv-group__people")?.textContent || ""), null, { timeout: 10000 });
    const afterRows = await rows(peopleDialog(host.page));
    const removedList = await peopleDialog(host.page).locator(".conv-people--gone").innerText();
    record(where, "the host's list: two people, Sam still number 3, Riley under 'Removed by the host' with number 2", JSON.stringify(afterRows.map((r) => [r.number, r.name])) === JSON.stringify([["1", "Dana"], ["3", "Sam"]]) && /2\s*Riley/.test(removedList), `${JSON.stringify(afterRows)} | ${removedList}`);
    await closeDialog(host.page);
    record(where, "the other guest is told, in words", /2 Riley: removed from the conversation by the host/.test(await groupLine(sam.page).innerText()), await groupLine(sam.page).innerText());
    const samAfter = await captions(sam.page);
    record(where, "what the removed person said before stays for the others, with their number and name", samAfter.some((c) => c.number === "2" && c.who === "Riley" && c.text === "Hello from Riley."), JSON.stringify(samAfter.map((c) => [c.number, c.who])));
    // Coming back with the old link.
    await riley.page.reload({ waitUntil: "domcontentloaded" });
    await riley.page.getByLabel("Your name").waitFor({ timeout: 30000 });
    record(where, "after a reload the removed guest is on the join page, not in the conversation", /\/join$/.test(new URL(riley.page.url()).pathname), riley.page.url());
    await riley.page.goto(link, { waitUntil: "domcontentloaded" });
    await riley.page.getByLabel("Your name").fill("Riley");
    await riley.page.getByRole("button", { name: "Join", exact: true }).click();
    await riley.page.getByText("That code is not valid or has expired.").waitFor({ timeout: 10000 });
    record(where, "the old link no longer lets anyone in", group.people.filter((p) => p.name === "Riley").length === 1);
    // The host makes a new code.
    await host.page.getByRole("button", { name: /Invite people/ }).click();
    const again = host.page.getByRole("dialog", { name: "Invite people" });
    await again.locator(".conv-code").waitFor({ timeout: 10000 });
    record(where, "the host gets a new code to invite anyone else", (await again.locator(".conv-code").innerText()).trim() === "XYZ789");
    note(where, "a limit of removing", "a removed guest has no account, so the server cannot know them again: given the new code they could join as a new person. Who gets the new code is the host's control");
  } catch (ex) {
    record(where, "the journey ran to its end", false, ex.message.split("\n")[0]);
    await Promise.all(windows.map((w, i) => w.page.screenshot({ path: path.join(OUT, `C-error-${where}-${i}.png`) }).catch(() => {})));
  } finally {
    await Promise.all(windows.map((w) => w.context.close().catch(() => {})));
  }
}

// ---------------------------------------------------------------- the host's own screen: themes and small phones
async function hostScreen(browser, { width, height, theme }) {
  const where = `host ${width}x${height} ${theme}`;
  const group = makeGroup({ preferences: returningPerson(THEME_PREFS[theme]) });
  const { context, page } = await hostStarts(browser, group, { width, height, theme });
  try {
    const shown = await page.evaluate(() => document.documentElement.dataset.theme);
    record(where, `the page is in the ${theme} theme`, shown === theme, String(shown));
    const share = page.getByRole("dialog", { name: "Invite people" });
    await share.locator(".conv-code").waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    const box = await share.getByRole("img", { name: /^QR code for the link / }).boundingBox();
    record(where, "the QR code is whole on the screen", Boolean(box) && box.x >= 0 && box.x + box.width <= width && box.width >= 160, JSON.stringify(box));
    await share.getByRole("button", { name: "Done" }).click();
    // Seven people, so the seventh shares the first colour.
    ["Riley", "Sam", "Alexandria Konstantinopoulou-Featherstonehaugh", "Bo", "Chidi", "Devi"].forEach((name) => group.stand(name));
    await page.waitForFunction(() => /People \(7\)/.test(document.querySelector(".conv-group__people")?.textContent || ""), null, { timeout: 10000 });
    const riley = group.byName("Riley");
    const devi = group.byName("Devi");
    group.line(riley, "Could everyone say their name first?", "typed");
    group.line(devi, "Devi here. Yes, of course.", "typed");
    riley.hand = true;
    group.toAll("hand.state", { participant_id: riley.id, raised: true, by: riley.id });
    devi.hand = true;
    group.toAll("hand.state", { participant_id: devi.id, raised: true, by: devi.id });
    group.toAll("utterance.partial", { participant_id: group.byName("Sam").id, text: "I think we" });
    await page.getByText("Devi here. Yes, of course.").first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);
    record(where, "whose hands are up is said in words with number and name", /Hand up: 2 Riley, 7 Devi\./.test(await groupLine(page).innerText()), await groupLine(page).innerText());
    record(where, "nothing scrolls sideways", (await sideways(page)) <= 1);
    await recordText(recorder, where, "the conversation with the group bar: no words cut off", page);
    const bar = await heights(page, ".conv-group button");
    record(where, "People and Raise hand are 44 px or more", bar.length === 2 && bar.every((h) => h >= 44), JSON.stringify(bar));
    // Someone is talking: the line that says who must be whole, it is how a person who cannot
    // hear knows whose turn it is.
    const turn = await page.locator(".conv-turn").evaluate((el) => {
      const box = el.getBoundingClientRect();
      const words = el.querySelector("span:last-child");
      const inner = words.getBoundingClientRect();
      let cut = null;
      for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
        const style = getComputedStyle(up);
        if (!/hidden|clip|auto|scroll/.test(`${style.overflowX} ${style.overflowY}`)) continue;
        const outer = up.getBoundingClientRect();
        if (inner.top < outer.top - 1 || inner.bottom > outer.bottom + 1) cut = up.className;
      }
      return { text: el.textContent.trim(), top: Math.round(box.top), bottom: Math.round(box.bottom), wordsHeight: Math.round(inner.height), screen: window.innerHeight, cut, clipped: words.scrollHeight > words.clientHeight + 1 || el.scrollHeight > el.clientHeight + 1 };
    });
    record(where, "who is talking is said in words with their number, and the line is whole on the screen", /3 Sam is talking/.test(turn.text) && turn.top >= 0 && turn.bottom <= turn.screen && !turn.cut && !turn.clipped, JSON.stringify(turn));
    note(where, "room for captions with the group bar, two hands up and someone talking, in px", String(await captionRoom(page)));
    const parts = await page.evaluate(() => Object.fromEntries([["group bar", ".conv-group"], ["captions and who is talking", ".conv-body"], ["typing and buttons", ".conv-dock"]].map(([name, sel]) => {
      const el = document.querySelector(sel);
      return [name, el ? Math.round(el.getBoundingClientRect().height) : null];
    }).concat([["screen", window.innerHeight]])));
    note(where, "heights of the parts, in px", JSON.stringify(parts));
    // Whole means inside the screen and inside every box that scrolls or cuts off around it.
    for (const [what, target] of [["the typing box's Speak button", page.getByRole("button", { name: /^Speak/ }).first()], ["the microphone switch", page.getByRole("switch", { name: "Listen to speech" })]]) {
      if (!(await target.count())) { note(where, `${what} is not on this screen`, "not measured"); continue; }
      const seen = await whole(target);
      record(where, `${what} is whole on the screen, not cut off by a box that scrolls`, seen.ok, JSON.stringify(seen));
    }
    await scan(page, where, "the conversation");
    await page.screenshot({ path: path.join(OUT, `C-host-${width}x${height}-${theme}.png`) });

    await peopleButton(page).click();
    await peopleDialog(page).waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    const list = await rows(peopleDialog(page));
    record(where, "seven people: numbers 1 to 7, the seventh in the first person's colour and told apart by number and name",
      list.map((r) => r.number).join("") === "1234567" && list[6].colour === list[0].colour && new Set(list.slice(0, 6).map((r) => r.colour)).size === 6 && list[6].name === "Devi", JSON.stringify(list.map((r) => [r.number, r.colour])));
    record(where, "who is speaking is said in words on that person", /speaking now/.test(list[2].facts), list[2].facts);
    record(where, "the list: nothing scrolls sideways, a long name wraps", (await sideways(page)) <= 1);
    await recordText(recorder, where, "the people list with seven people: no words cut off", page);
    const actions = await heights(page, ".conv-person__actions button");
    record(where, "every Remove and Lower hand button is 44 px or more", actions.length >= 8 && actions.every((h) => h >= 44), JSON.stringify(actions));
    await scan(page, where, "the people list");
    await page.screenshot({ path: path.join(OUT, `C-people-${width}x${height}-${theme}.png`) });
  } catch (ex) {
    record(where, "the host's screen ran to its end", false, ex.message.split("\n")[0]);
    await page.screenshot({ path: path.join(OUT, `C-error-host-${width}x${height}-${theme}.png`) }).catch(() => {});
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- the flag off
async function flagOff(browser, { width = 390, height = 844 } = {}) {
  const where = `off ${width}x${height}`;
  const group = makeGroup({ flags: { ...FLAGS, workspace: true } });
  // The server follows the host's flag: without it, hello.ack says no group.
  const plain = group.onSocket;
  group.onSocket = (ws) => {
    const send = ws.send.bind(ws);
    ws.send = (raw) => send(typeof raw === "string" ? raw.replace('"group":true', '"group":false').replace('"host_participant_id":"host"', '"host_participant_id":null') : raw);
    plain(ws);
  };
  const { context, page } = await hostStarts(browser, group, { width, height });
  try {
    const share = page.getByRole("dialog", { name: "Join on another phone" });
    await share.locator(".conv-code").waitFor({ timeout: 15000 });
    record(where, "without the flag the dialog is 'Join on another phone', with no QR code and no group words", (await share.locator(".conv-qr").count()) === 0 && (await share.locator(".conv-share-group").count()) === 0);
    await share.getByRole("button", { name: "Done" }).click();
    group.stand("Riley");
    group.stand("Sam");
    await page.getByText("Riley", { exact: false }).first().waitFor({ timeout: 10000 });
    group.line(group.byName("Riley"), "Hello.", "typed");
    await page.getByText("Hello.").first().waitFor({ timeout: 10000 });
    record(where, "no People button, no Raise hand, no numbers; the names are in the header as before",
      (await page.locator(".conv-group").count()) === 0 && (await page.locator(".conv-person-number").count()) === 0 && /Riley/.test(await page.locator(".conv-participants").innerText()), await page.locator(".conv-participants").innerText());
    record(where, "the button is still 'Add a phone'", (await page.getByRole("button", { name: /Add a phone/ }).count()) + (await page.getByRole("button", { name: "Options" }).count()) > 0);
    group.line(group.byName("Sam"), "Devi here. Yes, of course.", "typed");
    group.toAll("utterance.partial", { participant_id: group.byName("Sam").id, text: "I think we" });
    await page.getByText("Devi here. Yes, of course.").first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);
    note(where, "room for captions without the group bar, with someone talking, in px (to compare)", String(await captionRoom(page)));
    await page.screenshot({ path: path.join(OUT, `C-off-${width}x${height}.png`) });
  } catch (ex) {
    record(where, "the flag-off check ran to its end", false, ex.message.split("\n")[0]);
    await page.screenshot({ path: path.join(OUT, `C-error-off-${width}x${height}.png`) }).catch(() => {});
  } finally {
    await context.close();
  }
}

const browser = await launch();
try {
  await threePhones(browser);
  await Promise.all([
    hostScreen(browser, { width: 320, height: 568, theme: "light" }),
    hostScreen(browser, { width: 390, height: 844, theme: "dark" }),
  ]);
  await Promise.all([
    hostScreen(browser, { width: 390, height: 844, theme: "high-contrast" }),
    hostScreen(browser, { width: 1440, height: 900, theme: "light" }),
    flagOff(browser, { width: 390, height: 844 }),
  ]);
  await Promise.all([
    flagOff(browser, { width: 320, height: 568 }),
    flagOff(browser, { width: 1440, height: 900 }),
  ]);
} finally {
  await browser.close();
}
process.exit(finish());
