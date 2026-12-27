/**
 * What a browser tab may keep of a person's words (Deaf-first WP15, flag `offline_mode`), as the
 * owner decided on WP15-D4:
 * - only for the person and the conversation they belong to;
 * - nothing in a private conversation, nor in one that is not kept;
 * - for an hour, whatever happens meanwhile, and then removed, on whatever page the person is;
 * - words that came back are said only when the person chooses to;
 * - none of it without the flag.
 * The rules are in keptWords.js.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook, screen } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";
import { OWNER_KEY } from "../account/deviceOwner";
import useKeptWordsCleanup, { SWEEP_EVERY_MS } from "../offline/useKeptWordsCleanup";
import useOfflineShell from "../offline/useOfflineShell";
import { resetPreferencesForTests } from "../preferences/store";
import ConversationView from "./components/ConversationView";
import { DRAFT_KEY, clearKeptDraft, useDraftStore } from "./draftStore";
import { saveGuestSession } from "./guestSession";
import { ANSWER_WAIT_MS, SLOW_ANSWER_MS } from "./hooks/useConversationSocket";
import { MAX_AGE_MS, ownerOf } from "./keptWords";
import { UNDELIVERED_KEY, createUndeliveredKeeper, sweepUndelivered } from "./undeliveredStore";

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
  default: () => ({ begin() {}, end() {}, speakText() {}, chunk() {}, unlock() {}, sayOnDevice() {} }),
}));
vi.mock("./api", () => ({
  listUtterances: () => Promise.resolve({ items: [] }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({}),
  transcriptToText: () => "",
}));

const WORDS = "I am allergic to penicillin.";
const DRAFT = "Could you write the dose down?";
const part = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "");
const tokenOf = (sub) => `${part({ alg: "none" })}.${part({ sub })}.x`;

const hello = (over = {}, conversation = {}) => ({
  type: "hello.ack",
  payload: {
    participant_id: "me", role: "primary", display_name: "Me", is_owner: true,
    conversation: { settings: {}, spoken_language: "en", ...conversation },
    asr_provider: "browser", asr_server_side: false, tts_provider: "browser", llm_available: false, speak_ack: 1,
    participants: [{ participant_id: "me", role: "primary", display_name: "Me", online: true }],
    ...over,
  },
});
const last = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
const of = (ws, type) => ws.sentJson().filter((m) => m.type === type);
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const pass = (ms) => act(async () => { vi.advanceTimersByTime(ms); await Promise.resolve(); });
const box = () => screen.getByRole("textbox", { name: "Type what you want to say" });
const undelivered = () => JSON.parse(sessionStorage.getItem(UNDELIVERED_KEY) || "null");
const draft = () => JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
const tab = () => JSON.stringify({ ...sessionStorage });
/** Everything written to the browser's storage from here on, also what is removed again at once. */
const watchWrites = () => {
  const spy = vi.spyOn(Storage.prototype, "setItem");
  return { all: () => JSON.stringify(spy.mock.calls), stop: () => spy.mockRestore() };
};
const type = (words) => fireEvent.change(box(), { target: { value: words } });
const say = (words = WORDS) => {
  type(words);
  fireEvent.keyDown(box(), { key: "Enter" });
};

function page({ user = "1", conversationId = "c1", guest = null, flags = { workspace: true, offline_mode: true }, getToken = () => "tok", store } = {}) {
  if (guest) saveGuestSession(conversationId, { participant_token: "tok", participant_id: guest, role: "partner" });
  return renderWithProviders(<ConversationView key={conversationId} conversationId={conversationId} getToken={getToken} guest={Boolean(guest)} />, {
    store,
    preloadedState: {
      ...(user && !guest ? { apiAuth: { status: "authenticated", user: { id: user }, error: null } } : {}),
      flags: flagsState({ conversation_v2: true, ...(guest ? {} : flags) }),
    },
  });
}
async function connect(ack = hello()) {
  const ws = last();
  act(() => ws.serverOpen());
  if (ack) act(() => ws.serverSend(ack));
  await flush();
  return ws;
}
const GUEST = hello({ participant_id: "g", role: "partner", is_owner: false, workspace: true, offline_mode: true });

