/* eslint-env node */
// Shared pieces of the browser journeys (Deaf-first WP6): a signed-in browser with a simulated
// API and conversation socket, axe-core, and the checks for sideways scrolling, clipped text and
// a visible keyboard focus.
//
// Everything runs in desktop Chrome with a simulated server. It shows what the page does, not how
// a real phone, screen reader, microphone or person behaves.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { lessons } from "./learnServer.mjs";
import { CLIP, signDictionary } from "./signsServer.mjs";
import { community as communityServer } from "./communityServer.mjs";

const require = createRequire(import.meta.url);
export const { chromium } = require("playwright-core");
const AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

export function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const found = [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
  ].find((p) => fs.existsSync(p));
  if (!found) throw new Error("Google Chrome not found. Install it or set CHROME_PATH.");
  return found;
}

export const launch = (args = []) => chromium.launch({ executablePath: findChrome(), headless: true, args });

/**
 * The flags the Deaf-first pages need. audio_intent stays off: its own gates are open.
 * legacy_models_visible is off as in production (the app assumes on until the server answers).
 */
export const FLAGS = { conversation_v2: true, theme_choice: true, launcher: true, destinations: true, preferences: true, legacy_models_visible: false };

const envelope = (type, payload) => JSON.stringify({ id: "x", type, conversation_id: "c1", payload });
const hello = (conversation = {}, server = {}) => envelope("hello.ack", {
  ...server,
  participant_id: "me", role: "primary", display_name: "Me", is_owner: true,
  conversation: { mode: "same_device", settings: {}, spoken_language: "en", ...conversation },
  asr_provider: "browser", asr_server_side: false, tts_provider: "browser", llm_available: true, audio_intent: false,
  participants: [
    { participant_id: "me", role: "primary", display_name: "Me", online: true },
    { participant_id: "pat", role: "partner", display_name: "Pat", online: true },
  ],
});

const mine = (id, text) => ({ id, participant_id: "me", source: "typed", modality: "text", text, spoken_ts: "2026-12-24T10:01:00Z" });

const setPath = (obj, dotted, value) => {
  const keys = dotted.split(".");
  let o = obj;
  keys.slice(0, -1).forEach((k) => {
    o[k] = o[k] && typeof o[k] === "object" ? o[k] : {};
    o = o[k];
  });
  o[keys.at(-1)] = value;
};

