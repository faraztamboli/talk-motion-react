/**
 * Words a person chose to say are never lost without a word (REVIEW-R68, R68-W1).
 *
 * The fault: a connection can be gone while the browser still calls it open. Speak then emptied
 * the box, nothing reached the server, and nothing said so, with `offline_mode` on or off.
 *
 * What must hold, with the flag on and off, and with both kinds of server (one that answers for
 * each message, and the one from before, which only answers `ping`):
 * - until the server has answered, the words are on the screen or on their way to it;
 * - the person is told when they were not said, or when that cannot be found out;
 * - a connection that no longer answers is replaced, and the page stops saying "Online";
 * - nothing is said twice.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook, screen } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import { UNDELIVERED_KEY } from "./undeliveredStore";
import useConversationSocket, { ANSWER_WAIT_MS, SLOW_ANSWER_MS, SOUND_SLOW_MS, SPEAK_QUEUE_MAX_MS } from "./hooks/useConversationSocket";
import { resetPreferencesForTests } from "../preferences/store";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

const api = vi.hoisted(() => ({ listUtterances: null, tts: [], player: null }));
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("./hooks/useMicStream", () => ({
  default: (props) => ({ supported: true, active: Boolean(props.enabled), level: 0, error: null }),
  micStreamSupported: () => true,
}));
vi.mock("./hooks/useBrowserASR", () => ({
  default: () => ({ supported: true, listening: false, error: null }),
  browserASRSupported: () => true,
}));
vi.mock("./hooks/useTTSPlayer", async (importOriginal) => ({
  ...(await importOriginal()),
  default: (options) => {
    api.player = options;
    return { begin() {}, end() {}, speakText() {}, chunk() {}, unlock() {}, sayOnDevice: (text, done) => { api.tts.push(text); done(true); } };
  },
}));
vi.mock("./api", () => ({
  listUtterances: (...args) => api.listUtterances(...args),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({}),
  transcriptToText: () => "",
}));

const WORDS = "I am allergic to penicillin.";
const TITLE = {
  sending: "Still sending. Not said yet.",
  checking: "This may not have been said.",
  queued: "Not said yet: there is no connection.",
  unsent: "Not said: the connection dropped.",
  refused: "Not said: TalkMotion could not say it just now.",
  unknown: "This may not have been said: the connection dropped.",
  unheard: "This may not have been heard.",
};

const hello = (answers) => ({
  type: "hello.ack",
  payload: {
    participant_id: "me", role: "primary", display_name: "Me", is_owner: true,
    conversation: { settings: {}, spoken_language: "en" },
    asr_provider: "browser", asr_server_side: false, tts_provider: "browser", llm_available: false,
    ...(answers ? { speak_ack: 1 } : {}),
    participants: [{ participant_id: "me", role: "primary", display_name: "Me", online: true }],
  },
});
// Signed in: whose words the tab keeps is written with them (keptWords.js).
const SIGNED_IN = { apiAuth: { status: "authenticated", user: { id: "1" }, error: null } };
const last = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
const of = (ws, type) => ws.sentJson().filter((m) => m.type === type);
const everySent = () => FakeWebSocket.instances.flatMap((ws) => of(ws, "speak.confirm"));
const kept = () => JSON.parse(sessionStorage.getItem(UNDELIVERED_KEY) || "null");
const box = () => screen.getByRole("textbox", { name: "Type what you want to say" });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const pass = (ms) => act(async () => { vi.advanceTimersByTime(ms); await Promise.resolve(); });

let restore;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetPreferencesForTests();
  api.listUtterances = () => Promise.resolve({ items: [] });
  api.tts = [];
  restore = installFakeWebSocket();
  vi.useFakeTimers();
});
afterEach(() => {
  restore();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

async function open({ flags, answers }) {
  const view = renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} />, {
    preloadedState: { ...SIGNED_IN, flags: flagsState({ conversation_v2: true, ...flags }) },
  });
  const ws = await connected(answers);
  return { ws, view };
}
async function connected(answers) {
  const ws = last();
  act(() => ws.serverOpen());
  act(() => ws.serverSend(hello(answers)));
  await flush();
  return ws;
}
const say = (words = WORDS) => {
  fireEvent.change(box(), { target: { value: words } });
  fireEvent.keyDown(box(), { key: "Enter" });
};
/** What each kind of server sends back for the newest speak.confirm it was sent. */
function answer(ws, answers) {
  const m = of(ws, "speak.confirm").at(-1);
  const ping = of(ws, "ping").at(-1);
  if (answers) act(() => ws.serverSend({ type: "speak.accepted", payload: { client_msg_id: m.payload.client_msg_id, utterance_id: 7, duplicate: false, ref_id: m.id } }));
  act(() => ws.serverSend({ type: "pong", payload: { ref_id: ping.id } }));
}