let restore;
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("tm_access_token", tokenOf("1")); // somebody is signed in on this device
  sessionStorage.clear();
  resetPreferencesForTests();
  restore = installFakeWebSocket();
  vi.useFakeTimers();
});
afterEach(() => {
  restore();
  vi.useRealTimers();
  localStorage.clear();
  sessionStorage.clear();
});

describe("whose words they are", () => {
  it("the record says it: the account, the conversation, the words and their id, and nothing else", async () => {
    page();
    const ws = await connect();
    say();
    type(DRAFT);
    await flush();
    const id = of(ws, "speak.confirm")[0].payload.client_msg_id;
    expect(undelivered()).toEqual({ c: "c1", o: "account:1", items: [{ id, text: WORDS, at: expect.any(Number) }] });
    expect(draft()).toMatchObject({ c: "c1", o: "account:1", text: DRAFT });
  });

  it("another account in the same tab does not see them, and they are removed", async () => {
    const view = page();
    await connect();
    say();
    type(DRAFT);
    await flush();
    view.unmount();
    page({ user: "2" });
    const ws = await connect();
    expect(screen.queryByText(WORDS)).toBeNull();
    expect(box().value).toBe("");
    expect(of(ws, "speak.check")).toHaveLength(0);
    expect(tab()).not.toMatch(/penicillin|dose/);
  });

  it("another conversation of the same person does not see them, and they are removed", async () => {
    const view = page();
    await connect();
    say();
    type(DRAFT);
    await flush();
    view.unmount();
    page({ conversationId: "c2" });
    const ws = await connect();
    expect(screen.queryByText(WORDS)).toBeNull();
    expect(box().value).toBe("");
    expect(of(ws, "speak.check")).toHaveLength(0);
    expect(tab()).not.toMatch(/penicillin|dose/);
  });

  it("a guest's words come back to that guest, and not to the next one in the same conversation", async () => {
    const first = page({ guest: "g1" });
    await connect(GUEST);
    say();
    expect(undelivered().o).toBe("guest:g1");
    first.unmount();
    const again = page({ guest: "g1" });
    await connect(GUEST);
    expect(screen.getByText(WORDS)).toBeTruthy();
    again.unmount();
    page({ guest: "g2" });
    await connect(GUEST);
    expect(screen.queryByText(WORDS)).toBeNull();
    expect(undelivered()).toBeNull();
  });

  it("a guest's words are not an account's with the same number", () => {
    createUndeliveredKeeper({ conversationId: "c1", owner: ownerOf({ guest: true, guestId: "1" }) }).write([{ id: "m", text: WORDS }]);
    expect(createUndeliveredKeeper({ conversationId: "c1", owner: ownerOf({ userId: "1", token: tokenOf("1") }) }).read()).toEqual([]);
    expect(undelivered()).toBeNull();
  });

  it("when it is not certain who the person is, nothing is kept", async () => {
    expect(ownerOf({ userId: "1", token: tokenOf("1") })).toBe("account:1");
    expect(ownerOf({ token: tokenOf("1") })).toBe("account:1");
    expect(ownerOf({ userId: "1", token: tokenOf("2") })).toBeNull();
    expect(ownerOf({ token: "not a token" })).toBeNull();
    expect(ownerOf({ userId: "1", token: null })).toBeNull(); // the page still shows them, and they have signed out
    expect(ownerOf({ guest: true, userId: "1", token: tokenOf("1") })).toBeNull();
    page({ user: null });
    await connect();
    say();
    type(DRAFT);
    await flush();
    expect(tab()).not.toMatch(/penicillin|dose/);
  });

  it("somebody else signed in in another tab: this page stops keeping, before anything redraws it", async () => {
    let sub = "1";
    page({ getToken: () => tokenOf(sub) });
    const ws = await connect();
    say();
    expect(undelivered().items).toHaveLength(1);
    sessionStorage.clear(); // as the clean-up does when it hears of it
    sub = "2";
    const written = watchWrites();
    act(() => ws.serverClose(1006));
    await flush();
    expect(tab()).not.toContain(WORDS);
    type(DRAFT);
    await flush();
    expect(tab()).not.toMatch(/penicillin|dose/);
    expect(written.all()).not.toMatch(/penicillin|dose/); // not for a moment either
    written.stop();
  });
});