/** One signed-in person's server: preferences that are kept, conversations that can be started. */
export function makeServer({ flags = FLAGS, preferences = null, phrases = [], pass = null, history = [], privacy = null, documents = null, confirmedFacts = null, signModels = [], signs = null, learn = false, community = null } = {}) {
  let doc = preferences;
  let tick = 0;
  // History and privacy (WP13). `history`: the person's conversations, newest first, each
  // { conversation, mine: { title, note, bookmarked }, is_owner, words: [what was said] }.
  // `privacy`: what GET /me/privacy answers, or null for an account without the flag (404).
  // A small stand-in for the API's rules; the API's own tests hold the real ones.
  let past = history.map((x) => ({ words: [], ...x, mine: { title: null, note: null, bookmarked: false, ...x.mine } }));
  let facts = privacy;
  // Facts about me (AI-15): the person's confirmed facts, or null for an account without the flag
  // (404). One of the API's rules is here, that a fact cannot agree to something.
  let own = confirmedFacts;
  // The sign dictionary (WP17, WP18): what signsServer.mjs takes, or null for an account without the flag (404).
  const dictionary = signs && signDictionary(signs);
  // The community (WP22): what communityServer.mjs takes, or null for an account without the flag (404).
  const people = community && communityServer(community);
  // Learn signs at home with its lessons (WP19): only when asked for; else there are no sets.
  const school = learn && lessons();
  // The phrase board (WP9), kept in the order it is shown. A small stand-in for the API's rules:
  // the built-in quick requests only when asked for, favourites, a set in the person's order.
  let board = phrases.map((x) => ({ label: null, favourite: false, ...x }));
  // The Communication Pass (WP10): one card, or none.
  let card = pass;
  const EMPTY_CARD = { version: 1, name: "", methods: [], requests: [], lines: [] };
  const me = { id: 1, username: "signer", email: "signer@example.test", display_name: "Sam", flags, orgs: [] };
  const server = {
    flags, // also seeds this device's kept copy (openPerson)
    signs: dictionary, // { calls, mine, approve(id), ... }
    learn: school, // { places, practised }
    community: people, // { calls, posts, ... }
    created: [], // bodies of POST /conversations
    sent: [], // messages the page sent on the conversation socket
    socket: null,
    phraseCalls: [], // [method, path, body] of every call that changes the phrase board
    phrasesDown: false, // true: the phrase board cannot be loaded (the connection is gone)
    passCalls: [], // [method, body] of every call about the Communication Pass
    passDown: false, // true: the pass cannot be loaded (the connection is gone)
    historyCalls: [], // ["GET", query] | ["DELETE", ids] | ["MARK", id, changes]
    historyDown: false, // true: the list of conversations cannot be loaded
    privacyCalls: [], // [method, path after /me/privacy, body]
    // Understand a document (WP14). `documents`: { info, read(n, sent), explain(sent), ask(body) };
    // read and explain may return a promise.
    // or null for an account without the flag (404). Every call is kept, with what was sent:
    // ["INFO"] | ["READ", sent] | ["EXPLAIN", sent] | ["ASK", body]; `sent` is { text } or
    // { image: { bytes, jpeg, width, height } }.
    documentCalls: [],
    documentsDown: false, // true: the page cannot ask who a document is sent to
    // No connection (WP15). `offline`: no call to the API gets an answer. `socketDown`: the
    // conversation's connection cannot be opened; drop() cuts the one that is open.
    offline: false,
    socketDown: false,
    drop(code = 1012) {
      server.socket?.close({ code, reason: "gone" });
    },
    // Words and a connection that is gone while the browser calls it open (REVIEW-R68, R68-W1).
    // `answers`: the server says speak_ack, answers for each message and never says one twice;
    // without it the server is the one from before, which answers pings in order. Either way
    // `spoken` is what was really said in the conversation. `remembers`: the list of what was
    // said is given to a page that asks for it.
    answers: false,
    remembers: false,
    spoken: [], // { id, text, client }
    // `sounds`: the server says with each answer where the sound of the words went (this page:
    // one shared device), sends it, and speaks kept words again when asked (REVIEW-R70, A1).
    // `played`: every sound that really reached a page, as the words.
    sounds: false,
    played: [],
    // The server's own voice for the next words: "whole" = all of its sound arrives; "breaks" = it
    // breaks off half way and the server sends the words for the device's voice (REVIEW-R71, A1).
    serverVoice: null,
    // The conversation ended while the page was away: it is refused with 4409 (REVIEW-R71, W1).
    endedAway: false,
    // What the server says about the conversation in its hello, for example a private one:
    // { settings: { private: true } }.
    conversation: {},
    /** Another account is signed in from now on (what /me answers). */
    setAccount(id, username) {
      Object.assign(me, { id, username, email: `${username}@example.test` });
    },
    /** From now on nothing gets back to the page; "lost": and nothing it sends arrives either;
     * "before-sound": its next words are still kept and answered, and then nothing gets back. */
    deafen(how) {
      server.dead = { ws: server.socket, how };
    },
    dead: null,
    /** The server changes this person's flags (what /me answers from now on). */
    setFlags(next) {
      me.flags = next;
      server.flags = next;
    },
    get pass() {
      return card;
    },
    get history() {
      return past;
    },
    get privacy() {
      return facts;
    },
    get facts() {
      return own;
    },
    // What is offered when the page asks for replies: () => ({ items, notices }), or null for no answer.
    suggest: null,
    get preferences() {
      return doc;
    },
    /** The other person says something. */
    say(id, text, extra = {}) {
      server.socket.send(envelope("utterance.final", { id, participant_id: "pat", source: "speech", modality: "speech_browser", text, spoken_ts: "2026-12-24T10:00:00Z", ...extra }));
    },
    /** Words of the other person that are still being recognised. */
    partial(text) {
      server.socket.send(envelope("utterance.partial", { participant_id: "pat", text }));
    },
    handle(route) {
      const req = route.request();
      const p = new URL(req.url()).pathname.replace(/^\/api\/v1/, "");
      const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      if (server.offline) return route.abort("internetdisconnected");
      if (p === "/me/preferences") {
        if (req.method() === "PUT") {
          if (req.headers()["if-none-match"] === "*" && doc) return json({}, 412);
          doc = req.postDataJSON();
        } else if (req.method() === "PATCH") {
          doc = doc || {};
          for (const [k, v] of Object.entries(req.postDataJSON().changes || {})) setPath(doc, k, v);
        }
        return json(doc
          ? { preferences: doc, updated_at: new Date(Date.UTC(2026, 11, 24, 12) + ++tick).toISOString(), saved: true }
          : { preferences: {}, updated_at: null, saved: false });
      }
      if (p === "/me") return json(me);
      if (p === "/me/flags") return json(me.flags);
      if (p === "/me/facts" || p.startsWith("/me/facts/")) {
        if (!own) return json({ detail: "Not Found" }, 404);
        const method = req.method();
        const [id, act] = p.split("/").slice(3);
        if (method === "GET") {
          return json({ items: own, kinds: ["name", "birth_date", "address", "phone", "emergency_contact", "allergy", "medicine", "condition", "communication"], max_facts: 30, max_chars: 140, stale_after_days: 180 });
        }
        const found = own.find((f) => f.id === id);
        if (id && !found) return json({ detail: "Not Found" }, 404);
        if (method === "DELETE") {
          own = own.filter((f) => f !== found);
          return route.fulfill({ status: 204, body: "" });
        }
        const sent = req.postDataJSON();
        if (act === "confirm" && sent.text !== found.text) return json({ detail: "This fact was changed. Read it again." }, 409);
        if (/\b(?:yes|agree)\b/i.test(sent.text)) return json({ detail: "A fact cannot agree to something in advance. Answer that when you are asked." }, 422);
        const next = { ...(found || { id: `fact-${own.length + 1}` }), ...sent, confirmed_at: "2026-12-26T10:00:00Z", stale: false };
        own = found ? own.map((f) => (f === found ? next : f)) : [...own, next];
        return json(next, found ? 200 : 201);
      }
      if (p === "/me/pass") {
        if (server.passDown) return route.abort("internetdisconnected");
        const method = req.method();
        server.passCalls.push([method, method === "PUT" ? req.postDataJSON() : null]);
        if (method === "DELETE") {
          card = null;
          return route.fulfill({ status: 204, body: "" });
        }
        if (method === "PUT") {
          const sent = req.postDataJSON();
          card = sent.name || sent.methods.length || sent.requests.length || sent.lines.length ? sent : null;
        }
        return json({ card: card || EMPTY_CARD, updated_at: card ? "2026-12-24T12:00:00Z" : null, saved: Boolean(card) });
      }
      if (p === "/conversations/history" && req.method() === "GET") {
        const ask = new URL(req.url()).searchParams;
        server.historyCalls.push(["GET", Object.fromEntries(ask)]);
        if (server.historyDown) return route.abort("internetdisconnected");
        const q = (ask.get("q") || "").toLowerCase();
        const from = ask.get("from") ? new Date(ask.get("from")) : null;
        const before = ask.get("before") ? new Date(ask.get("before")) : null;
        const found = (x) => {
          if (!q) return null;
          const where = [];
          if ((x.mine.title || "").toLowerCase().includes(q)) where.push("title");
          if ((x.mine.note || "").toLowerCase().includes(q)) where.push("note");
          if ((x.conversation.participants || []).some((who) => (who.display_name || "").toLowerCase().includes(q))) where.push("people");
          const said = x.words.find((w) => w.toLowerCase().includes(q));
          if (said) where.push("words");
          return where.length ? { found_in: where, words: said || null } : false;
        };
        const rows = past
          .filter((x) => !ask.get("bookmarked") || x.mine.bookmarked)
          .filter((x) => (!from || new Date(x.conversation.started_at) >= from) && (!before || new Date(x.conversation.started_at) < before))
          .map((x) => ({ x, match: found(x) }))
          .filter((r) => r.match !== false);
        const start = Number(ask.get("cursor") || 0);
        const limit = Number(ask.get("limit") || 20);
        return json({
          items: rows.slice(start, start + limit).map(({ x, match }) => ({ conversation: x.conversation, mine: x.mine, is_owner: x.is_owner, match })),
          next_cursor: start + limit < rows.length ? String(start + limit) : null,
          // how long a backup is kept: the server says it with the list (REVIEW-R63, R63-W1)
          ...(facts?.backup_days ? { backup_days: facts.backup_days } : {}),
        });
      }
      if (p === "/conversations/history/delete" && req.method() === "POST") {
        const { ids } = req.postDataJSON();
        server.historyCalls.push(["DELETE", ids]);
        const out = { deleted: [], removed_from_list: [], not_found: [] };
        for (const id of ids) {
          const x = past.find((y) => y.conversation.id === id);
          if (!x) out.not_found.push(id);
          else (x.is_owner ? out.deleted : out.removed_from_list).push(id);
        }
        past = past.filter((x) => !ids.includes(x.conversation.id));
        return json(out);
      }
      const mark = p.match(/^\/conversations\/([^/]+)\/mark$/);
      if (mark && req.method() === "PUT") {
        const changes = req.postDataJSON();
        server.historyCalls.push(["MARK", mark[1], changes]);
        const x = past.find((y) => y.conversation.id === mark[1]);
        if (!x) return json({ detail: "Not Found" }, 404);
        const text = (key) => (key in changes ? String(changes[key] || "").trim() || null : x.mine[key]);
        x.mine = { title: text("title"), note: text("note"), bookmarked: "bookmarked" in changes ? Boolean(changes.bookmarked) : x.mine.bookmarked };
        return json(x.mine);
      }
      if (p === "/me/privacy" || p.startsWith("/me/privacy/")) {
        if (!facts) return json({ detail: "Not Found" }, 404);
        const method = req.method();
        server.privacyCalls.push([method, p.replace("/me/privacy", "") || "/", method === "PUT" ? req.postDataJSON() : null]);
        if (p === "/me/privacy/export") {
          return json({
            what_this_is: "A copy of what TalkMotion's conversation service keeps for your account.",
            not_in_this_copy: ["Copies in backups."],
            conversations_left_out_because_there_are_too_many: false,
            conversations: past.map((x) => ({ id: x.conversation.id, my_title: x.mine.title, said: x.words })),
          });
        }
        if (p === "/me/privacy/deletion-request") {
          if (method === "DELETE") {
            facts = { ...facts, deletion_request: null };
            return route.fulfill({ status: 204, body: "" });
          }
          const again = Boolean(facts.deletion_request);
          facts = { ...facts, deletion_request: facts.deletion_request || { requested_at: "2026-12-25T09:30:00Z" } };
          return json(facts.deletion_request, again ? 200 : 201);
        }
        if (method === "PUT") {
          // A shorter time deletes what is older than it (bookmarked ones are not counted here).
          const days = req.postDataJSON().keep_conversations_days;
          const gone = days == null ? 0 : facts.older_than[String(days)] || 0;
          facts = {
            ...facts,
            keep_conversations_days: days,
            covered: facts.covered - gone,
            older_than: Object.fromEntries(Object.entries(facts.older_than).map(([k, v]) => [k, days != null && Number(k) >= days ? 0 : Math.max(0, v - gone)])),
          };
        }
        return json(facts);
      }
      if (p.startsWith("/language/explain")) {
        if (!documents) return json({ detail: "Not Found" }, 404);
        if (p === "/language/explain/info") {
          server.documentCalls.push(["INFO"]);
          if (server.documentsDown) return route.abort("internetdisconnected");
          return json(documents.info);
        }
        if (p === "/language/explain/ask") {
          const body = req.postDataJSON();
          server.documentCalls.push(["ASK", body]);
          return json(documents.ask(body));
        }
        const sent = formParts(req);
        if (p === "/language/explain/read") {
          server.documentCalls.push(["READ", sent]);
          // read() and explain() may answer later (a promise): a journey holds one to see the page wait.
          return Promise.resolve(documents.read(server.documentCalls.filter((c) => c[0] === "READ").length, sent))
            .then((answer) => (answer ? json(answer) : json({ detail: "Nothing could be read on this page. Try a clearer photo." }, 422)));
        }
        server.documentCalls.push(["EXPLAIN", sent]);
        return Promise.resolve(documents.explain(sent)).then((answer) => json(answer));
      }
      if (p === "/conversations" && req.method() === "POST") {
        const asked = req.postDataJSON();
        server.created.push(asked);
        // A conversation for two phones comes with its join code, as the API gives it.
        if (asked.mode === "two_device") {
          return json({ id: "c1", mode: "two_device", join_code: "ABC234", join_code_expires_at: "2026-12-24T12:30:00Z" }, 201);
        }
        return json({ id: "c1", mode: "same_device" }, 201);
      }
      if (p === "/conversations") return json([]); // no past conversations
      if (/^\/conversations\/[^/]+\/utterances/.test(p)) {
        const after = Number(new URL(req.url()).searchParams.get("after_id") || 0);
        return json({ items: server.remembers ? server.spoken.filter((u) => u.id > after).map((u) => mine(u.id, u.text)) : [] });
      }
      if (/^\/signs\//.test(p) || (!school && p.startsWith("/stand-in/")) || (dictionary && p === "/dictionary/lookup")) {
        if (!dictionary) return json({ detail: "Not Found" }, 404);
        const method = req.method();
        return dictionary.handle({
          method, path: p, json, query: new URL(req.url()).searchParams,
          body: method === "GET" || method === "DELETE" ? null : req.postDataJSON(),
          empty: () => route.fulfill({ status: 204, body: "" }),
          file: (body, contentType) => route.fulfill({ status: 200, contentType, body }),
        });
      }
      if (p.startsWith("/community/")) {
        if (!people) return json({ detail: "Not Found" }, 404);
        const method = req.method();
        return people.handle({ method, path: p, json, body: method === "PUT" || method === "POST" ? req.postDataJSON() : null, empty: () => route.fulfill({ status: 204, body: "" }) });
      }
      if (school && p === "/stand-in/drawn-sign.mp4") return route.fulfill({ status: 200, contentType: "video/mp4", body: fs.readFileSync(CLIP) });
      if (school && p.startsWith("/learn/")) {
        const method = req.method();
        return school.handle({ method, path: p, json, body: method === "PUT" || method === "POST" ? req.postDataJSON() : null, empty: () => route.fulfill({ status: 204, body: "" }) });
      }
      if (p.startsWith("/learn/sets")) return json({ sets: [] });
      if (p.startsWith("/learn/progress")) return json({ words: [] });
      if (p === "/phrases" || p.startsWith("/phrases/")) {
        if (server.phrasesDown) return route.abort("internetdisconnected");
        const method = req.method();
        if (p === "/phrases" && method === "GET") {
          const repair = new URL(req.url()).searchParams.get("repair") === "true";
          return json({ items: board.filter((x) => repair || x.own || x.phrase_set !== "repair") });
        }
        const body = method === "GET" || method === "DELETE" ? null : req.postDataJSON();
        server.phraseCalls.push([method, p, body]);
        const fav = p.match(/^\/phrases\/([^/]+)\/favourite$/);
        const one = p.match(/^\/phrases\/([^/]+)$/);
        if (fav) {
          board = board.map((x) => (x.id === fav[1] ? { ...x, favourite: method === "PUT" } : x));
          return json({}, 204);
        }
        if (p === "/phrases/order" && method === "PUT") {
          const slots = board.map((x, i) => (body.ids.includes(x.id) ? i : -1)).filter((i) => i >= 0);
          const moved = body.ids.map((id) => board.find((x) => x.id === id));
          slots.forEach((slot, i) => { board[slot] = moved[i]; });
          return json({}, 204);
        }
        if (p === "/phrases" && method === "POST") {
          const item = { id: `own-${board.length + 1}`, phrase_set: body.phrase_set || "mine", text: body.text, own: true, label: null, favourite: false };
          const at = board.findIndex((x) => x.phrase_set === item.phrase_set);
          board.splice(at < 0 ? board.length : at, 0, item);
          return json(item, 201);
        }
        if (one && method === "PATCH") {
          board = board.map((x) => (x.id === one[1] ? { ...x, ...(body.text ? { text: body.text } : {}), ...(body.phrase_set ? { phrase_set: body.phrase_set } : {}) } : x));
          return json(board.find((x) => x.id === one[1]));
        }
        if (one && method === "DELETE" && one[1] !== "order") board = board.filter((x) => x.id !== one[1]);
        return json({}, 204);
      }
      if (p.startsWith("/voices")) return json([]);
      // The shared sign models this account may use; none unless the journey gives some.
      if (p === "/sign/models") return json({ models: signModels });
      return json({});
    },
    onSocket(ws) {
      if (server.socketDown) {
        // Closed before it is open: the page sees a connection that could not be made.
        ws.close({ code: 1012, reason: "down" });
        return;
      }
      if (server.endedAway) {
        ws.close({ code: 4409, reason: "ended" });
        return;
      }
      server.socket = ws;
      ws.onMessage((raw) => {
        const m = JSON.parse(String(raw));
        const dead = server.dead?.ws === ws ? server.dead.how : null;
        if (dead === "lost") return;
        const back = (text) => (dead && dead !== "before-sound") || ws.send(text);
        const sound = (u) => {
          u.to = ws;
          if (dead) return; // sent into a connection that is gone: nobody hears it
          server.played.push(u.text);
          const voice = server.serverVoice;
          server.serverVoice = null;
          if (voice) {
            const speech = randomUUID();
            const id = Buffer.from(speech.replace(/-/g, ""), "hex");
            const wav = silence(400);
            const part = voice === "whole" ? wav : wav.subarray(0, wav.length / 2);
            ws.send(envelope("speak.start", { utterance_id: u.id, speech_id: speech, mime_type: "audio/wav", text: u.text }));
            ws.send(Buffer.concat([id, part]));
            if (voice === "whole") ws.send(envelope("speak.done", { utterance_id: u.id, speech_id: speech, text: u.text, interrupted: false }));
            else ws.send(envelope("speak.fallback", { utterance_id: u.id, text: u.text, reason: "tts_interrupted" }));
            return;
          }
          ws.send(envelope("speak.fallback", { utterance_id: u.id, text: u.text, reason: "browser_tts" }));
        };
        const where = (u) => (server.sounds ? { sound: u.to === ws ? "here" : "lost" } : {});
        server.sent.push(m);
        // A conversation asked for as "not kept" (WP13) says so to everyone in it, with the minutes.
        if (m.type === "hello") {
          back(hello({ ...server.conversation, ...(server.created.at(-1)?.temporary ? { temporary: true, delete_after_minutes: facts?.not_kept_minutes ?? 15 } : {}) }, server.answers ? { speak_ack: 1 } : {}));
        }
        if (m.type === "draft.request" && server.suggest) {
          back(envelope("draft.suggestions", { draft_id: `d${server.sent.length}`, kind: m.payload.kind, request_id: m.payload.request_id, auto: m.payload.auto, ...server.suggest(m.payload) }));
        }
        if (m.type === "ping") back(envelope("pong", { ref_id: m.id }));
        const client = m.payload?.client_msg_id || null;
        const known = server.answers && client && server.spoken.find((u) => u.client === client);
        if (m.type === "speak.check") back(envelope(known ? "speak.accepted" : "speak.unknown", { client_msg_id: client, ref_id: m.id, ...(known ? { duplicate: true, utterance_id: known.id, ...where(known) } : { pending: false }) }));
        if (m.type === "speak.confirm") {
          const u = known || { id: 900 + server.sent.length, text: m.payload.text, client, to: server.sounds ? ws : null };
          if (!known) {
            server.spoken.push(u);
            back(envelope("utterance.final", mine(u.id, u.text)));
          }
          const again = Boolean(known) && server.sounds && m.payload.replay === true && (known.to !== ws || m.payload.not_played === true);
          if (again) u.to = ws;
          if (server.answers) back(envelope("speak.accepted", { client_msg_id: client, utterance_id: u.id, duplicate: Boolean(known), ref_id: m.id, ...where(u) }));
          if (server.sounds && (!known || again)) sound(u);
          if (dead === "before-sound") server.dead.how = "lost";
        }
      });
    },
  };
  return server;
}