const FLAGS = {
  "offline_mode on": { workspace: true, offline_mode: true },
  "offline_mode off": { workspace: true },
  "no flags at all": {},
};
const cases = Object.entries(FLAGS).flatMap(([name, flags]) => [
  [`${name}, a server that answers for each message`, { flags, answers: true }],
  [`${name}, the server from before`, { flags, answers: false }],
]);

describe.each(cases)("%s", (_name, setup) => {
  it("said and answered: nothing is shown, and the connection is left alone", async () => {
    const { ws } = await open(setup);
    say();
    expect(box().value).toBe("");
    answer(ws, setup.answers);
    await pass(ANSWER_WAIT_MS * 3);
    Object.values(TITLE).forEach((title) => expect(screen.queryByText(title)).toBeNull());
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(everySent()).toHaveLength(1);
  });

  it("the connection is dead but looks open: the words are shown, the page stops saying it is connected, and they are said once or given back", async () => {
    const { ws } = await open(setup);
    say(); // nothing answers
    expect(of(ws, "speak.confirm")).toHaveLength(1);
    await pass(SLOW_ANSWER_MS);
    expect(screen.getByText(TITLE.sending)).toBeTruthy();
    expect(screen.getByText(WORDS)).toBeTruthy();
    await pass(ANSWER_WAIT_MS - SLOW_ANSWER_MS);
    // the browser never said the connection closed: the page found out by itself
    expect(ws.closedWith).toBeTruthy();
    expect(screen.getByText(TITLE.checking)).toBeTruthy();
    expect(screen.getByText(WORDS)).toBeTruthy();
    await pass(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(screen.getByText(WORDS)).toBeTruthy();
    const next = await connected(setup.answers);
    if (setup.answers) {
      // sent again with the same id: this server never says one message twice
      const [first] = of(ws, "speak.confirm");
      const [again] = of(next, "speak.confirm");
      expect(again.payload).toMatchObject({ text: WORDS, client_msg_id: first.payload.client_msg_id });
      expect(again.payload.age_ms).toBeGreaterThanOrEqual(ANSWER_WAIT_MS);
      answer(next, true);
      expect(screen.queryByText(WORDS)).toBeNull();
    } else {
      // never sent again by itself: this server would say it twice
      expect(of(next, "speak.confirm")).toHaveLength(0);
      expect(screen.getByText(TITLE.unknown)).toBeTruthy();
      expect(screen.getByText(WORDS)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Say it again" }));
      expect(of(next, "speak.confirm").map((m) => m.payload.text)).toEqual([WORDS]);
      answer(next, false);
      expect(screen.queryByText(WORDS)).toBeNull();
    }
  });

  it("the server did get them, only its answer was lost: they are not said again", async () => {
    const { ws } = await open(setup);
    say();
    await pass(ANSWER_WAIT_MS);
    api.listUtterances = () => Promise.resolve({ items: [
      { id: 6, participant_id: "me", source: "speech", text: "something the microphone heard", spoken_ts: "2026-12-26T10:00:00Z" },
      { id: 7, participant_id: "me", source: "typed", text: WORDS, spoken_ts: "2026-12-26T10:00:01Z" },
    ] });
    await pass(1000);
    const next = await connected(setup.answers);
    if (setup.answers) {
      const [again] = of(next, "speak.confirm");
      act(() => next.serverSend({ type: "speak.accepted", payload: { client_msg_id: again.payload.client_msg_id, utterance_id: 7, duplicate: true } }));
    } else {
      expect(everySent()).toHaveLength(1);
    }
    Object.values(TITLE).forEach((title) => expect(screen.queryByText(title)).toBeNull());
    expect(of(ws, "speak.confirm")).toHaveLength(1);
  });

  it("the conversation cannot be read after the reconnect: the words are still there, not taken for said", async () => {
    await open(setup);
    say();
    await pass(ANSWER_WAIT_MS);
    api.listUtterances = () => Promise.reject(new Error("no network"));
    await pass(1000);
    await connected(setup.answers);
    expect(setup.answers ? everySent().length : screen.getAllByText(TITLE.unknown).length).toBeGreaterThan(0);
    if (!setup.answers) expect(screen.getByText(WORDS)).toBeTruthy();
  });

  it("away for longer than ten seconds: they are not said by themselves any more", async () => {
    const { ws } = await open(setup);
    say();
    await pass(ANSWER_WAIT_MS);
    vi.setSystemTime(Date.now() + SPEAK_QUEUE_MAX_MS);
    await pass(1000);
    const next = await connected(setup.answers);
    expect(of(next, "speak.confirm")).toHaveLength(0);
    if (setup.answers) {
      const [ask] = of(next, "speak.check"); // asked about, which says nothing
      expect(ask.payload).toEqual({ client_msg_id: of(ws, "speak.confirm")[0].payload.client_msg_id });
      act(() => next.serverSend({ type: "speak.unknown", payload: { client_msg_id: ask.payload.client_msg_id, pending: false } }));
      expect(screen.getByText(TITLE.unsent)).toBeTruthy();
    } else expect(screen.getByText(TITLE.unknown)).toBeTruthy();
    expect(screen.getByText(WORDS)).toBeTruthy();
    // a new decision by the person keeps the id, so a server that had it does not say it twice
    fireEvent.click(screen.getByRole("button", { name: setup.answers ? "Say it now" : "Say it again" }));
    const [again] = of(next, "speak.confirm");
    expect(again.payload.client_msg_id).toBe(of(ws, "speak.confirm")[0].payload.client_msg_id);
    expect(again.payload).not.toHaveProperty("age_ms");
  });

  it("several things said into a dead connection are all kept", async () => {
    await open(setup);
    say("First.");
    say("Second.");
    await pass(ANSWER_WAIT_MS);
    expect(screen.getAllByText(TITLE.checking)).toHaveLength(2);
    expect(screen.getByText("First.")).toBeTruthy();
    expect(screen.getByText("Second.")).toBeTruthy();
  });

  it("a refusal gives the words back, and does not blame the connection", async () => {
    const { ws } = await open(setup);
    say();
    const [m] = of(ws, "speak.confirm");
    act(() => ws.serverSend({ type: "error", payload: { code: "rate_limited", message: "Too many messages, slow down", ref_id: m.id } }));
    act(() => ws.serverSend({ type: "pong", payload: { ref_id: of(ws, "ping").at(-1).id } }));
    expect(screen.getByText(TITLE.refused)).toBeTruthy();
    expect(screen.getByText(WORDS)).toBeTruthy();
    expect(screen.getByText("Too many messages, slow down")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(WORDS)).toBeNull();
  });

  it("the connection is closed for good: the words stay on the screen", async () => {
    const { ws } = await open(setup);
    say();
    act(() => ws.serverClose(4403));
    expect(screen.getByText(TITLE.unknown)).toBeTruthy();
    expect(screen.getByText(WORDS)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Say it again" }).disabled).toBe(true);
  });

  it("the browser says the network is gone: a connection that no longer answers is given up without waiting for the next words", async () => {
    const { ws } = await open(setup);
    act(() => window.dispatchEvent(new Event("offline")));
    expect(of(ws, "ping")).toHaveLength(1);
    await pass(ANSWER_WAIT_MS);
    expect(ws.closedWith).toBeTruthy();
    await pass(1000);
    const next = await connected(setup.answers);
    act(() => window.dispatchEvent(new Event("offline"))); // a false alarm: it answers
    act(() => next.serverSend({ type: "pong", payload: { ref_id: of(next, "ping").at(-1).id } }));
    await pass(ANSWER_WAIT_MS * 2);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });
});

// Kept is not heard (REVIEW-R70, A1): on one shared device this device plays the words, and the
// connection can go after the server has kept them and before their sound.
describe.each(Object.entries(FLAGS))("kept by the server, with %s", (_name, flags) => {
  const setup = { flags, answers: true };
  const accepted = (ws, sound, over = {}) => {
    const m = of(ws, "speak.confirm").at(-1);
    const id = m?.payload.client_msg_id || of(ws, "speak.check").at(-1).payload.client_msg_id;
    act(() => ws.serverSend({ type: "speak.accepted", payload: { client_msg_id: id, utterance_id: 7, duplicate: false, sound, ref_id: m?.id, ...over } }));
  };
  const pong = (ws) => act(() => ws.serverSend({ type: "pong", payload: { ref_id: of(ws, "ping").at(-1).id } }));
  const sound = (ws, id = 7) => act(() => ws.serverSend({ type: "speak.fallback", payload: { utterance_id: id, text: WORDS, reason: "browser_tts" } }));
  const nothingShown = () => Object.values(TITLE).forEach((title) => expect(screen.queryByText(title)).toBeNull());

  it("kept and heard: nothing is shown, and nothing is said a second time", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here");
    pong(ws);
    sound(ws);
    await pass(ANSWER_WAIT_MS * 5);
    nothingShown();
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(everySent()).toHaveLength(1);
  });

  it("the server's own voice counts once all of it has arrived", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here");
    pong(ws);
    act(() => ws.serverSend({ type: "speak.start", payload: { utterance_id: 7, speech_id: "s", mime_type: "audio/mpeg" } }));
    await pass(SOUND_SLOW_MS);
    expect(screen.getByText(TITLE.sending)).toBeTruthy();
    act(() => ws.serverSend({ type: "speak.done", payload: { utterance_id: 7, speech_id: "s", interrupted: false, text: WORDS } }));
    nothingShown();
  });

  it("the connection goes before the sound: it is noticed, and the words are asked for again, once", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here"); // and then nothing arrives any more
    await pass(SOUND_SLOW_MS);
    expect(screen.getByText(TITLE.sending)).toBeTruthy();
    await pass(ANSWER_WAIT_MS - SOUND_SLOW_MS);
    expect(ws.closedWith).toBeTruthy();
    expect(screen.getByText(TITLE.checking)).toBeTruthy();
    await pass(1000);
    const next = await connected(true);
    const [again] = of(next, "speak.confirm");
    expect(again.payload).not.toHaveProperty("replay"); // first: what became of them?
    accepted(next, "lost", { duplicate: true });
    const replay = of(next, "speak.confirm")[1];
    expect(replay.payload).toMatchObject({ text: WORDS, replay: true, client_msg_id: again.payload.client_msg_id });
    expect(replay.payload.age_ms).toBeGreaterThanOrEqual(ANSWER_WAIT_MS);
    expect(screen.getByText(WORDS)).toBeTruthy();
    accepted(next, "here", { duplicate: true });
    pong(next);
    sound(next);
    nothingShown();
    await pass(ANSWER_WAIT_MS * 5);
    nothingShown();
    expect(of(next, "speak.confirm")).toHaveLength(2);
  });

  it("the sound arrived and only the answer was lost: the repeat does not play it again", async () => {
    const { ws } = await open(setup);
    say();
    sound(ws);
    act(() => ws.serverClose(1006));
    await pass(1000);
    const next = await connected(true);
    accepted(next, "lost", { duplicate: true });
    nothingShown();
    expect(of(next, "speak.confirm")).toHaveLength(1);
    expect(of(next, "speak.confirm")[0].payload).not.toHaveProperty("replay");
  });

  it("the sound of other words does not count", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here");
    pong(ws);
    sound(ws, 6);
    await pass(SOUND_SLOW_MS);
    expect(screen.getByText(WORDS)).toBeTruthy();
  });

  it("back too late to say it by itself: the person is told, and can have it said", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here");
    act(() => ws.serverClose(1006));
    vi.setSystemTime(Date.now() + SPEAK_QUEUE_MAX_MS + 1);
    await pass(1000);
    const next = await connected(true);
    expect(of(next, "speak.confirm")).toHaveLength(0);
    accepted(next, "lost", { duplicate: true });
    expect(screen.getByText(TITLE.unheard)).toBeTruthy();
    expect(screen.getByText(WORDS)).toBeTruthy();
    expect(of(next, "speak.confirm")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Say it again" }));
    const [sent] = of(next, "speak.confirm");
    expect(sent.payload).toMatchObject({ text: WORDS, replay: true, client_msg_id: of(ws, "speak.confirm")[0].payload.client_msg_id });
    accepted(next, "here", { duplicate: true });
    sound(next);
    nothingShown();
  });

  it("the server was started again and does not know: it may have been heard, so the person is asked at once", async () => {
    const { ws } = await open(setup);
    say();
    act(() => ws.serverClose(1006));
    await pass(1000);
    const next = await connected(true);
    accepted(next, "unknown", { duplicate: true });
    expect(screen.getByText(TITLE.unheard)).toBeTruthy();
    expect(of(next, "speak.confirm")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Say it again" }));
    expect(of(next, "speak.confirm").at(-1).payload.replay).toBe(true);
    // the connection goes again: asked about first, not said by itself on the strength of that tap
    act(() => next.serverClose(1006));
    await pass(1000);
    const third = await connected(true);
    expect(of(third, "speak.confirm")[0].payload).not.toHaveProperty("replay");
  });

  it("still not heard after one repeat on this connection: the person is asked, it does not go round", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "lost");
    accepted(ws, "lost", { duplicate: true });
    expect(screen.getByText(TITLE.unheard)).toBeTruthy();
    expect(of(ws, "speak.confirm")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(WORDS)).toBeNull();
  });

  it("connected, and the sound never comes: the person is told", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here");
    for (let i = 0; i < 3; i += 1) {
      pong(ws);
      await pass(ANSWER_WAIT_MS);
    }
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(screen.getByText(TITLE.unheard)).toBeTruthy();
    // it does come, late: then it was heard
    sound(ws);
    nothingShown();
  });

  it("played by the other side's devices: nothing waits here", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "others");
    pong(ws);
    await pass(ANSWER_WAIT_MS * 4);
    nothingShown();
    expect(everySent()).toHaveLength(1);
  });

  // Arrived is not heard either (REVIEW-R71): the device's own voice can fail, or the browser can
  // refuse the sound.
  const played = (said, utteranceId = 7) => act(() => api.player.onResult({ utteranceId, said }));

  it("the device could not say them: the person is told, and Say it again has them said again", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here");
    pong(ws);
    sound(ws);
    nothingShown(); // it is being said now
    played(false);
    expect(screen.getByText(TITLE.unheard)).toBeTruthy();
    expect(screen.getByText(WORDS)).toBeTruthy();
    expect(everySent()).toHaveLength(1); // not by itself: the same voice would fail again
    // with the flag a reload does not lose them; without it nothing is kept
    if (setup.flags.offline_mode) expect(kept().items).toMatchObject([{ text: WORDS }]);
    else expect(kept()).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Say it again" }));
    const [first, again] = of(ws, "speak.confirm");
    expect(again.payload).toMatchObject({ text: WORDS, replay: true, not_played: true, client_msg_id: first.payload.client_msg_id });
    accepted(ws, "here", { duplicate: true });
    pong(ws);
    expect(screen.queryByText(TITLE.unheard)).toBeNull();
    sound(ws);
    played(true);
    await pass(ANSWER_WAIT_MS * 4);
    nothingShown();
    expect(everySent()).toHaveLength(2);
  });

  it("it fails a second time: the person is told again", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here");
    sound(ws);
    played(false);
    fireEvent.click(screen.getByRole("button", { name: "Say it again" }));
    accepted(ws, "here", { duplicate: true });
    sound(ws);
    played(false);
    expect(screen.getByText(TITLE.unheard)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    nothingShown();
    expect(kept()).toBeNull();
  });

  it("said again after it failed, and this time no sound comes: that is not taken for heard", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here");
    sound(ws);
    played(false);
    fireEvent.click(screen.getByRole("button", { name: "Say it again" }));
    accepted(ws, "here", { duplicate: true });
    pong(ws);
    await pass(SOUND_SLOW_MS);
    expect(screen.getByText(TITLE.sending)).toBeTruthy();
    expect(screen.getByText(WORDS)).toBeTruthy();
  });

  it("the voice fails before the server's answer is read: told all the same", async () => {
    const { ws } = await open(setup);
    say();
    sound(ws);
    played(false);
    accepted(ws, "here");
    expect(screen.getByText(TITLE.unheard)).toBeTruthy();
  });

  it("the voice fails after the answer that came later than the sound: told all the same", async () => {
    const { ws } = await open(setup);
    say();
    sound(ws);
    accepted(ws, "here");
    nothingShown();
    played(false);
    expect(screen.getByText(TITLE.unheard)).toBeTruthy();
  });

  it("another person's words this device could not say are not this person's to say again", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "others");
    sound(ws, 6);
    played(false, 6);
    nothingShown();
  });

  it("the connection drops while the device is saying them: said once, and nothing is shown", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here");
    sound(ws);
    act(() => ws.serverClose(1006));
    await pass(1000);
    await connected(true);
    played(true);
    await pass(ANSWER_WAIT_MS * 4);
    nothingShown();
    expect(everySent()).toHaveLength(1);
  });

  it("the connection drops, and then the device's voice fails: told, and said again only when asked", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here");
    sound(ws);
    act(() => ws.serverClose(1006));
    played(false); // while there is no connection
    expect(screen.getByText(TITLE.unheard)).toBeTruthy();
    await pass(1000);
    const next = await connected(true);
    await pass(ANSWER_WAIT_MS);
    expect(of(next, "speak.confirm")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Say it again" }));
    expect(of(next, "speak.confirm")).toHaveLength(1);
    accepted(next, "here", { duplicate: true });
    pong(next);
    sound(next);
    played(true);
    await pass(ANSWER_WAIT_MS * 4);
    nothingShown();
    expect(of(next, "speak.confirm")).toHaveLength(1);
  });

  it("the beginning of the sound is not the sound, also when it comes before the answer (R71-T2)", async () => {
    const { ws } = await open(setup);
    say();
    act(() => ws.serverSend({ type: "speak.start", payload: { utterance_id: 7, speech_id: "s", mime_type: "audio/mpeg" } }));
    accepted(ws, "here");
    pong(ws);
    await pass(SOUND_SLOW_MS);
    expect(screen.getByText(TITLE.sending)).toBeTruthy();
  });

  it("the connection goes after a failed voice: the words stay, and are not said by themselves", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here");
    sound(ws);
    played(false);
    act(() => ws.serverClose(1006));
    await pass(1000);
    const next = await connected(true);
    expect(of(next, "speak.confirm")).toHaveLength(0);
    expect(screen.getByText(TITLE.unheard)).toBeTruthy();
  });

  it("the words were deleted before they could be said again: not said, and said so", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "lost");
    const replay = of(ws, "speak.confirm")[1];
    act(() => ws.serverSend({ type: "error", payload: { code: "nothing_to_replay", message: "These words are no longer in the conversation", ref_id: replay.id } }));
    expect(screen.getByText(TITLE.refused)).toBeTruthy();
    expect(screen.getByText(WORDS)).toBeTruthy();
  });

  it("the connection is closed for good before the sound: the screen says it may not have been heard", async () => {
    const { ws } = await open(setup);
    say();
    accepted(ws, "here");
    act(() => ws.serverClose(4403));
    expect(screen.getByText(TITLE.unheard)).toBeTruthy();
  });
});