// REVIEW-R77, W1. Signing out clears the tokens in every tab; this page is still open.
describe("the person signs out in another tab while the conversation stays open here", () => {
  const signOutElsewhere = () => {
    localStorage.removeItem("tm_access_token");
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: OWNER_KEY, newValue: null })); });
  };

  it("what was kept is removed, and what is typed and said from then on is not kept, not for a moment", async () => {
    renderHook(() => useKeptWordsCleanup());
    page({ getToken: () => localStorage.getItem("tm_access_token") });
    await connect();
    say("Before.");
    type(DRAFT);
    await flush();
    expect(draft()).toMatchObject({ o: "account:1", text: DRAFT });
    expect(undelivered().items).toHaveLength(1);
    signOutElsewhere();
    expect(draft()).toBeNull();
    expect(undelivered()).toBeNull();
    const written = watchWrites();
    type(`${DRAFT} Thanks.`);
    await flush();
    say();
    await flush();
    await pass(SWEEP_EVERY_MS);
    expect(tab()).not.toMatch(/penicillin|dose|Before/);
    expect(written.all()).not.toMatch(/penicillin|dose|Before/);
    written.stop();
    expect(screen.getByText(WORDS)).toBeTruthy(); // on the screen they stay
  });

  it("a tab that slept through it: an account's words go when it is looked at again, a guest's stay", () => {
    const one = [{ id: "m", text: WORDS }];
    renderHook(() => useKeptWordsCleanup());
    const look = () => act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    createUndeliveredKeeper({ conversationId: "c1", owner: "account:1" }).write(one);
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ c: "c1", o: "account:1", at: Date.now(), text: DRAFT, held: "" }));
    look();
    expect(undelivered().items).toHaveLength(1); // signed in: they are theirs
    localStorage.removeItem("tm_access_token");
    localStorage.setItem("tm_refresh_token", "r"); // a sign-in that is being renewed is no sign-out
    look();
    expect(undelivered().items).toHaveLength(1);
    localStorage.removeItem("tm_refresh_token");
    look();
    expect(undelivered()).toBeNull();
    expect(draft()).toBeNull();
    createUndeliveredKeeper({ conversationId: "c1", owner: "guest:g1" }).write(one);
    look();
    expect(undelivered().items).toHaveLength(1);
  });
});

describe("conversations that leave nothing on the device", () => {
  const kinds = [
    ["private", { settings: { private: true } }],
    ["not kept", { temporary: true, delete_after_minutes: 15 }],
  ];

  it.each(kinds)("%s: no words are written, and the screen says that a reload loses them", async (_name, kind) => {
    const written = vi.spyOn(Storage.prototype, "setItem");
    const view = page();
    await connect(hello({}, kind));
    say();
    type(DRAFT);
    await pass(SLOW_ANSWER_MS + 1);
    expect(screen.getByText(WORDS)).toBeTruthy();
    expect(screen.getByText("Not kept on this device: it is gone if this page is reloaded.")).toBeTruthy();
    act(() => last().serverClose(4403)); // the line about the connection does not say otherwise
    expect(screen.queryByText(/what you are writing is kept|What you write is kept/)).toBeNull();
    expect(screen.getByText(/^Disconnected\. Reload the page to try again\./)).toBeTruthy();
    expect(JSON.stringify(written.mock.calls)).not.toMatch(/penicillin|dose/); // not for a moment either
    written.mockRestore();
    view.unmount();
    page();
    await connect(hello({}, kind));
    expect(screen.queryByText(WORDS)).toBeNull();
    expect(box().value).toBe("");
  });

  it.each(kinds)("%s: what is found all the same is removed", async (_name, kind) => {
    createUndeliveredKeeper({ conversationId: "c1", owner: "account:1" }).write([{ id: "m", text: WORDS }]);
    page();
    await connect(hello({}, kind));
    expect(undelivered()).toBeNull();
  });

  it("until the server has said which kind it is, nothing is written", async () => {
    page();
    const written = watchWrites();
    await connect(null); // connected, no hello yet
    say();
    type(DRAFT); // last, so that it is still in the box when we look
    await flush();
    expect(box().value).toBe(DRAFT);
    expect(tab()).not.toMatch(/penicillin|dose/);
    expect(written.all()).not.toMatch(/penicillin|dose/);
    written.stop();
    act(() => last().serverSend(hello()));
    await flush();
    expect(undelivered().items).toMatchObject([{ text: WORDS }]); // an ordinary one: kept from here on
    expect(draft()).toMatchObject({ text: DRAFT });
  });

  it("a private conversation opened after an ordinary one is not taken for ordinary", async () => {
    const first = page();
    await connect();
    first.unmount();
    const written = watchWrites();
    page({ conversationId: "c2", store: first.store });
    await connect(null);
    say();
    type(DRAFT);
    await flush();
    act(() => last().serverSend(hello({}, { settings: { private: true } })));
    await flush();
    expect(tab()).not.toMatch(/penicillin|dose/);
    expect(written.all()).not.toMatch(/penicillin|dose/);
    written.stop();
  });

  it("an ordinary conversation opened after a private one is not taken for private: its words are not removed", async () => {
    const first = page({ conversationId: "c2" });
    await connect(hello({}, { settings: { private: true } }));
    first.unmount();
    // Put there by hand: the private conversation would have removed them when it was opened.
    createUndeliveredKeeper({ conversationId: "c1", owner: "account:1" }).write([{ id: "m", text: WORDS }]);
    page({ store: first.store });
    await connect();
    expect(screen.getByText(WORDS)).toBeTruthy();
  });

  it("an ordinary conversation says nothing about it, and that what is written is kept", async () => {
    page();
    await connect();
    say();
    act(() => last().serverClose(4403));
    expect(screen.getByText("Disconnected. Reload the page to try again: what you are writing is kept.")).toBeTruthy();
    expect(screen.queryByText(/Not kept on this device/)).toBeNull();
  });
});

