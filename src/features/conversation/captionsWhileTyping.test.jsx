/**
 * Incoming captions stay readable while the person types (WP4/WP5 review round 2: W-4, W-7).
 * jsdom has no layout, so these tests give the caption box and the captions their positions and
 * check what the code does with them: a box scrolled up to read is left alone (W-7), the part of
 * the box under an on-screen keyboard is kept free so the newest caption sits above it, and on a
 * phone the typing box comes right after the captions (upright) or level with the newest caption
 * (on its side), in the page as on the screen. What a person can actually read is measured in a
 * browser: node e2e/layout/run.mjs captions (phone emulation, simulated keyboard; awaiting
 * real-device verification).
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import CaptionStream from "./components/CaptionStream";
import ComposeTray from "./components/ComposeTray";
import ConversationView from "./components/ConversationView";
import { COMPACT_QUERY, LANDSCAPE_QUERY } from "./useCompactLayout";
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

const rect = (top, height) => ({ top, bottom: top + height, height, left: 0, right: 300, width: 300, x: 0, y: top, toJSON() {} });
const place = (el, top, height) => {
  el.getBoundingClientRect = () => rect(top, height);
  Object.defineProperty(el, "offsetHeight", { configurable: true, value: height });
};
const props = { partials: {}, participants: { pat: { displayName: "Pat" }, me: { displayName: "Me" } }, meId: "me" };
const said = (id, text, who = "pat") => ({ id, participant_id: who, source: who === "me" ? "typed" : "speech", text });

/** A caption box 200 px high at y 100, holding 900 px of captions. */
function captionBox(utterances) {
  const view = render(<CaptionStream utterances={utterances} {...props} />);
  const box = view.container.querySelector(".conv-captions");
  place(box, 100, 200);
  Object.defineProperty(box, "clientHeight", { configurable: true, value: 200 });
  Object.defineProperty(box, "scrollHeight", { configurable: true, get: () => 900 });
  view.rerender(<CaptionStream utterances={utterances} {...props} />); // the layout is settled
  return { ...view, box };
}

describe("a caption box scrolled up to read is left where it is (W-7)", () => {
  it("does not jump to a new caption, says one is below, and goes there when asked", () => {
    const first = [said(1, "Where is the lift?"), said(2, "On the left.")];
    const { box, rerender, container } = captionBox(first);
    // The person scrolls up: the newest caption is now below the box, not in it.
    const captions = container.querySelectorAll(".conv-caption");
    place(captions[captions.length - 1], 520, 60);
    box.scrollTop = 40;
    fireEvent.scroll(box);

    rerender(<CaptionStream utterances={[...first, said(3, "Here is the menu.")]} {...props} />);
    expect(box.scrollTop).toBe(40);
    const cue = screen.getByRole("button", { name: /New caption below/ });

    rerender(<CaptionStream utterances={[...first, said(3, "Here is the menu."), said(4, "Take your time.")]} {...props} />);
    expect(box.scrollTop).toBe(40);
    expect(screen.getByRole("button", { name: /New captions below \(2\)/ })).toBe(cue);

    fireEvent.click(cue);
    expect(box.scrollTop).toBe(900);
    expect(screen.queryByRole("button", { name: /New caption/ })).toBeNull();
    // The button is gone; focus is on the captions, not lost to the page (W-5).
    expect(document.activeElement).toBe(box);
  });

  it("still follows when the newest caption's first line is in the box", () => {
    const first = [said(1, "Where is the lift?")];
    const { box, rerender, container } = captionBox(first);
    place(container.querySelector(".conv-caption"), 220, 60);
    box.scrollTop = 600;
    fireEvent.scroll(box);
    rerender(<CaptionStream utterances={[...first, said(2, "On the left.")]} {...props} />);
    expect(box.scrollTop).toBe(900);
    expect(screen.queryByRole("button", { name: /New caption/ })).toBeNull();
  });

  it("shows the person's own words even when scrolled up", () => {
    const first = [said(1, "Where is the lift?")];
    const { box, rerender, container } = captionBox(first);
    place(container.querySelector(".conv-caption"), 520, 60);
    box.scrollTop = 40;
    fireEvent.scroll(box);
    rerender(<CaptionStream utterances={[...first, said(2, "Thank you.", "me")]} {...props} />);
    expect(box.scrollTop).toBe(900);
  });
});

