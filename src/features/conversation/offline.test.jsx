/**
 * A conversation without a connection (Deaf-first WP15, flag `offline_mode`, TM-COMM-011).
 *
 * What must hold:
 * - the reply being written survives a reload: it comes back as words in the typing box, marked
 *   as kept from before, and bringing it back sends nothing and says nothing;
 * - it is kept for one conversation in one tab, for a limited time, and not at all without the
 *   flag; speaking it, or the end of the conversation, removes it from the device;
 * - words chosen to be said while there is no connection are not lost in silence: the person is
 *   told at once, and can have the device say them or take them back;
 * - whatever they choose, the words are said at most once: what the device said, and what was
 *   taken back, is never sent when the connection returns;
 * - with no connection the screen says so in words.
 * With the flag off the conversation is as it was.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook, screen, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import { DRAFT_KEY, DRAFT_MAX_AGE_MS, clearKeptDraft, readKeptDraft, useDraftStore } from "./draftStore";
import { UNDELIVERED_KEY } from "./undeliveredStore";
import { SPEAK_QUEUE_MAX_MS } from "./hooks/useConversationSocket";
import { saveGuestSession } from "./guestSession";
import { clearPersonalDeviceData } from "../account/deviceOwner";
import { resetPreferencesForTests } from "../preferences/store";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

const tts = vi.hoisted(() => ({ said: [], result: true, unlocked: 0 }));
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
  default: () => ({
    begin() {},
    end() {},
    speakText() {},
    chunk() {},
    unlock() {
      tts.unlocked += 1;
    },
    sayOnDevice(text, onResult) {
      tts.said.push(text);
      if (tts.result !== null) onResult(tts.result);
      else tts.finish = onResult;
    },
  }),
}));
vi.mock("./api", () => ({
  listUtterances: () => Promise.resolve({ items: [] }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({}),
  transcriptToText: () => "",
}));

const hello = (over = {}) => ({
  id: "x",
  type: "hello.ack",
  conversation_id: "c1",
  payload: {
    participant_id: "me",
    role: "primary",
    display_name: "Me",
    is_owner: true,
    conversation: { settings: {}, spoken_language: "en" },
    asr_provider: "browser",
    asr_server_side: false,
    tts_provider: "browser",
    llm_available: false,
    participants: [
      { participant_id: "me", role: "primary", display_name: "Me", online: true },
      { participant_id: "pat", role: "partner", display_name: "Pat", online: true },
    ],
    ...over,
  },
});

const ON = { workspace: true, offline_mode: true };
// Signed in: whose words the tab keeps is written with them (keptWords.js).
const SIGNED_IN = { apiAuth: { status: "authenticated", user: { id: "1" }, error: null } };
const MINE = "account:1";

function open({ flags = ON, ack = {}, conversationId = "c1", guest = false, answer = true } = {}) {
  if (guest) saveGuestSession(conversationId, { participant_token: "tok", participant_id: "g1", role: "partner" });
  const view = renderWithProviders(<ConversationView conversationId={conversationId} getToken={() => "tok"} guest={guest} />, {
    preloadedState: { ...(guest ? {} : SIGNED_IN), flags: flagsState({ conversation_v2: true, ...flags }) },
  });
  const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  act(() => ws.serverOpen());
  if (answer) act(() => ws.serverSend(hello(ack)));
  return { ws, view };
}

const TYPE_HERE = "Type what you want to say";
const box = () => screen.getByRole("textbox", { name: TYPE_HERE });
const type = (value) => fireEvent.change(box(), { target: { value } });
const pressEnter = () => fireEvent.keyDown(box(), { key: "Enter" });
const kept = () => JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
const spoken = (ws) => ws.sentJson().filter((m) => m.type === "speak.confirm");
const RESTORED = "Kept from before the page was reloaded. Not sent, and not said.";
const WAITING = "Not said yet: there is no connection.";
const everySpoken = () => FakeWebSocket.instances.flatMap((ws) => spoken(ws));

function setOnline(value) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => value });
  act(() => {
    window.dispatchEvent(new Event(value ? "online" : "offline"));
  });
}

function deviceVoice(voices = [{ localService: true, lang: "en-US", default: true }]) {
  vi.stubGlobal("speechSynthesis", { getVoices: () => voices, speak: vi.fn(), cancel: vi.fn(), speaking: false });
  vi.stubGlobal("SpeechSynthesisUtterance", function Utterance(text) {
    this.text = text;
  });
}

let restore;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetPreferencesForTests();
  tts.said = [];
  tts.result = true;
  tts.unlocked = 0;
  tts.finish = null;
  restore = installFakeWebSocket();
  deviceVoice();
});
afterEach(() => {
  restore();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => true });
  localStorage.clear();
  sessionStorage.clear();
});

describe("the reply being written survives a reload", () => {
  it("comes back in the typing box, marked, and nothing is sent or said by bringing it back", () => {
    const first = open();
    type("Could you write the dose down, please?");
    expect(kept()).toMatchObject({ c: "c1", text: "Could you write the dose down, please?", held: "" });
    expect(Object.keys(kept()).sort()).toEqual(["at", "c", "held", "o", "text"]); // the words, whose they are, and nothing about them
    first.view.unmount(); // the page goes away, as in a reload: nothing tells the store to clear

    const { ws } = open();
    expect(box().value).toBe("Could you write the dose down, please?");
    const row = screen.getByRole("group", { name: "Kept for you" });
    expect(within(row).getByText(RESTORED)).toBeTruthy();
    expect(spoken(ws)).toEqual([]);
    expect(everySpoken()).toEqual([]);
    expect(tts.said).toEqual([]);
    // it is the person's to say: Enter says it once, as anything typed, and it is typed words now
    pressEnter();
    expect(spoken(ws)).toHaveLength(1);
    expect(spoken(ws)[0].payload).toMatchObject({ text: "Could you write the dose down, please?", modality: "typed" });
    expect(spoken(ws)[0].payload).not.toHaveProperty("auto_spoken");
    expect(screen.queryByText(RESTORED)).toBeNull();
    // on their way the words stay on the device; once the server has them nothing of them does
    expect(kept()).toBeNull();
    expect(JSON.parse(sessionStorage.getItem(UNDELIVERED_KEY)).items).toMatchObject([{ text: "Could you write the dose down, please?" }]);
    act(() => ws.serverSend({ type: "pong", payload: { ref_id: ws.sentJson().filter((m) => m.type === "ping").at(-1).id } }));
    expect(kept()).toBeNull();
  });

  it("brings the typing box back when the person was reading captions, and OK takes the mark away", () => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ c: "c1", o: MINE, at: Date.now(), text: "One moment", held: "" }));
    open();
    // the words are shown, not waiting unseen behind another way of taking part
    expect(box().value).toBe("One moment");
    fireEvent.click(within(screen.getByRole("group", { name: "Kept for you" })).getByRole("button", { name: "OK" }));
    expect(screen.queryByText(RESTORED)).toBeNull();
    expect(box().value).toBe("One moment");
    expect(kept().text).toBe("One moment"); // still kept: only the mark went
  });

  it("emptying the box removes the kept copy and the mark", () => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ c: "c1", o: MINE, at: Date.now(), text: "One moment", held: "" }));
    open();
    type("");
    expect(kept()).toBeNull();
    expect(screen.queryByText(RESTORED)).toBeNull();
  });

  it("without the flag nothing is written, and a draft found on the device is not brought back", () => {
    const first = open({ flags: { workspace: true } });
    type("Not kept anywhere");
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    first.view.unmount();
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ c: "c1", o: MINE, at: Date.now(), text: "left by an earlier visit", held: "" }));
    open({ flags: { workspace: true } });
    expect(box().value).toBe("");
    expect(screen.queryByText(RESTORED)).toBeNull();
  });

  it("without the workspace the flag keeps nothing (the words live in the box itself there)", () => {
    open({ flags: { offline_mode: true } });
    type("typed in the old layout");
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("a guest's device follows the flag of the person who started: kept only once the server says so", () => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ c: "c1", o: "guest:g1", at: Date.now(), text: "from the guest", held: "" }));
    const { ws } = open({ flags: {}, guest: true, answer: false });
    expect(screen.queryByText(RESTORED)).toBeNull();
    act(() => ws.serverSend(hello({ role: "partner", is_owner: false, workspace: true, offline_mode: true })));
    expect(box().value).toBe("from the guest");
    expect(screen.getByText(RESTORED)).toBeTruthy();
  });

  it("a guest whose host does not have the flag keeps nothing", () => {
    const { ws } = open({ flags: {}, guest: true, answer: false });
    act(() => ws.serverSend(hello({ role: "partner", is_owner: false, workspace: true, offline_mode: false })));
    type("only on this page");
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("another conversation's draft is not brought back, and is removed", () => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ c: "other", o: MINE, at: Date.now(), text: "said elsewhere", held: "" }));
    open();
    expect(box().value).toBe("");
    expect(screen.queryByText(RESTORED)).toBeNull();
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("a draft older than the limit is not brought back, and is removed", () => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ c: "c1", o: MINE, at: Date.now() - DRAFT_MAX_AGE_MS - 1000, text: "from this morning", held: "" }));
    open();
    expect(box().value).toBe("");
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    // one inside the limit is
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ c: "c1", o: MINE, at: Date.now() - DRAFT_MAX_AGE_MS + 60000, text: "a while ago", held: "" }));
    expect(readKeptDraft("c1", { owner: MINE })).toMatchObject({ text: "a while ago", held: "" });
    expect(DRAFT_MAX_AGE_MS).toBe(60 * 60 * 1000);
  });

  it("what is found on the device is treated as text: something else there is removed, not used", () => {
    for (const bad of ["not json", JSON.stringify({ c: "c1", o: MINE, at: Date.now(), text: { evil: 1 }, held: 7 }), JSON.stringify({ c: "c1", o: MINE, text: "no time" }), JSON.stringify(null)]) {
      sessionStorage.setItem(DRAFT_KEY, bad);
      expect(readKeptDraft("c1", { owner: MINE })).toBeNull();
      expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    }
  });

  it("the end of the conversation removes it from the device", () => {
    const { ws } = open();
    type("never said");
    expect(kept().text).toBe("never said");
    act(() => ws.serverSend({ id: "e", type: "conversation.ended", conversation_id: "c1", payload: {} }));
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("an ended conversation opened again brings nothing back and leaves nothing", () => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ c: "c1", o: MINE, at: Date.now(), text: "left behind", held: "" }));
    const { ws } = open({ flags: {}, guest: true, answer: false }); // the flag is never learnt: the conversation is over
    act(() => ws.serverSend({ id: "e", type: "conversation.ended", conversation_id: "c1", payload: {} }));
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("signing out, or another person signing in, removes it", () => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ c: "c1", o: MINE, at: Date.now(), text: "mine", held: "" }));
    clearPersonalDeviceData();
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    sessionStorage.setItem(DRAFT_KEY, "x");
    clearKeptDraft();
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });
});

describe("the draft store, kept", () => {
  const store = () => {
    const data = new Map();
    return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), data };
  };

  it("keeps a held sign draft's words, and brings them back as a sign draft that waits", () => {
    const storage = store();
    const first = renderHook(() => useDraftStore({ keepFor: "c1", owner: MINE, storage }));
    act(() => first.result.current.hold({ text: "WATER PLEASE", modality: "sign", draftId: "d1", autoSpoken: true }));
    expect(JSON.parse(storage.getItem(DRAFT_KEY))).toMatchObject({ c: "c1", text: "", held: "WATER PLEASE" });
    first.unmount();
    const onRestored = vi.fn();
    const second = renderHook(() => useDraftStore({ keepFor: "c1", owner: MINE, storage, onRestored }));
    // only the words: no id, and above all nothing that would have it said by itself
    expect(second.result.current.held).toEqual({ text: "WATER PLEASE", modality: "sign" });
    expect(second.result.current.text).toBe("");
    expect(second.result.current.restored).toBe(true);
    expect(onRestored).toHaveBeenCalledTimes(1);
  });

  it("words typed in the moment before the kept draft is read stay; the kept ones are offered, not lost", () => {
    const storage = store();
    storage.setItem(DRAFT_KEY, JSON.stringify({ c: "c1", o: MINE, at: Date.now(), text: "from before", held: "" }));
    const hook = renderHook(({ keepFor }) => useDraftStore({ keepFor, owner: MINE, storage }), { initialProps: { keepFor: null } });
    act(() => hook.result.current.type("typed just now"));
    hook.rerender({ keepFor: "c1" });
    expect(hook.result.current.text).toBe("typed just now");
    expect(hook.result.current.previous).toEqual({ text: "from before", origin: null });
    // and what the device keeps is what the box shows now
    expect(JSON.parse(storage.getItem(DRAFT_KEY))).toMatchObject({ c: "c1", text: "typed just now" });
  });

  it("bringing the kept draft back never takes it off the device, not even for a moment", () => {
    const storage = store();
    storage.setItem(DRAFT_KEY, JSON.stringify({ c: "c1", o: MINE, at: Date.now(), text: "from before", held: "" }));
    const removed = vi.spyOn(storage, "removeItem");
    const hook = renderHook(() => useDraftStore({ keepFor: "c1", owner: MINE, storage }));
    expect(hook.result.current.text).toBe("from before");
    expect(removed).not.toHaveBeenCalled();
    expect(JSON.parse(storage.getItem(DRAFT_KEY))).toMatchObject({ c: "c1", text: "from before" });
    // emptying the box afterwards does remove it
    act(() => hook.result.current.type(""));
    expect(removed).toHaveBeenCalledTimes(1);
    expect(storage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("where the words came from is not kept: after a reload they are typed words", () => {
    const storage = store();
    const first = renderHook(() => useDraftStore({ keepFor: "c1", owner: MINE, storage }));
    act(() => first.result.current.replace("Yes, at nine.", { text: "Yes, at nine.", draftId: "s1", auto: true }));
    expect(storage.getItem(DRAFT_KEY)).not.toMatch(/s1|draftId|auto/);
    first.unmount();
    const second = renderHook(() => useDraftStore({ keepFor: "c1", owner: MINE, storage }));
    expect(second.result.current.text).toBe("Yes, at nine.");
    expect(second.result.current.origin).toBeNull();
  });

  it("a full or blocked storage loses nothing in memory", () => {
    const storage = { getItem: () => null, setItem: () => { throw new Error("full"); }, removeItem: () => {} };
    const hook = renderHook(() => useDraftStore({ keepFor: "c1", owner: MINE, storage }));
    act(() => hook.result.current.type("still here"));
    expect(hook.result.current.text).toBe("still here");
  });

  it("without keepFor the storage is never read or written", () => {
    const storage = { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() };
    const hook = renderHook(() => useDraftStore({ storage }));
    act(() => hook.result.current.type("in memory"));
    expect(storage.getItem).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });
});

describe("saying something while the connection is gone", () => {
  const drop = (ws) => act(() => ws.serverClose(1006));
  const reconnect = () => {
    act(() => {
      vi.advanceTimersByTime(1100); // the first try comes after 0.5 to 1 s
    });
    const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
    act(() => ws.serverOpen());
    return ws;
  };
  const SPEAK_HERE = "Connection lost. Reconnecting… Until then, Speak uses this device's own voice: those words are not added to the conversation.";
  const SAID_HERE = "Said by this device only. It is not in the conversation.";

  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("Speak stays, the screen says beforehand what it does, and the device says the words: once, and never sent", () => {
    const { ws } = open();
    drop(ws);
    // said before anyone taps Speak
    const banner = document.querySelector(".conv-speak-here");
    expect(banner.getAttribute("role")).toBe("status");
    expect(banner.textContent).toBe(SPEAK_HERE);
    expect(box().disabled).toBe(false);
    type("Where is platform four?");
    pressEnter();
    expect(tts.said).toEqual(["Where is platform four?"]);
    expect(tts.unlocked).toBeGreaterThan(0); // inside the tap, so a phone allows the sound
    expect(box().value).toBe("");
    const said = screen.getByText(SAID_HERE).closest(".ant-alert");
    expect(said.getAttribute("role")).toBe("status");
    expect(within(said).getByText("Where is platform four?")).toBeTruthy();
    expect(screen.queryByText(WAITING)).toBeNull();
    // the connection comes back: nothing that the device said is sent, in any form
    const next = reconnect();
    expect(next).not.toBe(ws);
    expect(everySpoken()).toEqual([]);
    expect(next.sentJson().some((m) => JSON.stringify(m).includes("platform four"))).toBe(false);
    expect(document.querySelector(".conv-speak-here")).toBeNull();
    // connected again, Speak is the conversation's again
    type("Thank you");
    pressEnter();
    expect(spoken(next).map((m) => m.payload.text)).toEqual(["Thank you"]);
    expect(tts.said).toEqual(["Where is platform four?"]);
    fireEvent.click(within(said).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(SAID_HERE)).toBeNull();
  });

  it("the same words twice in a moment are said once", () => {
    const { ws } = open();
    drop(ws);
    type("One moment, please.");
    pressEnter();
    type("One moment, please.");
    pressEnter();
    expect(tts.said).toEqual(["One moment, please."]);
  });

  it("says 'is saying it' until the device has finished", () => {
    tts.result = null;
    const { ws } = open();
    drop(ws);
    type("One moment, please.");
    pressEnter();
    expect(screen.getByText("This device is saying it…")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
    act(() => tts.finish(true));
    expect(screen.getByText(SAID_HERE)).toBeTruthy();
  });

  it("a device that could not say it says so, and the words go back to the typing box", async () => {
    tts.result = false; // it answers at once, before the typing box has emptied itself
    const { ws } = open();
    drop(ws);
    type("Where is platform four?");
    await act(async () => {
      pressEnter();
    });
    expect(screen.getByText("This device could not say it. Your words are back in the typing box.")).toBeTruthy();
    expect(screen.queryByText(SAID_HERE)).toBeNull();
    expect(box().value).toBe("Where is platform four?");
    reconnect();
    expect(everySpoken()).toEqual([]);
  });

  it("a device with no voice of its own: Speak is off as before, nothing is promised, the words stay", () => {
    deviceVoice([{ localService: false, lang: "en-US", default: true }]); // only a voice that needs the network
    const { ws } = open();
    drop(ws);
    expect(document.querySelector(".conv-speak-here")).toBeNull();
    expect(screen.getByText("Connection lost. Reconnecting…")).toBeTruthy();
    expect(box().disabled).toBe(true);
    expect(tts.said).toEqual([]);
  });

  it("before the first connection nothing is said by the device", () => {
    renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} />, {
      preloadedState: { flags: flagsState({ conversation_v2: true, ...ON }) },
    });
    expect(document.querySelector(".conv-speak-here")).toBeNull();
    expect(box().disabled).toBe(true);
  });

  it("without the flag it is as before: no way to speak until the connection is back, and no device voice", () => {
    const { ws } = open({ flags: { workspace: true } });
    drop(ws);
    expect(screen.getByText("Connection lost. Reconnecting…")).toBeTruthy();
    expect(document.querySelector(".conv-speak-here")).toBeNull();
    expect(box().disabled).toBe(true);
    expect(tts.said).toEqual([]);
    const next = reconnect();
    expect(box().disabled).toBe(false);
    type("Hello");
    pressEnter();
    expect(spoken(next)).toHaveLength(1);
  });

  it("connected, saying something shows none of this", () => {
    const { ws } = open();
    type("Hello");
    pressEnter();
    expect(spoken(ws)).toHaveLength(1);
    expect(tts.said).toEqual([]);
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(screen.queryByText(SAID_HERE)).toBeNull();
  });
});

describe("words sent in the moment the connection drops", () => {
  // The page still shows "connected" and Speak means "in the conversation", but the socket is
  // already gone: the words wait for the connection instead of being sent.
  const dropUnseen = (ws) => {
    ws.readyState = FakeWebSocket.CLOSED;
  };
  const notice = (ws) => act(() => ws.serverClose(1006));
  const reconnect = () => {
    act(() => {
      vi.advanceTimersByTime(1100);
    });
    const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
    act(() => ws.serverOpen());
    return ws;
  };
  const sayIt = (ws, words = "Where is platform four?") => {
    dropUnseen(ws);
    type(words);
    pressEnter();
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("the person is told at once, and the words are said when the connection is back in time: once", () => {
    const { ws } = open();
    sayIt(ws);
    const alert = screen.getByText(WAITING).closest(".ant-alert");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(within(alert).getByText("Where is platform four?")).toBeTruthy();
    expect(alert.textContent).toContain("It is said if the connection is back within 10 seconds. Or this device can say it now, with its own voice.");
    expect(SPEAK_QUEUE_MAX_MS).toBe(10000); // the sentence and the rule say the same number
    expect(everySpoken()).toEqual([]);
    expect(tts.said).toEqual([]); // not said by the device unasked: Speak meant the conversation
    notice(ws);
    const next = reconnect();
    expect(spoken(next)).toHaveLength(1);
    expect(spoken(next)[0].payload).toMatchObject({ text: "Where is platform four?", modality: "typed" });
    expect(spoken(next)[0].payload.client_msg_id).toBeTruthy();
    expect(typeof spoken(next)[0].payload.age_ms).toBe("number");
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(tts.said).toEqual([]);
  });

  it("'Say it on this device': the device says it, and it is not sent when the connection returns", () => {
    const { ws } = open();
    sayIt(ws);
    fireEvent.click(screen.getByRole("button", { name: "Say it on this device" }));
    expect(tts.said).toEqual(["Where is platform four?"]);
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(screen.getByText(/^Said by this device only\./)).toBeTruthy();
    notice(ws);
    reconnect();
    expect(everySpoken()).toEqual([]); // said once, by the device: never a second time
  });

  it("'Do not say it': taken back into the typing box, and not sent when the connection returns", () => {
    const { ws } = open();
    sayIt(ws);
    fireEvent.click(screen.getByRole("button", { name: "Do not say it" }));
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(box().value).toBe("Where is platform four?");
    expect(tts.said).toEqual([]);
    notice(ws);
    const next = reconnect();
    expect(everySpoken()).toEqual([]);
    // and it is the person's again: saying it now, connected, says it once
    pressEnter();
    expect(spoken(next)).toHaveLength(1);
  });

  it("only the words chosen are taken back: other things that waited are still sent", () => {
    deviceVoice([]); // no voice here, so the second words wait too instead of being said by the device
    const { ws } = open();
    sayIt(ws, "First");
    fireEvent.click(screen.getByRole("button", { name: "Do not say it" }));
    type("");
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    type("Second");
    pressEnter();
    notice(ws);
    const next = reconnect();
    expect(spoken(next).map((m) => m.payload.text)).toEqual(["Second"]);
  });

  it("a device with no voice of its own does not offer one, and says so", () => {
    deviceVoice([{ localService: false, lang: "en-US", default: true }]);
    const { ws } = open();
    sayIt(ws);
    const alert = screen.getByText(WAITING).closest(".ant-alert");
    expect(alert.textContent).toContain("This device has no voice of its own to say it.");
    expect(screen.queryByRole("button", { name: "Say it on this device" })).toBeNull();
    expect(screen.getByRole("button", { name: "Do not say it" })).toBeTruthy();
  });

  it("after ten seconds the words are not sent: the person is asked again, and the device can still say them", () => {
    const { ws } = open();
    sayIt(ws);
    notice(ws);
    act(() => {
      vi.setSystemTime(Date.now() + SPEAK_QUEUE_MAX_MS + 1000);
    });
    const next = reconnect();
    expect(everySpoken()).toEqual([]);
    expect(screen.queryByText(WAITING)).toBeNull();
    expect(screen.getByText("Not said: the connection dropped.")).toBeTruthy();
    // connected again: the ordinary way is offered, not the device's voice
    expect(screen.getByRole("button", { name: "Say it now" }).disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Say it on this device" })).toBeNull();
    act(() => next.serverClose(1006));
    fireEvent.click(screen.getByRole("button", { name: "Say it on this device" }));
    expect(tts.said).toEqual(["Where is platform four?"]);
    reconnect();
    expect(everySpoken()).toEqual([]);
  });

  it("without the flag the person is told as well (REVIEW-R68), with no offer of the device's voice; the words are sent on reconnect", () => {
    const { ws } = open({ flags: { workspace: true } });
    sayIt(ws);
    const alert = screen.getByText(WAITING).closest(".ant-alert");
    expect(alert.textContent).toContain("Where is platform four?");
    expect(alert.textContent).toContain("It is said if the connection is back within 10 seconds.");
    expect(alert.textContent).not.toMatch(/this device/i);
    expect(screen.queryByRole("button", { name: "Say it on this device" })).toBeNull();
    notice(ws);
    const next = reconnect();
    expect(spoken(next)).toHaveLength(1);
  });
});
describe("the connection in words", () => {
  beforeEach(() => deviceVoice([])); // no voice of its own: Speak is off, as these sentences say

  it("with no network the banner says so, what has stopped, and that the writing is kept", () => {
    const { ws } = open();
    setOnline(false);
    act(() => ws.serverClose(1006));
    const banner = document.querySelector(".conv-no-internet");
    expect(banner.getAttribute("role")).toBe("status");
    expect(banner.textContent).toBe("No internet connection. Captions and speech have stopped. What you write is kept, and TalkMotion reconnects by itself.");
    expect(screen.queryByText("Connection lost. Reconnecting…")).toBeNull();
    // a network again, the conversation not yet: the usual words
    setOnline(true);
    expect(screen.getByText("Connection lost. Reconnecting…")).toBeTruthy();
    expect(document.querySelector(".conv-no-internet")).toBeNull();
  });

  it("without the workspace it does not promise that the writing is kept", () => {
    const { ws } = open({ flags: { offline_mode: true } });
    setOnline(false);
    act(() => ws.serverClose(1006));
    expect(document.querySelector(".conv-no-internet").textContent).toBe("No internet connection. Captions and speech have stopped. TalkMotion reconnects by itself.");
  });

  it("a connection that cannot come back says that reloading keeps the writing", () => {
    const { ws } = open();
    act(() => ws.serverClose(4403));
    expect(screen.getByText("Disconnected. Reload the page to try again: what you are writing is kept.")).toBeTruthy();
  });

  it("without the flag the words are the old ones, network or not", () => {
    const { ws } = open({ flags: { workspace: true } });
    setOnline(false);
    act(() => ws.serverClose(1006));
    expect(screen.getByText("Connection lost. Reconnecting…")).toBeTruthy();
    expect(document.querySelector(".conv-no-internet")).toBeNull();
    act(() => FakeWebSocket.instances[0].serverClose(4403));
  });
});