describe("the end of what is kept", () => {
  const at = (ms) => ({ now: () => ms });
  const keeper = (ms, over = {}) => createUndeliveredKeeper({ conversationId: "c1", owner: "account:1", ...at(ms), ...over });
  const one = [{ id: "m-1", text: "Yes." }];

  it("an hour from when the words were first kept, however often the page is reloaded", () => {
    keeper(1000).write(one);
    expect(keeper(1000 + MAX_AGE_MS).read()).toEqual(one);
    const later = keeper(1000 + MAX_AGE_MS);
    later.read();
    later.write([...one, { id: "m-2", text: "No." }]);
    expect(keeper(1001 + MAX_AGE_MS).read()).toEqual([{ id: "m-2", text: "No." }]);
  });

  it("words still on the screen after the hour are not kept again with a new one", () => {
    let now = 1000;
    const k = createUndeliveredKeeper({ conversationId: "c1", owner: "account:1", now: () => now });
    k.write(one);
    now += MAX_AGE_MS + 1;
    k.write([...one, { id: "m-2", text: "No." }]);
    expect(undelivered().items.map((x) => x.id)).toEqual(["m-2"]);
    k.write(one);
    expect(undelivered()).toBeNull();
    now += 1000;
    k.write(one);
    expect(undelivered()).toBeNull();
  });

  it("the draft's hour runs from when it was written, not from a reload", () => {
    let now = 1000;
    const open = () => renderHook(() => useDraftStore({ keepFor: "c1", owner: "account:1", now: () => now }));
    const first = open();
    act(() => first.result.current.type(DRAFT));
    expect(draft().at).toBe(1000);
    first.unmount();
    now += MAX_AGE_MS - 1;
    const second = open();
    expect(second.result.current.text).toBe(DRAFT);
    act(() => second.result.current.seenRestored());
    expect(draft().at).toBe(1000);
    act(() => second.result.current.type(`${DRAFT} Thank you.`)); // written now: a new hour
    expect(draft().at).toBe(now);
  });

  it("a page left open on another part of the app removes them when the hour is over", () => {
    keeper(Date.now(), { now: Date.now }).write(one);
    renderHook(() => useDraftStore({ keepFor: "c1", owner: "account:1" })).result.current.type(DRAFT);
    renderHook(() => useKeptWordsCleanup());
    act(() => vi.advanceTimersByTime(MAX_AGE_MS - SWEEP_EVERY_MS));
    expect(undelivered().items).toHaveLength(1);
    act(() => vi.advanceTimersByTime(3 * SWEEP_EVERY_MS));
    expect(undelivered()).toBeNull();
    expect(draft()).toBeNull();
  });

  it("a phone that stopped the page's timers: they are removed when the tab is looked at again, or the app is opened", () => {
    const old = () => keeper(Date.now() - MAX_AGE_MS - 1).write(one);
    const { unmount } = renderHook(() => useKeptWordsCleanup());
    old();
    expect(undelivered()).not.toBeNull();
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(undelivered()).toBeNull();
    unmount();
    old();
    renderHook(() => useKeptWordsCleanup());
    expect(undelivered()).toBeNull();
  });

  it("the app itself starts the clean-up, on every page and without the flag", () => {
    const App = () => {
      useOfflineShell();
      return null;
    };
    const open = (flags) => renderWithProviders(<App />, { preloadedState: { flags: flagsState(flags) } });
    [{ offline_mode: true }, {}].forEach((flags) => {
      keeper(Date.now() - MAX_AGE_MS - 1).write(one);
      expect(undelivered()).not.toBeNull();
      const view = open(flags);
      expect(undelivered()).toBeNull();
      view.unmount();
    });
  });

  it("only what is over goes: the rest of the record stays as it was", () => {
    sessionStorage.setItem(UNDELIVERED_KEY, JSON.stringify({ c: "c1", o: "account:1", items: [{ id: "a", text: "old", at: 1 }, { id: "b", text: "new", at: MAX_AGE_MS }] }));
    sweepUndelivered(at(MAX_AGE_MS + 2));
    expect(undelivered()).toEqual({ c: "c1", o: "account:1", items: [{ id: "b", text: "new", at: MAX_AGE_MS }] });
  });

  it("another person signs in, or somebody signs out, in another tab: this tab removes them at once", () => {
    const tell = (newValue) => act(() => { window.dispatchEvent(new StorageEvent("storage", { key: OWNER_KEY, newValue })); });
    renderHook(() => useKeptWordsCleanup());
    keeper(Date.now()).write(one);
    tell(JSON.stringify({ api: "1", classic: "me" }));
    expect(undelivered().items).toHaveLength(1); // the same person
    tell(JSON.stringify({ api: "2" }));
    expect(undelivered()).toBeNull();
    keeper(Date.now()).write(one);
    tell(null);
    expect(undelivered()).toBeNull();
    // a guest's place in a conversation is nobody's account
    createUndeliveredKeeper({ conversationId: "c1", owner: "guest:g1" }).write(one);
    tell(JSON.stringify({ api: "2" }));
    expect(undelivered().items).toHaveLength(1);
  });

  it("the app opened by another account than the one the words are of", () => {
    localStorage.setItem("tm_access_token", tokenOf("2"));
    keeper(Date.now()).write(one);
    renderHook(() => useKeptWordsCleanup());
    expect(undelivered()).toBeNull();
  });

  it("goes with everything else this tab keeps (sign-out, the end of the conversation)", () => {
    keeper(Date.now()).write(one);
    clearKeptDraft();
    expect(undelivered()).toBeNull();
  });

  it("holds the words and their id, and at most twenty", () => {
    keeper(5).write(Array.from({ length: 25 }, (_, i) => ({ id: `m-${i}`, text: `w${i}`, voice: "x" })));
    expect(undelivered().items).toHaveLength(20);
    expect(undelivered().items[19]).toEqual({ id: "m-24", text: "w24", at: 5 });
  });

  it("anything else found there is removed, also a record that does not say whose it is", () => {
    const items = [{ id: "m-1", text: "Yes.", at: 1000 }];
    [
      "{", "[]", '{"c":"c1","o":"account:1","items":"x"}',
      '{"c":"c1","o":"account:1","items":[{"id":5,"text":"a"},{"id":"b","text":" ","at":1},{"id":"c","text":"d"}]}',
      JSON.stringify({ c: "c1", items }),
    ].forEach((bad) => {
      sessionStorage.setItem(UNDELIVERED_KEY, bad);
      expect(keeper(1000).read()).toEqual([]);
      expect(undelivered()).toBeNull();
      sessionStorage.setItem(UNDELIVERED_KEY, bad);
      sweepUndelivered(at(1000));
      expect(undelivered()).toBeNull();
    });
  });

  it("storage that refuses does no harm", () => {
    const no = () => { throw new Error("blocked"); };
    const storage = { getItem: no, setItem: no, removeItem: no };
    expect(keeper(1, { storage }).read()).toEqual([]);
    expect(() => keeper(1, { storage }).write(one)).not.toThrow();
    expect(() => sweepUndelivered({ storage })).not.toThrow();
  });
});