describe("only the person ends the following of the newest caption (REVIEW-R85, E1)", () => {
  const first = [said(1, "Good morning.")];
  const next = [...first, said(2, "Please sit down.")];
  const away = () => screen.queryByRole("button", { name: /Jump to the latest caption|New caption/ });
  const open = () => {
    const view = captionBox(first);
    const show = (utterances) => view.rerender(<CaptionStream utterances={utterances} {...props} workspace />);
    show(first);
    return { ...view, show, caption: view.container.querySelector(".conv-caption") };
  };

  it("a scroll that comes with a change of the layout puts the newest caption back in sight", () => {
    const { box, show, caption } = open();
    // A notice shrinks and moves the box; the browser scrolls it, before any observer has run.
    place(box, 180, 90);
    Object.defineProperty(box, "clientHeight", { configurable: true, value: 90 });
    place(caption, 520, 60);
    box.scrollTop = 40;
    fireEvent.scroll(box);
    expect(box.scrollTop).toBe(900);
    expect(away()).toBeNull();
    // The next words are followed.
    box.scrollTop = 800;
    show(next);
    expect(box.scrollTop).toBe(900);
    expect(away()).toBeNull();
  });

  it("14 px of the box on the screen (keyboard open, \"Speaking out loud\" shown): its own scroll does not end the following", () => {
    // Measured on an Android emulator, 628 px high: the box is y 212 to 322, the screen begins at 308.
    const viewport = new EventTarget();
    viewport.height = 320;
    viewport.offsetTop = 253;
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
    try {
      const { box, show, caption, container } = open();
      place(box, 212, 110);
      Object.defineProperty(box, "clientHeight", { configurable: true, value: 110 });
      Object.defineProperty(box, "scrollHeight", { configurable: true, get: () => 183 });
      // The caption stands where the spacer before it and the scrolling put it.
      const start = container.querySelector(".conv-captions-start");
      caption.getBoundingClientRect = () => rect(221 + (parseInt(start.style.height, 10) || 0) - box.scrollTop, 71);
      Object.defineProperty(caption, "offsetHeight", { configurable: true, value: 71 });
      box.scrollTop = 0;
      viewport.offsetTop = 308;
      act(() => viewport.dispatchEvent(new Event("scroll")));
      expect(start.style.height).toBe("96px");
      expect(box.scrollTop).toBe(1); // the caption's top is 8 px below the top of the strip: 316
      fireEvent.scroll(box);
      expect(away()).toBeNull();
      // The keyboard closes, and she speaks: followed.
      viewport.offsetTop = 0;
      viewport.height = 628;
      act(() => viewport.dispatchEvent(new Event("resize")));
      box.scrollTop = 0;
      show(next);
      expect(box.scrollTop).toBe(183);
      expect(away()).toBeNull();
    } finally {
      delete window.visualViewport;
    }
  });

  it("the event of its own scroll is never the person's, wherever the caption came to stand", () => {
    const { box, show, caption } = open();
    // A caption taller than the box, begun at its first line: 8 px below the top, not at the end.
    place(box, 260, 200);
    place(caption, 400, 250);
    box.scrollTop = 0;
    show(first);
    expect(box.scrollTop).toBe(132);
    place(caption, 520, 250);
    fireEvent.scroll(box);
    expect(away()).toBeNull();
    // From another place it is somebody's.
    box.scrollTop = 60;
    fireEvent.scroll(box);
    expect(away()).toBeInTheDocument();
  });

  it("somebody who scrolls back to the newest caption in such a strip follows it again", () => {
    const viewport = new EventTarget();
    viewport.height = 320;
    viewport.offsetTop = 308;
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
    try {
      const { box, caption } = open();
      place(box, 212, 110);
      Object.defineProperty(box, "clientHeight", { configurable: true, value: 110 });
      place(caption, 520, 71);
      fireEvent.touchMove(box);
      box.scrollTop = 40;
      fireEvent.scroll(box);
      expect(away()).toBeInTheDocument();
      place(caption, 316, 71);
      box.scrollTop = 300;
      fireEvent.scroll(box);
      expect(away()).toBeNull();
    } finally {
      delete window.visualViewport;
    }
  });

  it("a scroll with no finger and no change of the layout is somebody's (a screen reader), and is respected", () => {
    const { box, show, caption } = open();
    place(caption, 520, 60);
    box.scrollTop = 40;
    fireEvent.scroll(box);
    expect(box.scrollTop).toBe(40);
    expect(away()).toBeInTheDocument();
    show(next);
    expect(box.scrollTop).toBe(40);
  });

  it.each([["a finger", "touchMove"], ["a wheel", "wheel"], ["a key", "keyDown"], ["the scroll bar", "mouseDown"]])(
    "%s scrolls up while the layout changes: respected",
    (_, how) => {
      const { box, caption } = open();
      place(box, 180, 200);
      place(caption, 520, 60);
      fireEvent[how](box);
      box.scrollTop = 40;
      fireEvent.scroll(box);
      expect(box.scrollTop).toBe(40);
      expect(away()).toBeInTheDocument();
    }
  );

  it("a box that is moved and keeps its size: the newest caption is brought back at the next change of the page", () => {
    const { box, show } = open();
    place(box, 260, 200);
    box.scrollTop = 700;
    show(first);
    expect(box.scrollTop).toBe(900);
    // Nothing moved: nothing is scrolled.
    box.scrollTop = 700;
    show(first);
    expect(box.scrollTop).toBe(700);
  });

  it("somebody who reads further up stays there when the box is moved", () => {
    const { box, show, caption } = open();
    place(caption, 520, 60);
    box.scrollTop = 40;
    fireEvent.scroll(box);
    place(box, 260, 200);
    show(first);
    fireEvent.scroll(box);
    expect(box.scrollTop).toBe(40);
    expect(away()).toBeInTheDocument();
  });
});

