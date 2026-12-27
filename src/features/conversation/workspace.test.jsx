/**
 * The conversation workspace (Deaf-first WP7, flag `workspace`): one row to choose how to take
 * part, a reply that no change of mode can lose (TM-INV-011), a label on words that are not final
 * (TM-COMM-005), a way back to the newest caption, and the connection in words all the time
 * (TM-INV-009). With the flag off the conversation is as it was.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook, screen, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import ComposeTray from "./components/ComposeTray";
import { initialWorkMode } from "./components/ModeSwitcher";
import { hasDraft, useDraftStore } from "./draftStore";
import { resetPreferencesForTests } from "../preferences/store";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

const mic = vi.hoisted(() => ({ props: null, error: null }));
const asr = vi.hoisted(() => ({ error: null }));
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("./hooks/useMicStream", () => ({
  default: (props) => {
    mic.props = props;
    return { supported: true, active: Boolean(props.enabled), level: 0, error: mic.error };
  },
  micStreamSupported: () => true,
}));
vi.mock("./hooks/useBrowserASR", () => ({
  default: () => ({ supported: true, listening: false, error: asr.error }),
  browserASRSupported: () => true,
}));
vi.mock("./hooks/useTTSPlayer", async (importOriginal) => ({
  ...(await importOriginal()),
  default: () => ({ begin() {}, end() {}, speakText() {}, chunk() {}, unlock() {} }),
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
    asr_provider: "kyutai",
    asr_server_side: true,
    tts_provider: "browser",
    llm_available: false,
    participants: [
      { participant_id: "me", role: "primary", display_name: "Me", online: true },
      { participant_id: "pat", role: "partner", display_name: "Pat", online: true },
    ],
    ...over,
  },
});

function open({ startWith = null, flags = { workspace: true }, ack = {} } = {}) {
  renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} startWith={startWith} />, {
    preloadedState: { flags: flagsState({ conversation_v2: true, ...flags }) },
  });
  const ws = FakeWebSocket.instances[0];
  act(() => ws.serverOpen());
  act(() => ws.serverSend(hello(ack)));
  return ws;
}

const TYPE_HERE = "Type what you want to say";
const modeRow = () => screen.getByRole("radiogroup", { name: "How to take part" });
const choose = (name) => fireEvent.click(within(modeRow()).getByRole("radio", { name }));

describe("the conversation workspace", () => {
  let restore;
  beforeEach(() => {
    localStorage.clear();
    resetPreferencesForTests();
    mic.props = null;
    mic.error = null;
    asr.error = null;
    restore = installFakeWebSocket();
  });
  afterEach(() => {
    restore();
    localStorage.clear();
  });

  it("has one row of ways to take part, each in words; signing is offered only where it is available", () => {
    open();
    const names = within(modeRow()).getAllByRole("radio").map((r) => r.closest("label").textContent.trim());
    expect(names).toEqual(["Captions", "Type", "Phrases", "Show my words large"]);
    expect(within(modeRow()).getByRole("radio", { name: "Type" }).checked).toBe(true);
    // one group for the browser: Tab stops once and the arrow keys move along the row
    const groupNames = new Set(within(modeRow()).getAllByRole("radio").map((r) => r.name));
    expect(groupNames.size).toBe(1);
    expect([...groupNames][0]).toBeTruthy();
    // the row replaces the two separate buttons
    expect(screen.queryByRole("button", { name: "Phrases" })).toBeNull();
  });

  it("changing mode never loses what was typed (TM-INV-011)", () => {
    open();
    fireEvent.change(screen.getByRole("textbox", { name: TYPE_HERE }), { target: { value: "I need my prescription" } });
    choose("Captions");
    expect(screen.queryByRole("textbox", { name: TYPE_HERE })).toBeNull();
    expect(screen.getByText(/Your draft is kept\. Choose Type to go on with it\./)).toBeTruthy();
    choose("Phrases");
    expect(screen.getByRole("textbox", { name: TYPE_HERE }).value).toBe("I need my prescription");
    choose("Captions");
    choose("Type");
    expect(screen.getByRole("textbox", { name: TYPE_HERE }).value).toBe("I need my prescription");
    // the mode is this conversation's: the phrase board's own setting on the device is not touched
    expect(JSON.parse(localStorage.getItem("tm_speak_prefs") || "{}").phrasesOpen).not.toBe(true);
  });

  it("Show: the reply large over the conversation; nothing is sent or spoken, and the reply is still there after (WP8)", async () => {
    const ws = open();
    fireEvent.change(screen.getByRole("textbox", { name: TYPE_HERE }), { target: { value: "Which platform, please?" } });
    const sentBefore = ws.sentJson().filter((m) => m.type !== "typing.state").length;
    choose("Show my words large");
    const dialog = await screen.findByRole("dialog", { name: "Show text" });
    expect(within(dialog).getByRole("group", { name: "The words you are showing" }).textContent).toBe("Which platform, please?");
    expect(within(modeRow()).getByRole("radio", { name: "Show my words large" }).checked).toBe(true);
    // the other person speaks while the captions are covered: said in words
    act(() =>
      ws.serverSend({
        id: "u1", type: "utterance.final", conversation_id: "c1",
        payload: { id: 1, participant_id: "pat", role: "partner", display_name: "Pat", source: "asr", text: "Platform four.", created_at: new Date().toISOString() },
      })
    );
    expect(within(dialog).getByRole("status").textContent).toBe("New captions came in (1). Go back to read them.");
    // changing the words there changes the one reply
    fireEvent.click(within(dialog).getByRole("button", { name: "Change the words" }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "What do you want to show?" }), { target: { value: "Which platform for Leeds, please?" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Back to the conversation" }));
    expect(screen.queryByRole("dialog", { name: "Show text" })).toBeNull();
    expect(within(modeRow()).getByRole("radio", { name: "Type" }).checked).toBe(true);
    expect(screen.getByRole("textbox", { name: TYPE_HERE }).value).toBe("Which platform for Leeds, please?");
    // showing is not speaking: nothing went to the server for it
    const sent = ws.sentJson().filter((m) => m.type !== "typing.state");
    expect(sent.length).toBe(sentBefore);
    expect(sent.some((m) => m.type === "speak.confirm")).toBe(false);
  });

  it("Show with nothing typed opens on a box, from reading captions too, and goes back to reading", async () => {
    open({ startWith: "captions" });
    choose("Show my words large");
    const dialog = await screen.findByRole("dialog", { name: "Show text" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "What do you want to show?" }), { target: { value: "One moment, please." } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Show it large" }));
    expect(within(dialog).getByRole("group", { name: "The words you are showing" }).textContent).toBe("One moment, please.");
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Show text" })).toBeNull();
    expect(within(modeRow()).getByRole("radio", { name: "Captions" }).checked).toBe(true);
    expect(screen.getByText(/Your draft is kept\. Choose Type to go on with it\./)).toBeTruthy();
  });

  it("Escape empties the box but keeps the words for one 'Put it back'", () => {
    open();
    const box = () => screen.getByRole("textbox", { name: TYPE_HERE });
    fireEvent.change(box(), { target: { value: "Could you write that down?" } });
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(box().value).toBe("");
    const kept = screen.getByRole("group", { name: "Kept for you" });
    expect(kept.textContent).toMatch(/What you typed before is kept:.*Could you write that down\?/);
    fireEvent.click(within(kept).getByRole("button", { name: "Put it back" }));
    expect(box().value).toBe("Could you write that down?");
    expect(screen.queryByRole("group", { name: "Kept for you" })).toBeNull();
  });

  it("opening with captions shows the captions alone; the microphone still waits for a tap (R-2)", () => {
    open({ startWith: "captions" });
    expect(within(modeRow()).getByRole("radio", { name: "Captions" }).checked).toBe(true);
    expect(screen.queryByRole("textbox", { name: TYPE_HERE })).toBeNull();
    expect(mic.props.enabled).toBe(false);
    expect(screen.getByRole("button", { name: "Start listening" })).toBeTruthy();
  });

  it("words that are not final yet say so, in words", () => {
    const ws = open();
    act(() => ws.serverSend({ id: "p1", type: "utterance.partial", conversation_id: "c1", payload: { participant_id: "pat", text: "take two tab" } }));
    const partial = document.querySelector(".conv-partial").closest(".conv-caption");
    expect(partial.textContent).toMatch(/Not final yet/);
    act(() =>
      ws.serverSend({
        id: "u1",
        type: "utterance.final",
        conversation_id: "c1",
        payload: { id: 1, participant_id: "pat", source: "speech", text: "Take two tablets." },
      })
    );
    expect(document.querySelector(".conv-partial")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Not final yet/);
  });

  it("scrolled up to read, with nothing new: a button leads back to the latest caption", () => {
    const ws = open();
    act(() =>
      ws.serverSend({
        id: "u1",
        type: "utterance.final",
        conversation_id: "c1",
        payload: { id: 1, participant_id: "pat", source: "speech", text: "Take two tablets." },
      })
    );
    const box = document.querySelector(".conv-captions");
    expect(box.tabIndex).toBe(0); // the keyboard can reach it and scroll it
    expect(screen.queryByRole("button", { name: /latest caption/ })).toBeNull();
    Object.defineProperty(box, "scrollHeight", { configurable: true, value: 1200 });
    Object.defineProperty(box, "clientHeight", { configurable: true, value: 200 });
    const latest = box.querySelector('[role="log"] > .conv-caption');
    latest.getBoundingClientRect = () => ({ top: 900, bottom: 960, left: 0, right: 300, width: 300, height: 60 });
    box.getBoundingClientRect = () => ({ top: 0, bottom: 200, left: 0, right: 300, width: 300, height: 200 });
    // the captions stand at the newest one; a finger scrolls up from there
    fireEvent.scroll(box);
    expect(box.scrollTop).toBe(1200);
    fireEvent.touchMove(box);
    box.scrollTop = 0;
    fireEvent.scroll(box);
    const back = screen.getByRole("button", { name: "Jump to the latest caption" });
    fireEvent.click(back);
    expect(screen.queryByRole("button", { name: /latest caption/ })).toBeNull();
    expect(document.activeElement).toBe(box);
  });

  it("the connection is in words all the time, and a lost one is not read out twice", () => {
    const ws = open();
    const line = document.querySelector(".conv-connection");
    expect(line.textContent.trim()).toBe("You: Online");
    // it stands where "You (here)" stood, and still says "You" (R42-W3): the header gets no wider
    const people = document.querySelector(".conv-participants");
    expect(people.firstElementChild).toBe(line);
    // the words are the name: no label that could differ from what is on the screen
    expect(line.getAttribute("aria-label")).toBeNull();
    expect(people.textContent.match(/You/g)).toHaveLength(1);
    expect(people.textContent).not.toMatch(/You \(here\)/);
    expect(people.textContent).toMatch(/Pat/);
    expect(line.getAttribute("aria-hidden")).toBeNull();
    act(() => ws.serverClose(1006));
    // the banner under the header announces the loss; the line in the header is for the eye
    expect(document.querySelector(".conv-connection").textContent.trim()).toBe("You: Reconnecting");
    expect(document.querySelector(".conv-connection").getAttribute("aria-hidden")).toBe("true");
  });

  it("recognition trouble in the browser is said in words with an icon", () => {
    asr.error = "network";
    open({ ack: { asr_provider: "browser", asr_server_side: false } });
    fireEvent.click(screen.getByRole("switch", { name: "Listen to speech" }));
    const line = screen.getByText(/Speech is not being turned into text right now/);
    expect(line.closest(".conv-state-line").querySelector("svg")).toBeTruthy();
  });

  it("a guest's device follows the flag of the person who started the conversation", () => {
    // no flag on this device: the server's hello says the owner has it
    open({ flags: {}, ack: { workspace: true, role: "primary", is_owner: false } });
    expect(within(modeRow()).getByRole("radio", { name: "Type" }).checked).toBe(true);
    expect(document.querySelector(".conv-connection").textContent.trim()).toBe("You: Online");
  });

  it("with the flag off the conversation is as before", () => {
    const ws = open({ flags: {} });
    expect(screen.queryByRole("radiogroup", { name: "How to take part" })).toBeNull();
    expect(screen.getByRole("button", { name: "Phrases" })).toBeTruthy();
    expect(document.querySelector(".conv-connection")).toBeNull();
    expect(document.querySelector(".conv-captions").tabIndex).toBe(-1);
    act(() => ws.serverSend({ id: "p1", type: "utterance.partial", conversation_id: "c1", payload: { participant_id: "pat", text: "take two" } }));
    expect(document.body.textContent).not.toMatch(/Not final yet/);
    const box = screen.getByRole("textbox", { name: TYPE_HERE });
    fireEvent.change(box, { target: { value: "hello" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box.value).toBe("");
    expect(screen.queryByRole("group", { name: "Kept for you" })).toBeNull();
  });
});

describe("the draft store", () => {
  it("keeps what something else replaced, once, and forgets it when the reply is spoken", () => {
    const { result } = renderHook(() => useDraftStore());
    expect(hasDraft(result.current)).toBe(false);
    act(() => result.current.type("my own words"));
    act(() => result.current.replace("Yes, please.", { draftId: "d1" }));
    expect(result.current.text).toBe("Yes, please.");
    expect(result.current.origin).toEqual({ draftId: "d1" });
    expect(result.current.previous).toEqual({ text: "my own words", origin: null });
    act(() => result.current.putBack());
    expect(result.current.text).toBe("my own words");
    expect(result.current.previous).toBeNull();
    act(() => result.current.replace("Yes, please.", { draftId: "d1" }));
    act(() => result.current.spoken());
    expect(result.current).toMatchObject({ text: "", origin: null, previous: null });
  });

  it("an empty box has nothing to keep, and a prefill is applied once", () => {
    const { result } = renderHook(() => useDraftStore());
    act(() => result.current.replace("Could I have an interpreter?", null, 42));
    expect(result.current.previous).toBeNull();
    expect(result.current.prefillNonce).toBe(42);
    act(() => result.current.type("Could I have an interpreter, please?"));
    expect(result.current.prefillNonce).toBe(42);
  });

  it("a held sign draft counts as a draft and is cleared with everything else", () => {
    const { result } = renderHook(() => useDraftStore());
    act(() => result.current.hold({ text: "WHERE PHARMACY", modality: "sign" }));
    expect(hasDraft(result.current)).toBe(true);
    act(() => result.current.clear());
    expect(hasDraft(result.current)).toBe(false);
  });
});

describe("the typing tray with the draft store", () => {
  function Tray({ onSpeak = () => {}, onReject = () => {}, suggestions = null, tapToSpeak = false, seed = null }) {
    const store = useDraftStore();
    const seeded = React.useRef(false);
    React.useEffect(() => {
      if (seed && !seeded.current) {
        seeded.current = true;
        seed(store);
      }
    });
    return (
      <ComposeTray
        onSpeak={onSpeak}
        onReject={onReject}
        suggestions={suggestions}
        llmAvailable
        disabled={false}
        tapToSpeak={tapToSpeak}
        draftStore={store}
      />
    );
  }
  const SUGGESTIONS = { draftId: "d1", items: [{ text: "Yes, please.", source: "model" }], notices: [] };
  const renderTray = (props) => renderWithProviders(<Tray {...props} />, { preloadedState: { flags: flagsState({}) } });

  beforeEach(() => sessionStorage.clear());

  it("a suggestion put in the box keeps what was typed for 'Put it back'", () => {
    renderTray({ suggestions: SUGGESTIONS });
    const box = screen.getByRole("textbox", { name: TYPE_HERE });
    fireEvent.change(box, { target: { value: "Not today" } });
    fireEvent.click(screen.getByRole("button", { name: "Yes, please." }));
    expect(box.value).toBe("Yes, please.");
    fireEvent.click(screen.getByRole("button", { name: "Put it back" }));
    expect(box.value).toBe("Not today");
  });

  it("saying a suggestion with one tap leaves what the person was typing alone", () => {
    const onSpeak = vi.fn();
    renderTray({ suggestions: SUGGESTIONS, tapToSpeak: true, onSpeak });
    const box = screen.getByRole("textbox", { name: TYPE_HERE });
    fireEvent.change(box, { target: { value: "Not today" } });
    fireEvent.click(screen.getByRole("button", { name: "Yes, please." }));
    expect(onSpeak).toHaveBeenCalledTimes(1);
    expect(onSpeak.mock.calls[0][0].text).toBe("Yes, please.");
    expect(box.value).toBe("Not today");
  });

  it("a sign draft left behind waits as words: never spoken by itself, used or removed by the person", () => {
    const onSpeak = vi.fn();
    const onReject = vi.fn();
    const held = { text: "Where is the pharmacy?", draftId: "s1", modality: "sign" };
    renderTray({ onSpeak, onReject, seed: (store) => store.hold(held) });
    const kept = screen.getByRole("group", { name: "Kept for you" });
    expect(kept.textContent).toMatch(/From your signing, not spoken:.*Where is the pharmacy\?/);
    expect(onSpeak).not.toHaveBeenCalled();
    fireEvent.click(within(kept).getByRole("button", { name: "Put it in the box" }));
    expect(screen.getByRole("textbox", { name: TYPE_HERE }).value).toBe("Where is the pharmacy?");
    expect(screen.getByText("From your signing")).toBeTruthy();
    expect(onSpeak).not.toHaveBeenCalled();
    expect(onReject).not.toHaveBeenCalled();
  });

  it("removing a held sign draft counts as 'not this'", () => {
    const onReject = vi.fn();
    const held = { text: "Where is the pharmacy?", draftId: "s1", modality: "sign" };
    renderTray({ onReject, seed: (store) => store.hold(held) });
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onReject).toHaveBeenCalledWith(held);
    expect(screen.queryByRole("group", { name: "Kept for you" })).toBeNull();
  });
});

describe("the mode a conversation opens in", () => {
  it("is what was asked for when it can be opened, else typing", () => {
    expect(initialWorkMode(null)).toBe("type");
    expect(initialWorkMode("captions")).toBe("captions");
    expect(initialWorkMode("phrases")).toBe("phrases");
    expect(initialWorkMode("signs", { signAvailable: true })).toBe("signs");
    expect(initialWorkMode("signs")).toBe("type");
    expect(initialWorkMode("something else")).toBe("type");
  });
});