describe.each(Object.entries(FLAGS).filter(([, flags]) => !flags.offline_mode))("a reload while words are on their way, with %s", (_name, flags) => {
  it("nothing is kept in the tab, before or after the reload (the owner's decision on WP15-D4)", async () => {
    const setup = { flags, answers: true };
    const { view } = await open(setup);
    say();
    await pass(SLOW_ANSWER_MS);
    expect(screen.getByText(WORDS)).toBeTruthy(); // on the screen they are, with no flag
    expect(JSON.stringify([{ ...sessionStorage }, { ...localStorage }])).not.toContain(WORDS);
    view.unmount();
    expect(JSON.stringify([{ ...sessionStorage }, { ...localStorage }])).not.toContain(WORDS);
    const { ws } = await open(setup);
    expect(screen.queryByText(WORDS)).toBeNull();
    expect(of(ws, "speak.check")).toHaveLength(0);
    expect(of(ws, "speak.confirm")).toHaveLength(0);
  });
});

describe.each([
  ["offline_mode on", FLAGS["offline_mode on"]],
  ["offline_mode on, without the workspace", { offline_mode: true }],
])("a reload while words are on their way, with %s", (_name, flags) => {
  it("kept, and nobody knows whether they were heard: the person is asked, they are not said by themselves", async () => {
    const setup = { flags, answers: true };
    const { ws, view } = await open(setup);
    say();
    const id = of(ws, "speak.confirm")[0].payload.client_msg_id;
    act(() => ws.serverSend({ type: "speak.accepted", payload: { client_msg_id: id, utterance_id: 7, duplicate: false, sound: "here" } }));
    view.unmount();
    expect(kept().items).toMatchObject([{ id, text: WORDS }]);
    const { ws: next } = await open(setup);
    act(() => next.serverSend({ type: "speak.accepted", payload: { client_msg_id: id, utterance_id: 7, duplicate: true, sound: "lost" } }));
    expect(of(next, "speak.confirm")).toHaveLength(0);
    expect(screen.getByText(TITLE.unheard)).toBeTruthy();
  });

  it("they are kept in this tab until answered, and asked about after the reload", async () => {
    const setup = { flags, answers: true };
    const { ws, view } = await open(setup);
    say();
    const id = of(ws, "speak.confirm")[0].payload.client_msg_id;
    expect(kept()).toMatchObject({ c: "c1", items: [{ id, text: WORDS }] });
    expect(JSON.stringify({ ...localStorage })).not.toContain(WORDS);
    view.unmount();
    expect(kept().items).toMatchObject([{ id, text: WORDS }]);

    const { ws: next } = await open(setup);
    expect(box().value).toBe(""); // not a draft: it may have been said
    expect(screen.getByText(WORDS)).toBeTruthy();
    expect(of(next, "speak.confirm")).toHaveLength(0);
    expect(of(next, "speak.check").map((m) => m.payload)).toEqual([{ client_msg_id: id }]);
    act(() => next.serverSend({ type: "speak.accepted", payload: { client_msg_id: id, utterance_id: 7, duplicate: true } }));
    expect(screen.queryByText(WORDS)).toBeNull();
    expect(kept()).toBeNull();
  });

  it("the conversation ended meanwhile: the words are shown, and the tab no longer keeps them (R71-W1)", async () => {
    const setup = { flags, answers: true };
    const { view } = await open(setup);
    say();
    view.unmount();
    expect(kept().items).toHaveLength(1);
    renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} />, {
      preloadedState: { ...SIGNED_IN, flags: flagsState({ conversation_v2: true, ...flags }) },
    });
    act(() => last().serverOpen());
    act(() => last().serverClose(4409));
    await flush();
    expect(screen.getByText(WORDS)).toBeTruthy();
    expect(kept()).toBeNull();
    fireEvent.change(box(), { target: { value: "Something else" } });
    await flush();
    expect(JSON.stringify({ ...sessionStorage })).not.toMatch(/penicillin|Something else/);
  });

  it("with the server from before the person is asked: the same words from earlier are not taken for these", async () => {
    const setup = { flags, answers: false };
    const { view } = await open(setup);
    say();
    view.unmount();
    api.listUtterances = () => Promise.resolve({ items: [{ id: 1, participant_id: "me", source: "typed", text: WORDS, spoken_ts: "2026-12-26T09:00:00Z" }] });
    await open(setup);
    expect(screen.getByText(TITLE.unknown)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(kept()).toBeNull();
  });

  it("said and answered, or dismissed: nothing is left in the tab", async () => {
    const { ws } = await open({ flags, answers: true });
    say();
    answer(ws, true);
    expect(kept()).toBeNull();
    say("Another one.");
    act(() => ws.serverClose(4403));
    expect(kept().items).toMatchObject([{ text: "Another one." }]);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(kept()).toBeNull();
  });
});

