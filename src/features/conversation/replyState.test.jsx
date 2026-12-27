/**
 * With a phone's on-screen keyboard open, everything above the captions is off the screen. Speak
 * emptied the typing box, and "Still sending. Not said yet." stood where nobody could see it (the
 * reviewer, on an Android emulator, 2026-12-27; with `offline_mode` on or off).
 *
 * What must hold, with no flag: what became of the last words, and a connection that is gone, are
 * said right above the typing box and in one piece with it; a press goes to the full notice.
 * That it is really inside the visible part is checked in a browser (e2e/devices, "in sight").
 */
import "../videoSubtitles/testI18n";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import { COMPACT_QUERY } from "./useCompactLayout";
import ReplyState from "./components/ReplyState";
import { SLOW_ANSWER_MS, ANSWER_WAIT_MS } from "./hooks/useConversationSocket";
import { resetPreferencesForTests } from "../preferences/store";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("./hooks/useMicStream", () => ({
  default: (props) => ({ supported: true, active: Boolean(props.enabled), level: 0, error: null }),
  micStreamSupported: () => true,
}));
vi.mock("./hooks/useBrowserASR", () => ({
  default: () => ({ supported: true, listening: false, error: null }),
  browserASRSupported: () => true,
}));
const device = vi.hoisted(() => ({ done: null }));
vi.mock("./hooks/useTTSPlayer", async (importOriginal) => ({
  ...(await importOriginal()),
  default: () => ({ begin() {}, end() {}, speakText() {}, chunk() {}, unlock() {}, sayOnDevice: (text, done) => { device.done = done; } }),
}));
vi.mock("./api", () => ({
  listUtterances: () => Promise.resolve({ items: [] }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({}),
  transcriptToText: () => "",
}));

const WORDS = "I need a moment.";
const entry = (state, more = {}) => ({ id: state, state, payload: { text: WORDS }, ...more });
const line = () => document.querySelector(".conv-reply-state");

describe("the line itself", () => {
  const show = (props) => render(<ReplyState entries={[]} saidHere={null} connection={null} onShow={() => {}} {...props} />);

  it.each([
    ["sending", { slow: true }, "Still sending. Not said yet."],
    ["checking", {}, "This may not have been said."],
    ["queued", {}, "Not said yet: there is no connection."],
    ["unheard", {}, "This may not have been heard."],
    ["unknown", {}, "This may not have been said: the connection dropped."],
    ["unsent", {}, "Not said: the connection dropped."],
    ["unsent", { refused: true }, "Not said: TalkMotion could not say it just now."],
  ])("%s %o: what is known, then the words", (state, more, said) => {
    show({ entries: [entry(state, more)] });
    expect(line()).toHaveTextContent(`${said} “${WORDS}”`);
    expect(line().classList.contains("is-warning")).toBe(state !== "sending");
  });

  it("words that are being answered for, and a connection that works: nothing", () => {
    show({ entries: [entry("sending")] });
    expect(line()).toBeNull();
  });

  it("several: the newest, and how many more", () => {
    show({ entries: [entry("unsent", { id: 1, payload: { text: "First." } }), entry("sending", { id: 2 }), entry("queued", { id: 3 })] });
    expect(line()).toHaveTextContent(`Not said yet: there is no connection. “${WORDS}”`);
    expect(line()).toHaveTextContent("and 1 more"); // the one still being answered for is not counted
    expect(line()).not.toHaveTextContent("First.");
  });

  it.each([
    ["saying", "This device is saying it…", false],
    ["failed", "This device could not say it.", true],
  ])("the device itself (%s): comes before older words, which are counted", (state, said, warning) => {
    show({ saidHere: { text: "Thank you.", state }, entries: [entry("unsent")], connection: "here" });
    expect(line()).toHaveTextContent(`${said} “Thank you.”`);
    expect(line()).toHaveTextContent("and 1 more");
    expect(line().classList.contains("is-warning")).toBe(warning);
  });

  it("once the device has said it, words that still need a decision come first", () => {
    const saidHere = { text: "Thank you.", state: "said" };
    const { rerender } = show({ saidHere, entries: [entry("checking")], connection: "here" });
    expect(line()).toHaveTextContent(`This may not have been said. “${WORDS}”`);
    expect(line()).not.toHaveTextContent("Thank you.");
    expect(line()).not.toHaveTextContent("more");
    // With none, or only words that are being answered for, it says what the device did.
    rerender(<ReplyState entries={[entry("sending")]} saidHere={saidHere} connection="here" onShow={() => {}} />);
    expect(line()).toHaveTextContent("Said by this device, not in the conversation. “Thank you.”");
    expect(line().classList.contains("is-warning")).toBe(false);
    expect(line()).not.toHaveTextContent("more");
  });

  it("what else went wrong, when nothing else is to be said", () => {
    const { rerender } = show({ error: "Too many suggestion requests" });
    expect(line()).toHaveTextContent("Too many suggestion requests");
    expect(line()).toHaveClass("is-warning");
    rerender(<ReplyState entries={[]} saidHere={null} connection="lost" error="Too many suggestion requests" onShow={() => {}} />);
    expect(line()).toHaveTextContent("No connection.");
  });

  it.each([
    ["lost", "No connection. TalkMotion tries again by itself."],
    ["here", "No connection. This device says your words itself."],
    ["closed", "No connection. Reload the page to try again."],
    ["ended", "This conversation has ended."],
    ["full", "You are not in the conversation: it is full."],
  ])("the connection (%s), when no words wait", (connection, said) => {
    show({ connection });
    expect(line()).toHaveTextContent(said);
  });

  it("a press says which notice is meant", () => {
    const onShow = vi.fn();
    const { rerender } = show({ entries: [entry("queued")], connection: "lost", onShow });
    fireEvent.click(line());
    rerender(<ReplyState entries={[]} saidHere={{ text: "x", state: "said" }} connection="here" onShow={onShow} />);
    fireEvent.click(line());
    rerender(<ReplyState entries={[]} saidHere={null} connection="lost" onShow={onShow} />);
    fireEvent.click(line());
    rerender(<ReplyState entries={[]} saidHere={null} connection={null} error="x" onShow={onShow} />);
    fireEvent.click(line());
    expect(onShow.mock.calls.flat()).toEqual(["words", "here", "connection", "error"]);
  });

  it("is not read out by itself: the notice is", () => {
    show({ entries: [entry("queued")] });
    expect(line().closest("[role=status], [role=alert], [aria-live]")).toBeNull();
    expect(screen.getByRole("button", { name: /Go to the notice/ })).toBe(line());
  });
});

describe("in the conversation", () => {
  const last = () => FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  const box = () => screen.getByRole("textbox", { name: "Type what you want to say" });
  const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
  const pass = (ms) => act(async () => { vi.advanceTimersByTime(ms); await Promise.resolve(); });
  let restore;
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetPreferencesForTests();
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
  const connected = async () => {
    const ws = last();
    act(() => ws.serverOpen());
    act(() => ws.serverSend({
      type: "hello.ack",
      payload: {
        participant_id: "me", role: "primary", display_name: "Me", is_owner: true,
        conversation: { settings: {}, spoken_language: "en" },
        asr_provider: "browser", asr_server_side: false, tts_provider: "browser", llm_available: false, speak_ack: 1,
        participants: [{ participant_id: "me", role: "primary", display_name: "Me", online: true }],
      },
    }));
    await flush();
    return ws;
  };
  const open = async (flags) => {
    renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} />, {
      preloadedState: { apiAuth: { status: "authenticated", user: { id: "1" }, error: null }, flags: flagsState({ conversation_v2: true, ...flags }) },
    });
    return connected();
  };
  const say = () => {
    fireEvent.change(box(), { target: { value: WORDS } });
    fireEvent.keyDown(box(), { key: "Enter" });
  };

  it.each([["no flags", {}], ["workspace", { workspace: true }], ["offline_mode", { workspace: true, offline_mode: true }]])(
    "%s: Speak with a dead connection: the line stands on the typing box, which keeps the keyboard; it goes when the words were said",
    async (_, flags) => {
      const ws = await open(flags);
      expect(line()).toBeNull();
      const typing = box();
      typing.focus();
      say();
      expect(typing.value).toBe("");
      await pass(SLOW_ANSWER_MS + 100);
      expect(line()).toHaveTextContent(`Still sending. Not said yet. “${WORDS}”`);
      // In one piece with the box, right before it, and the box is the same one and has the focus:
      // a box made anew would close the keyboard.
      expect(line().nextElementSibling).toBe(typing);
      expect(line().parentElement).toHaveClass("conv-typing");
      expect(box()).toBe(typing);
      expect(typing).toHaveFocus();
      await pass(ANSWER_WAIT_MS);
      expect(line()).toHaveTextContent(`This may not have been said. “${WORDS}”`);
      const sent = ws.sentJson().filter((m) => m.type === "speak.confirm").at(-1);
      const back = await connected();
      expect(back).not.toBe(ws);
      const again = back.sentJson().filter((m) => m.type === "speak.confirm").at(-1) || sent;
      act(() => back.serverSend({ type: "speak.accepted", payload: { client_msg_id: sent.payload.client_msg_id, utterance_id: 7, duplicate: false, ref_id: again.id } }));
      await flush();
      expect(line()).toBeNull();
    }
  );

  it("a press goes to the notice with its choices, and the keyboard of a phone closes", async () => {
    await open({ workspace: true });
    box().focus();
    say();
    await pass(SLOW_ANSWER_MS + 100);
    fireEvent.click(line());
    const notice = document.querySelector(".conv-unsent");
    expect(notice).toHaveFocus();
    expect(notice).toHaveTextContent(WORDS);
    // on a small phone the notices have more room from here on, until the person types again
    expect(notice.parentElement).toHaveClass("conv-notices", "conv-notices--open");
    act(() => box().focus());
    expect(notice.parentElement).not.toHaveClass("conv-notices--open");
  });

  it("the notices are one part before the captions; when there is no room for them it scrolls, also with the Tab key", async () => {
    let room = 500;
    const size = (name, get) => vi.spyOn(Element.prototype, name, "get").mockImplementation(get);
    size("clientHeight", () => room);
    size("scrollHeight", () => 200);
    const ws = await open({ workspace: true });
    say();
    act(() => ws.serverClose(1006));
    await flush();
    const part = document.querySelector(".conv-notices");
    expect(part.querySelector(".conv-banner")).toBeInTheDocument();
    expect(part.querySelector(".conv-unsent")).toBeInTheDocument();
    expect(part.nextElementSibling).toHaveClass("conv-body");
    expect(part).not.toHaveAttribute("tabindex");
    room = 100;
    await pass(1500);
    await connected();
    expect(part).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("group", { name: "Notices" })).toBe(part);
    vi.restoreAllMocks();
  });

  it("an upright phone: the low part under the captions scrolls to the line and the box, and back when it is over", async () => {
    const wide = window.matchMedia;
    window.matchMedia = (query) => ({ matches: query === COMPACT_QUERY, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    const ws = await open({ workspace: true });
    const dock = document.querySelector(".conv-dock--portrait");
    const tray = document.querySelector(".conv-tray");
    // The dock is 200 px high; the ways to answer take 120 of them, the line and the box 110.
    Object.defineProperty(dock, "clientHeight", { configurable: true, value: 200 });
    dock.getBoundingClientRect = () => ({ top: 300, bottom: 500, height: 200 });
    tray.getBoundingClientRect = () => ({ top: 420 - dock.scrollTop, height: 300 });
    Object.defineProperty(document.querySelector(".conv-typing"), "offsetHeight", { configurable: true, value: 110 });
    const drop = async (socket) => {
      act(() => socket.serverClose(1006));
      await flush();
    };
    const back = async () => {
      await pass(1500);
      return connected();
    };
    await drop(ws);
    expect(dock.scrollTop).toBe(120);
    fireEvent.click(line());
    const part = document.querySelector(".conv-notices");
    expect(part).toHaveClass("conv-notices--open");
    const second = await back();
    expect(line()).toBeNull();
    expect(dock.scrollTop).toBe(0);
    // and the notices do not keep the room they were given
    expect(part).not.toHaveClass("conv-notices--open");
    // Scrolled by the person meanwhile: left there.
    await drop(second);
    dock.scrollTop = 160;
    const third = await back();
    expect(dock.scrollTop).toBe(160);
    // Room enough: nothing is scrolled.
    dock.scrollTop = 0;
    Object.defineProperty(dock, "clientHeight", { configurable: true, value: 240 });
    await drop(third);
    expect(line()).toBeInTheDocument();
    expect(dock.scrollTop).toBe(0);
    window.matchMedia = wide;
  });

  it("a connection that drops is said on the typing box too, and a press goes to its notice", async () => {
    const ws = await open({ workspace: true });
    act(() => ws.serverClose(1006));
    await flush();
    expect(line()).toHaveTextContent("No connection. TalkMotion tries again by itself.");
    fireEvent.click(line());
    expect(document.querySelector(".conv-banner")).toHaveFocus();
    await pass(1500);
    await connected();
    expect(line()).toBeNull();
  });

  it("an error of the server is said on the typing box, until it is closed", async () => {
    const ws = await open({ workspace: true });
    act(() => ws.serverSend({ type: "error", payload: { code: "rate_limited", message: "Too many suggestion requests", ref_id: null } }));
    expect(line()).toHaveTextContent("Too many suggestion requests");
    fireEvent.click(line());
    const notice = document.querySelector(".conv-error-notice");
    expect(notice).toHaveFocus();
    fireEvent.click(notice.querySelector(".ant-alert-close-icon"));
    expect(line()).toBeNull();
  });

  it("the connection dies on one reply, and the device says the next: the first is not hidden by it", async () => {
    vi.stubGlobal("SpeechSynthesisUtterance", class {});
    vi.stubGlobal("speechSynthesis", { getVoices: () => [{ lang: "en-US", localService: true, name: "Device" }], cancel() {}, speak() {} });
    const ws = await open({ workspace: true, offline_mode: true });
    say();
    act(() => ws.serverClose(1006));
    await flush();
    fireEvent.change(box(), { target: { value: "Thank you." } });
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(line()).toHaveTextContent("This device is saying it… “Thank you.”");
    expect(line()).toHaveTextContent("and 1 more");
    act(() => device.done(true));
    expect(line()).toHaveTextContent(`This may not have been said. “${WORDS}”`);
  });

  it("words this device says itself (offline_mode): said on the typing box, before and after", async () => {
    vi.stubGlobal("SpeechSynthesisUtterance", class {});
    vi.stubGlobal("speechSynthesis", { getVoices: () => [{ lang: "en-US", localService: true, name: "Device" }], cancel() {}, speak() {} });
    const ws = await open({ workspace: true, offline_mode: true });
    act(() => ws.serverClose(1006));
    await flush();
    expect(line()).toHaveTextContent("No connection. This device says your words itself.");
    say();
    expect(line()).toHaveTextContent(`This device is saying it… “${WORDS}”`);
    act(() => device.done(true));
    expect(line()).toHaveTextContent(`Said by this device, not in the conversation. “${WORDS}”`);
    fireEvent.click(line());
    expect(document.querySelector(".conv-said-here")).toHaveFocus();
  });
});