/** A WAV file with nothing to hear in it, so that a browser really plays a sound to its end. */
function silence(ms) {
  const data = Buffer.alloc(Math.round(8 * ms), 128); // 8000 samples a second, 8 bits, one channel
  const head = Buffer.alloc(44);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8, "latin1");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(8000, 24);
  head.writeUInt32LE(8000, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write("data", 36, "latin1");
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

/** Width and height of a JPEG, from its frame header; null when the bytes are not a JPEG. */
export function jpegSize(buf) {
  if (!buf || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let at = 2;
  while (at + 9 < buf.length) {
    if (buf[at] !== 0xff) return null;
    const marker = buf[at + 1];
    const length = buf.readUInt16BE(at + 2);
    // SOF0 to SOF15, without the three that are not frame headers (DHT, JPG, DAC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(at + 5), width: buf.readUInt16BE(at + 7) };
    }
    at += 2 + length;
  }
  return null;
}

/** What a form sent: { text } or { image: { bytes, jpeg, width, height } } (multipart/form-data). */
function formParts(req) {
  const body = req.postDataBuffer() || Buffer.alloc(0);
  const boundary = /boundary=(.+)$/.exec(req.headers()["content-type"] || "")?.[1];
  const out = {};
  if (!boundary) return out;
  const mark = Buffer.from(`--${boundary}`);
  for (let at = body.indexOf(mark); at >= 0; ) {
    const next = body.indexOf(mark, at + mark.length);
    if (next < 0) break;
    const part = body.subarray(at + mark.length + 2, next - 2); // without the line ends around it
    const split = part.indexOf("\r\n\r\n");
    const head = part.subarray(0, split).toString("latin1");
    const data = part.subarray(split + 4);
    const name = /name="([^"]+)"/.exec(head)?.[1];
    if (name === "text") out.text = data.toString("utf8");
    if (name === "image") {
      const size = jpegSize(data);
      out.image = { bytes: data.length, jpeg: Boolean(size), width: size?.width ?? null, height: size?.height ?? null };
    }
    at = next;
  }
  return out;
}