describe("with the on-screen keyboard open, the newest caption sits above it (W-4)", () => {
  let viewport;
  beforeEach(() => {
    viewport = new EventTarget();
    viewport.height = 668;
    viewport.offsetTop = 0;
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
  });
  afterEach(() => {
    delete window.visualViewport;
  });

  it("keeps the hidden bottom of the box free and follows the keyboard opening and closing", () => {
    const first = [said(1, "Where is the lift?")];
    const { box, container, rerender } = captionBox(first);
    const end = container.querySelector(".conv-captions-end");
    // The keyboard covers everything below y 250: the bottom 50 px of the box.
    viewport.height = 250;
    act(() => viewport.dispatchEvent(new Event("resize")));
    expect(end.style.height).toBe("50px");
    expect(box.scrollTop).toBe(900);

    rerender(<CaptionStream utterances={[...first, said(2, "On the left, after the cafe.")]} {...props} />);
    expect(end.style.height).toBe("50px");
    expect(box.scrollTop).toBe(900);

    viewport.height = 668;
    act(() => viewport.dispatchEvent(new Event("resize")));
    expect(end.style.height).toBe("0px");
  });

  it("brings the first captions down when the browser moved the top of the box off the screen", () => {
    const first = [said(1, "Good morning.")];
    const { box, container, rerender } = captionBox(first);
    const start = container.querySelector(".conv-captions-start");
    // Seen: y 180 to 668. The box is y 100 to 300, so its first 80 px are above the screen.
    viewport.offsetTop = 180;
    act(() => viewport.dispatchEvent(new Event("scroll")));
    expect(start.style.height).toBe("80px");
    rerender(<CaptionStream utterances={[...first, said(2, "Please sit down.")]} {...props} />);
    expect(start.style.height).toBe("80px");
    viewport.offsetTop = 0;
    act(() => viewport.dispatchEvent(new Event("scroll")));
    expect(start.style.height).toBe("0px");

    // Somebody who reads further up is left alone: the words do not move under their eyes.
    const captions = container.querySelectorAll(".conv-caption");
    place(captions[captions.length - 1], 520, 60);
    box.scrollTop = 40;
    fireEvent.scroll(box);
    viewport.offsetTop = 180;
    act(() => viewport.dispatchEvent(new Event("scroll")));
    expect(start.style.height).toBe("0px");
  });

  it("starts a caption taller than the part on the screen at its first line", () => {
    const first = [said(1, "Where is the lift?")];
    const { box, container, rerender } = captionBox(first);
    viewport.height = 250; // shown: y 100 to 250, 150 px
    rerender(<CaptionStream utterances={[...first, said(2, "Your table is ready now, please follow me to the back of the room.")]} {...props} />);
    const captions = container.querySelectorAll(".conv-caption");
    place(captions[captions.length - 1], 380, 200);
    box.scrollTop = 0;
    act(() => viewport.dispatchEvent(new Event("resize")));
    // Its top moves to 8 px below the top of the shown part: 380 - 100 - 8.
    expect(box.scrollTop).toBe(272);
  });
});