describe("the hook", () => {
  const mount = (over = {}) => {
    const seen = { speech: [], messages: [] };
    const props = { conversationId: "c1", getToken: () => "tok", onMessage: (m) => seen.messages.push(m.type), onSpeech: (list) => seen.speech.push(list), ...over };
    const hook = renderHook((p) => useConversationSocket(p), { initialProps: props });
    return { hook, seen, props };
  };
  const speak = (hook, id, text = "Yes.") => act(() => { hook.result.current.send("speak.confirm", { text, client_msg_id: id }); });

  it("a server that keeps not answering about the same words does not make the page reconnect for ever", async () => {
    const { hook, seen } = mount();
    await connected(true);
    speak(hook, "m-1");
    for (let i = 0; i < 8; i += 1) {
      await pass(ANSWER_WAIT_MS);
      await pass(1000);
      if (last().readyState === FakeWebSocket.CONNECTING) await connected(true);
    }
    expect(seen.speech.at(-1)).toMatchObject([{ id: "m-1", state: "unknown" }]);
    const connections = FakeWebSocket.instances.length;
    await pass(60000);
    expect(FakeWebSocket.instances).toHaveLength(connections);
  });

  it("words the server is still working on are asked about again, not given back", async () => {
    const { hook, seen } = mount();
    const ws = await connected(true);
    speak(hook, "m-1");
    act(() => ws.serverClose(1006));
    vi.setSystemTime(Date.now() + SPEAK_QUEUE_MAX_MS);
    await pass(1000);
    const next = await connected(true);
    act(() => next.serverSend({ type: "speak.unknown", payload: { client_msg_id: "m-1", pending: true } }));
    expect(seen.speech.at(-1)).toMatchObject([{ id: "m-1", state: "checking" }]);
    await pass(1000);
    expect(of(next, "speak.check")).toHaveLength(2);
    act(() => next.serverSend({ type: "speak.accepted", payload: { client_msg_id: "m-1", utterance_id: 3, duplicate: true } }));
    expect(seen.speech.at(-1)).toEqual([]);
  });

  it("a server that answers for each message is not taken at its pong", async () => {
    const { hook, seen } = mount();
    const ws = await connected(true);
    speak(hook, "m-1");
    act(() => ws.serverSend({ type: "pong", payload: { ref_id: of(ws, "ping").at(-1).id } }));
    expect(seen.speech.at(-1)).toMatchObject([{ id: "m-1", state: "sending" }]);
  });

  it("fifty other messages waiting do not push words out of the queue", async () => {
    const { hook } = mount();
    act(() => { for (let i = 0; i < 80; i += 1) hook.result.current.send("typing.state", { is_typing: true }); });
    speak(hook, "m-1");
    const ws = await connected(true);
    expect(of(ws, "speak.confirm")).toHaveLength(1);
    expect(of(ws, "typing.state")).toHaveLength(50);
  });

  it("answers about words are not handed on as messages of the conversation; refusals are, except 'too late'", async () => {
    const { hook, seen } = mount();
    const ws = await connected(true);
    speak(hook, "m-1");
    speak(hook, "m-2");
    const [one, two] = of(ws, "speak.confirm");
    act(() => ws.serverSend({ type: "error", payload: { code: "speak_stale", ref_id: one.id } }));
    act(() => ws.serverSend({ type: "error", payload: { code: "rate_limited", ref_id: two.id } }));
    act(() => ws.serverSend({ type: "error", payload: { code: "rate_limited" } }));
    expect(seen.messages).toEqual(["hello.ack", "error", "error"]);
    expect(seen.speech.at(-1)).toMatchObject([{ id: "m-1", state: "unsent", refused: false }, { id: "m-2", state: "unsent", refused: true }]);
  });

  it("a sound heard in the conversation before does not count in the next one (R71-T2)", async () => {
    const { hook, seen, props } = mount();
    const before = await connected(true);
    act(() => before.serverSend({ type: "speak.fallback", payload: { utterance_id: 7, text: "Yes." } }));
    act(() => hook.rerender({ ...props, conversationId: "c2" }));
    const ws = await connected(true);
    speak(hook, "m-1");
    act(() => ws.serverSend({ type: "speak.accepted", payload: { client_msg_id: "m-1", utterance_id: 7, duplicate: false, sound: "here" } }));
    expect(seen.speech.at(-1)).toMatchObject([{ id: "m-1", state: "sending" }]);
  });

  it("words given back when the connection was closed are not sent by themselves when it is opened again", async () => {
    // A full group: the device stops trying, and the person asks for a place again within ten seconds.
    const { hook, seen, props } = mount();
    const before = await connected(true);
    act(() => before.serverClose(1006));
    speak(hook, "m-1");
    expect(seen.speech.at(-1)).toMatchObject([{ id: "m-1", state: "queued" }]);
    act(() => hook.rerender({ ...props, enabled: false }));
    expect(seen.speech.at(-1)).toMatchObject([{ id: "m-1", state: "unsent" }]);
    act(() => hook.rerender({ ...props, enabled: true }));
    const ws = await connected(true);
    expect(ws).not.toBe(before);
    expect(everySent()).toHaveLength(0);
    expect(seen.speech.at(-1)).toMatchObject([{ id: "m-1", state: "unsent" }]);
  });

  it("the same words twice, and the conversation has them once: one of the two is still in doubt", async () => {
    const { hook, seen } = mount();
    const before = await connected(false);
    speak(hook, "m-1");
    speak(hook, "m-2");
    act(() => before.serverClose(1006));
    await pass(1000);
    await connected(false);
    act(() => hook.result.current.heardSince(["Yes."]));
    expect(seen.speech.at(-1)).toMatchObject([{ id: "m-2", state: "unknown" }]);
  });

  it("another conversation starts with none of the words of the one before", async () => {
    const { hook, seen, props } = mount();
    await connected(true);
    speak(hook, "m-1");
    act(() => hook.rerender({ ...props, conversationId: "c2" }));
    expect(seen.speech.at(-1)).toEqual([]);
    const ws = await connected(true);
    expect(ws.url).toContain("/c2");
    expect(of(ws, "speak.confirm")).toHaveLength(0);
  });
});