/**
 * A small PDF with one page for each list of lines, as bytes: plain text in Helvetica, which is
 * not inside the file (the reader draws it with a font of its own). Lines are ASCII only.
 */
export function makePdf(pages) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", null, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const kids = [];
  for (const lines of pages) {
    const content = `BT /F1 24 Tf 72 700 Td 34 TL ${lines.map((l) => `(${l.replace(/[()\\]/g, "\\$&")}) Tj T*`).join(" ")} ET`;
    const contentId = objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    kids.push(objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`));
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/**
 * A one-page PDF whose whole page is one picture kept as JPEG 2000, the way some scanners and
 * fax services store a page. `picture` is the bytes of a .jp2 file of `width` x `height` pixels.
 */
export function makeScanPdf(picture, { width, height }) {
  const draw = "q 612 0 0 792 0 0 cm /Im1 Do Q";
  const objects = [
    ["<< /Type /Catalog /Pages 2 0 R >>"],
    ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
    ["<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>"],
    [`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /JPXDecode /Length ${picture.length} >>\nstream\n`, picture, "\nendstream"],
    [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`],
  ];
  const chunks = [Buffer.from("%PDF-1.5\n", "latin1")];
  let at = chunks[0].length;
  const add = (piece) => {
    const bytes = Buffer.isBuffer(piece) ? piece : Buffer.from(piece, "latin1");
    chunks.push(bytes);
    at += bytes.length;
  };
  const offsets = objects.map((parts, i) => {
    const start = at;
    add(`${i + 1} 0 obj\n`);
    parts.forEach(add);
    add("\nendobj\n");
    return start;
  });
  const xref = at;
  add(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  add(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(chunks);
}

/**
 * A one-page PDF with a line of Japanese in a font that is not inside the file, and under it a
 * line of English. pdf.js cannot draw the first line without a character map, which this app
 * does not ship, and draws the second.
 */
export function makePdfWithoutItsFont() {
  const content = "BT /J 60 Tf 40 600 Td <93FA967B8CEA> Tj ET BT /E 60 Tf 40 200 Td (English) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /J 4 0 R /E 7 0 R >> >> /Contents 8 0 R >>",
    "<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3 /Encoding /90ms-RKSJ-H /DescendantFonts [5 0 R] >>",
    "<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /DW 1000 /FontDescriptor 6 0 R >>",
    "<< /Type /FontDescriptor /FontName /HeiseiMin-W3 /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let out = "%PDF-1.5\n";
  const offsets = objects.map((o, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** Someone who has used TalkMotion before: the first-time questions are answered. */
export const returningPerson = (accessibility = {}) => ({ version: 1, accessibility, onboarding: { state: "done", goals: [], dismissed: [] } });

/**
 * What seedDevice() is given: the starting state of a signed-in person's device, as plain values.
 * The tokens are made up; no server but the stand-in accepts them.
 */
export function seedValues({ theme = "light", lastSetup = null, storage = {}, account = null, ownFlags = true, voice = null, flags = FLAGS } = {}) {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const refresh = account ? `${part({ alg: "none", typ: "JWT" })}.${part({ sub: String(account), exp: 4102444800 })}.e2e` : "refresh-tok-signer";
  return [theme, ownFlags ? JSON.stringify(flags) : null, lastSetup ? JSON.stringify(lastSetup) : null, storage, refresh, voice];
}

/**
 * Puts the starting state into the page before any script of the app runs. It is sent to the
 * browser as text, by Playwright (openPerson) or inside index.html (standin.mjs), so it may use
 * nothing from this file and nothing a plain browser does not have.
 */
export function seedDevice([t, flags, setup, more, token, kind]) {
  localStorage.setItem("token", "tok-signer");
  localStorage.setItem("tm_access_token", "api-tok-signer");
  localStorage.setItem("tm_refresh_token", token);
  if (flags) localStorage.setItem("tm_flags", flags);
  if (kind) {
    window.__tmVoice = { said: [], failed: [], fail: 0 };
    const voices = kind === "local" ? [{ name: "Device voice", voiceURI: "device", lang: "en-US", localService: true, default: true }] : [];
    const synth = {
      speaking: false, pending: false, paused: false,
      getVoices: () => voices,
      speak(u) {
        // the silent utterance that unlocks audio on a tap is not something said
        const aloud = u.volume !== 0 && String(u.text || "").trim();
        if (aloud && window.__tmVoice.fail > 0) {
          window.__tmVoice.fail -= 1;
          window.__tmVoice.failed.push(u.text);
          setTimeout(() => u.onerror?.({ error: "synthesis-failed" }), 50);
          return;
        }
        if (aloud) window.__tmVoice.said.push({ text: u.text, voice: u.voice?.name || null });
        setTimeout(() => u.onend?.({}), 250);
      },
      cancel() {}, pause() {}, resume() {}, addEventListener() {}, removeEventListener() {},
    };
    Object.defineProperty(window, "speechSynthesis", { configurable: true, get: () => synth });
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; this.volume = 1; } };
  }
  if (!sessionStorage.getItem("tm_e2e_seeded")) {
    sessionStorage.setItem("tm_e2e_seeded", "1");
    localStorage.setItem("tm_theme", t);
    // As the app writes it (src/theme/startupTheme.js): the theme, and whose it is. In the older form
    // it was not read, and every page of a returning person began light and then changed colour.
    let owner = null;
    try {
      owner = JSON.parse(atob(localStorage.getItem("tm_refresh_token").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub || null;
    } catch {
      // no session, or a token that names nobody
    }
    localStorage.setItem("tm_theme_resolved", JSON.stringify({ t: t, u: owner }));
    if (setup) localStorage.setItem("tm_conv_last_setup", setup);
    // This device already belongs to this person, so their setup is kept (deviceOwner.js).
    localStorage.setItem("tm_device_owner", JSON.stringify({ api: "1", classic: "signer" }));
    for (const [k, v] of Object.entries(more)) localStorage.setItem(k, v);
  }
  // Speech recognition that never hears anything; `started` counts how often it was turned on.
  window.__tmRecognition = { started: 0 };
  class FakeRecognition extends EventTarget {
    start() { window.__tmRecognition.started += 1; this.onstart?.(); }
    stop() {}
    abort() {}
  }
  window.SpeechRecognition = FakeRecognition;
  window.webkitSpeechRecognition = FakeRecognition;
}

/**
 * A signed-in browser window. `lastSetup`: the conversation setup this device last used.
 * `account`: the stored session names this account, as a real one does (the app reads the
 * account's id from it when the server cannot be asked). `ownFlags: false`: the device has no
 * flag overrides of its own, so every flag is the server's. `voice`: stands in for the device's
 * speech ("local": one voice that runs on the device; "none": no voice); what it is asked to say
 * is kept in window.__tmVoice.said. window.__tmVoice.fail = n: the next n things fail with an error
 * instead, and are kept in window.__tmVoice.failed. Headless Chrome has no voices, so this is a stand-in, not a
 * check of a real voice.
 */
export async function openPerson(browser, { width, height, phone = width < 768, scale, theme = "light", server, lastSetup = null, forcedColors, storage = {}, account = null, ownFlags = true, voice = null }) {
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: scale || (phone ? 2 : 1), isMobile: phone, hasTouch: phone, ...(forcedColors ? { forcedColors } : {}),
  });
  await context.addInitScript(seedDevice, seedValues({ theme, lastSetup, storage, account, ownFlags, voice, flags: server.flags || FLAGS }));
  await context.route(/https:\/\/(i\.ytimg\.com|www\.googleapis\.com|www\.youtube\.com|js\.stripe\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\/.*/, (r) => r.fulfill({ status: 204, body: "" }));
  await context.route(/\/api\/v1\//, (r) => server.handle(r));
  const page = await context.newPage();
  await page.routeWebSocket(/\/ws\/conversations\//, (ws) => server.onSocket(ws));
  return { context, page };
}

export async function goto(page, web, url, selector) {
  await page.goto(web + url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector(selector, { timeout: 60000 });
}

/** Collects results; `finish()` writes them and gives the exit code. */
export function makeRecorder(name, out) {
  const results = [];
  return {
    record(where, what, ok, detail = "") {
      results.push({ where: String(where), what, ok: Boolean(ok), detail });
      console.log(`${ok ? "PASS" : "FAIL"} [${name}] ${where}: ${what}${detail && !ok ? `  (${detail})` : ""}`);
      return Boolean(ok);
    },
    /** Something to know that is not a failure, kept with the results. */
    note(where, what, detail) {
      results.push({ where: String(where), what, ok: true, note: true, detail });
      console.log(`NOTE [${name}] ${where}: ${what}  (${detail})`);
    },
    finish() {
      fs.writeFileSync(path.join(out, `results-${name}.json`), JSON.stringify(results, null, 1));
      // A note is not a check: it is counted by itself, so "n of n" is checks only.
      const checks = results.filter((r) => !r.note);
      const notes = results.length - checks.length;
      const failed = checks.filter((r) => !r.ok).length;
      console.log(`[${name}] ${checks.length - failed} of ${checks.length} checks passed${notes ? `, ${notes} note${notes === 1 ? "" : "s"}` : ""}`);
      return failed ? 1 : 0;
    },
  };
}

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Every axe-core WCAG 2.2 A and AA rule on the page as it is now; one line per rule broken. */
export async function axe(page, { rules = {}, exclude = [] } = {}) {
  // A colour half-way through a change is not a colour of the page: wait until what is moving
  // (a theme change, a dialog opening, a button fading back from its pressed look) has finished.
  // On a busy machine a scan used to catch such colours now and then (R48-W3). Animations that
  // never end (a spinner) are not waited for.
  await page
    .waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming?.().iterations === Infinity), null, { timeout: 5000 })
    .catch(() => {});
  await page.evaluate((src) => { if (!window.axe) (0, eval)(src); }, AXE);
  return page.evaluate(async ([tags, r, ex]) => {
    const res = await window.axe.run(ex.length ? { exclude: ex } : document, { runOnly: { type: "tag", values: tags }, rules: r, resultTypes: ["violations"] });
    return res.violations.map((v) => ({
      id: v.id, impact: v.impact, count: v.nodes.length,
      nodes: v.nodes.slice(0, 6).map((n) => ({ target: n.target.join(" "), html: n.html.slice(0, 160), why: (n.any[0] || n.all[0] || n.none[0])?.message || "", by: ((n.any[0] || n.all[0] || n.none[0])?.relatedNodes || []).slice(0, 2).map((r) => r.target.join(" ")).join(", ") })),
    }));
  }, [AXE_TAGS, rules, exclude]);
}

export const axeText = (violations) => violations.map((v) => `${v.id} x${v.count}: ${v.nodes.map((n) => `${n.target} {${n.why.slice(0, 140)}}${n.by ? ` (see ${n.by})` : ""}`).join(" | ")}`).join(" ;; ");

export const sideways = (page) => page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));

/**
 * Text cut off by a box that cannot be scrolled: a line of visible text that reaches more than
 * 2 px outside an overflow-hidden ancestor. Boxes meant only for screen readers are left out.
 * Gives { cut, shortened }: `shortened` is text the page shortens on purpose, with an ellipsis or
 * a limit on the number of lines (a card's description, a name in a narrow bar). It is listed so a
 * person can judge it, and is not counted as cut.
 */
export const clippedText = (page) => page.evaluate(() => {
  const out = [];
  const shortened = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    const text = node.textContent.trim();
    if (!text || !el || /^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(el.tagName) || el.closest("svg, [aria-hidden=true]")) continue;
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
    if (!rects.length) continue;
    for (let box = el; box && box !== document.body; box = box.parentElement) {
      const s = getComputedStyle(box);
      const b = box.getBoundingClientRect();
      if (b.width <= 2 || b.height <= 2 || s.clipPath !== "none" || (s.clip && s.clip !== "auto")) break; // visually hidden on purpose
      const x = /(hidden|clip)/.test(s.overflowX);
      const y = /(hidden|clip)/.test(s.overflowY);
      // What a scrolling box hides can be scrolled to; stop there.
      if (/(auto|scroll)/.test(s.overflowX + s.overflowY)) break;
      const cut = rects.some((r) => (x && (r.left < b.left - 2 || r.right > b.right + 2)) || (y && (r.top < b.top - 2 || r.bottom > b.bottom + 2)));
      if (cut) {
        const onPurpose = s.textOverflow === "ellipsis" || (s.webkitLineClamp && s.webkitLineClamp !== "none");
        (onPurpose ? shortened : out).push(`"${text.slice(0, 40)}" in ${box.tagName.toLowerCase()}.${String(box.className).split(" ").slice(0, 2).join(".")}`);
        break;
      }
    }
  }
  return { cut: [...new Set(out)], shortened: [...new Set(shortened)] };
});

/** Records "no text is cut off"; text shortened on purpose is noted, not failed. */
export async function recordText({ record, note }, where, what, page) {
  const { cut, shortened } = await clippedText(page);
  record(where, what, cut.length === 0, cut.join(" | "));
  if (shortened.length) note(where, `${what}: shortened on purpose, with an ellipsis or a line limit`, shortened.join(" | "));
}

/**
 * Tab from the top of the page to the end (or `max` stops). For each stop: its name, whether it is
 * on screen and not covered, and whether focus changes how it looks (outline, shadow, border or
 * background of the control or the box around it). How well that change stands out is not measured.
 */
export async function walkFocus(page, { max = 60 } = {}) {
  await page.evaluate(() => {
    document.activeElement?.blur();
    window.scrollTo(0, 0);
    if (!document.getElementById("tm-e2e-still")) {
      const s = document.createElement("style");
      s.id = "tm-e2e-still";
      // No animation or smooth scrolling, so each stop is measured where it ends up.
      s.textContent = "*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}";
      document.head.append(s);
    }
    window.__look = (el) => {
      const parts = [];
      for (let n = el, i = 0; n && i < 4 && n !== document.body; n = n.parentElement, i += 1) {
        for (const pseudo of [null, "::before", "::after"]) {
          const s = getComputedStyle(n, pseudo);
          const outline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 ? `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}` : "";
          parts.push([outline, s.boxShadow, s.borderColor, s.borderWidth, s.backgroundColor, s.textDecorationLine].join("/"));
        }
      }
      return parts.join("|");
    };
    window.__stops = [];
  });
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press("Tab");
    const go = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return false;
      if (window.__stops.some((s) => s.el === el)) return false; // back at the start
      // The box a person sees for this control: antd hides the real input of a select, a radio
      // button or a switch inside it.
      const holder = el.closest(".ant-select, .ant-radio-button-wrapper, .ant-switch, label") || el;
      const r = holder.getBoundingClientRect();
      const visible = r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
      const hit = visible ? document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2))) : null;
      const covered = Boolean(hit) && !holder.contains(hit) && !hit.contains(holder);
      const name = (el.getAttribute("aria-label") || el.innerText || el.getAttribute("placeholder") || el.id || "").trim().replace(/\s+/g, " ").slice(0, 50);
      window.__stops.push({ el, name: `${el.getAttribute("role") || el.tagName.toLowerCase()}: ${name}`, visible, covered, look: window.__look(el) });
      return true;
    });
    if (!go) break;
  }
  return page.evaluate(() => {
    document.activeElement?.blur();
    return window.__stops.map(({ el, look, ...rest }) => ({ ...rest, shows: el.isConnected ? window.__look(el) !== look : null }));
  });
}

/** Tab until the control with this accessible name has focus. False if it is never reached. */
export async function tabTo(page, name, { max = 80 } = {}) {
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press("Tab");
    const got = await page.evaluate(() => {
      const el = document.activeElement;
      return el && el !== document.body ? (el.getAttribute("aria-label") || el.innerText || el.labels?.[0]?.innerText || el.getAttribute("placeholder") || "").trim().replace(/\s+/g, " ") : "";
    });
    if (got === name) return i + 1;
  }
  return false;
}

/**
 * The box of an element once it has stopped moving and growing (a dialog that opens with an
 * animation is small for its first frames; under load that lasts longer than any fixed wait,
 * R57-T2). Reads the box until two readings 120 ms apart are the same, for at most `timeout`;
 * then returns the last reading, so a check on it still fails when the element never settles.
 */
export async function settledBox(locator, { timeout = 6000 } = {}) {
  const until = Date.now() + timeout;
  let last = await locator.boundingBox();
  while (Date.now() < until) {
    await locator.page().waitForTimeout(120);
    const now = await locator.boundingBox();
    if (last && now && ["x", "y", "width", "height"].every((k) => Math.abs(now[k] - last[k]) < 0.5)) return now;
    last = now;
  }
  return last;
}