function withScreen(kind) {
  const original = window.matchMedia;
  window.matchMedia = (query) => ({
    matches: kind === "landscape" ? query === LANDSCAPE_QUERY || query === COMPACT_QUERY : kind === "portrait" && query === COMPACT_QUERY,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
  return () => {
    window.matchMedia = original;
  };
}

describe("on a phone the typing box is next to the captions, in the page as on the screen (W-4)", () => {
  const suggestions = { draftId: "d1", items: [{ text: "Thank you, that helps." }] };
  const trayProps = { onSpeak: vi.fn(), onReject: vi.fn(), onTyping: vi.fn(), onRequestSuggestions: vi.fn(), llmAvailable: true, suggestions };
  const after = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  let restoreScreen = () => {};
  afterEach(() => {
    restoreScreen();
    sessionStorage.clear();
  });

  it("upright: typing box first, then Speak, then the suggestions", () => {
    restoreScreen = withScreen("portrait");
    render(<ComposeTray {...trayProps} />);
    const typing = screen.getByRole("textbox", { name: "Type what you want to say" });
    const speak = screen.getByRole("button", { name: /Speak/ });
    const chips = screen.getByRole("group", { name: "Suggested replies" });
    expect(after(typing, speak)).toBe(true);
    expect(after(speak, chips)).toBe(true);

  });

  it("on its side: suggestions, then the buttons, and the typing box last", () => {
    restoreScreen = withScreen("landscape");
    render(<ComposeTray {...trayProps} />);
    const typing = screen.getByRole("textbox", { name: "Type what you want to say" });
    const speak = screen.getByRole("button", { name: /Speak/ });
    const chips = screen.getByRole("group", { name: "Suggested replies" });
    expect(after(chips, speak)).toBe(true);
    expect(after(speak, typing)).toBe(true);
  });

  it("wider screens keep the reviewed order", () => {
    render(<ComposeTray {...trayProps} />);
    const typing = screen.getByRole("textbox", { name: "Type what you want to say" });
    const speak = screen.getByRole("button", { name: /Speak/ });
    const chips = screen.getByRole("group", { name: "Suggested replies" });
    expect(after(chips, typing)).toBe(true);
    expect(after(typing, speak)).toBe(true);
  });
});

describe("the interpreter notice on an upright phone", () => {
  let restoreWs;
  let restoreScreen = () => {};
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetPreferencesForTests();
    restoreWs = installFakeWebSocket();
  });
  afterEach(() => {
    restoreWs();
    restoreScreen();
  });

  function open() {
    const view = renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} />, {
      preloadedState: { flags: flagsState({ conversation_v2: true }) },
    });
    const ws = FakeWebSocket.instances[0];
    act(() => ws.serverOpen());
    act(() =>
      ws.serverSend({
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
          llm_available: true,
          participants: [{ participant_id: "me", role: "primary", display_name: "Me", online: true }],
        },
      })
    );
    return view;
  }

  it("on a phone on its side, the microphone switch heads the right-hand column, before the typing box", () => {
    restoreScreen = withScreen("landscape");
    const { container } = open();
    const dock = container.querySelector(".conv-dock");
    const listen = screen.getByRole("switch", { name: "Listen to speech" });
    const typing = screen.getByRole("textbox", { name: "Type what you want to say" });
    expect(dock.contains(listen)).toBe(true);
    expect(container.querySelector(".conv-main").contains(listen)).toBe(false);
    expect(after(container.querySelector(".conv-captions"), listen)).toBe(true);
    expect(after(listen, typing)).toBe(true);
  });

  it("upright, the microphone switch stays under the captions", () => {
    restoreScreen = withScreen("portrait");
    const { container } = open();
    const listen = screen.getByRole("switch", { name: "Listen to speech" });
    expect(container.querySelector(".conv-main").contains(listen)).toBe(true);
  });

  it("comes after the typing box, so the newest caption is right above the typing box", () => {
    restoreScreen = withScreen("portrait");
    const { container } = renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} />, {
      preloadedState: { flags: flagsState({ conversation_v2: true }) },
    });
    const ws = FakeWebSocket.instances[0];
    act(() => ws.serverOpen());
    act(() =>
      ws.serverSend({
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
          llm_available: true,
          participants: [{ participant_id: "me", role: "primary", display_name: "Me", online: true }],
        },
      })
    );
    const captions = container.querySelector(".conv-captions");
    const typing = screen.getByRole("textbox", { name: "Type what you want to say" });
    const notice = container.querySelector(".conv-interpreter, .conv-interpreter-line");
    expect(after(captions, typing)).toBe(true);
    expect(after(typing, notice)).toBe(true);
    // "Ask for an interpreter" still fills the typing box.
    fireEvent.click(screen.getByRole("button", { name: "Ask for an interpreter" }));
    expect(typing.value).toMatch(/interpreter/);
  });

  function after(a, b) {
    return Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  }
});