describe("words that came back are said only when the person chooses to", () => {
  const RECOVERED = "From before this page was reloaded. It is said only if you choose to.";
  async function reloaded() {
    const view = page();
    const ws = await connect();
    say();
    const id = of(ws, "speak.confirm")[0].payload.client_msg_id;
    view.unmount();
    page();
    return { id, ws: await connect() };
  }

  it.each([
    ["the server never had them", (id) => ({ type: "speak.unknown", payload: { client_msg_id: id, pending: false } }), "Say it now"],
    ["they were stored and their sound reached nobody", (id) => ({ type: "speak.accepted", payload: { client_msg_id: id, utterance_id: 7, duplicate: true, sound: "lost" } }), "Say it again"],
    ["it is not known whether they were heard", (id) => ({ type: "speak.accepted", payload: { client_msg_id: id, utterance_id: 7, duplicate: true, sound: "unknown" } }), "Say it again"],
  ])("%s: asked, marked, and sent once after the tap", async (_name, answer, button) => {
    const { id, ws } = await reloaded();
    expect(screen.getByText(RECOVERED)).toBeTruthy();
    act(() => ws.serverSend(answer(id)));
    await pass(3 * ANSWER_WAIT_MS);
    expect(of(ws, "speak.confirm")).toHaveLength(0);
    expect(screen.getByText(RECOVERED)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: button }));
    expect(of(ws, "speak.confirm").map((m) => m.payload)).toMatchObject([{ client_msg_id: id, text: WORDS, replay: true }]);
    expect(screen.queryByText(RECOVERED)).toBeNull();
  });

  it("the connection comes and goes: still not said by itself", async () => {
    const { ws } = await reloaded();
    act(() => ws.serverClose(1006));
    await pass(1000);
    const next = await connect();
    await pass(2000);
    act(() => next.serverClose(1006));
    await pass(3000);
    await connect();
    await pass(2000);
    const sent = FakeWebSocket.instances.slice(1).flatMap((ws2) => of(ws2, "speak.confirm"));
    expect(sent).toHaveLength(0);
    expect(screen.getByText(WORDS)).toBeTruthy();
  });

  it("dismissed before the server has said what kind of conversation it is: not brought back again", async () => {
    const view = page();
    await connect();
    say();
    view.unmount();
    const second = page();
    act(() => last().serverOpen());
    act(() => last().serverClose(4403));
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(undelivered()).toBeNull();
    second.unmount();
  });

  it("the conversation has ended: they are shown once, with nothing that says they can be checked", async () => {
    const view = page({ guest: "g1" });
    await connect(GUEST);
    say();
    view.unmount();
    page({ guest: "g1" }); // a guest's device learns the flag from the server, which now refuses it
    act(() => last().serverOpen());
    act(() => last().serverClose(4409));
    await flush();
    expect(screen.getByText(WORDS)).toBeTruthy();
    expect(screen.queryByText("Checked when the connection is back.")).toBeNull();
    expect(undelivered()).toBeNull();
    // it cannot be said there any more, and a reload, which would lose the words, is not advised
    expect(screen.getByText("This conversation has ended. Nothing more can be added to it.")).toBeTruthy();
    expect(screen.queryByText(/Reload the page/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Say it/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeTruthy();
  });
});

describe("without the flag", () => {
  it("nothing is kept, and what was kept while it was on is removed and not shown", async () => {
    createUndeliveredKeeper({ conversationId: "c1", owner: "account:1" }).write([{ id: "m", text: WORDS }]);
    page({ flags: { workspace: true } });
    await connect();
    expect(screen.queryByText(WORDS)).toBeNull();
    expect(undelivered()).toBeNull();
    say("Another one.");
    await flush();
    expect(tab()).not.toContain("Another one.");
  });
});
