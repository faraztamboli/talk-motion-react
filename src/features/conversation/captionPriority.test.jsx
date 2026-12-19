/**
 * The newest caption comes first on a small phone (WP4/WP5 review: A-6b and R-LAYOUT, P1).
 * What jsdom can check: the display options fold behind "Options", the interpreter notice sits
 * below the captions, suggestions can be hidden and brought back without losing anything, and
 * new captions scroll only the caption box, never the page. How much a person can actually read
 * on a phone is measured in a real browser: node e2e/layout/run.mjs captions.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import CaptionStream from "./components/CaptionStream";
import ComposeTray, { SUGGESTIONS_HIDDEN_KEY } from "./components/ComposeTray";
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

const hello = {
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
};

function openConversation() {
  const view = renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} />, {
    preloadedState: { flags: flagsState({ conversation_v2: true }) },
  });
  const ws = FakeWebSocket.instances[0];
  act(() => ws.serverOpen());
  act(() => ws.serverSend(hello));
  return view;
}

describe("the newest caption comes first on a small phone", () => {
  let restore;
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetPreferencesForTests();
    restore = installFakeWebSocket();
  });
  afterEach(() => {
    restore();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("folds the display options behind one Options button; End stays out", () => {
    const { container } = openConversation();
    const toggle = screen.getByRole("button", { name: "Options" });
    const options = container.querySelector("#conv-options");
    expect(toggle.getAttribute("aria-controls")).toBe("conv-options");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(options.getAttribute("data-open")).toBe("false");
    // What the panel holds: their words, caption size, report, add a phone. Not End.
    expect(options.querySelector(".conv-their-words")).toBeTruthy();
    expect(options.textContent).toMatch(/Report a problem/);
    expect(options.textContent).toMatch(/Add a phone/);
    expect(options.textContent).not.toMatch(/^End$|\bEnd\b/);
    expect(screen.getByRole("button", { name: /End/ })).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(options.getAttribute("data-open")).toBe("true");
  });

  it("puts the interpreter notice below the captions, above the typing box", () => {
    const { container } = openConversation();
    const captions = container.querySelector(".conv-captions");
    const notice = container.querySelector(".conv-interpreter, .conv-interpreter-line");
    const typing = screen.getByRole("textbox", { name: "Type what you want to say" });
    expect(notice).toBeTruthy();
    expect(captions.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(notice.compareDocumentPosition(typing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("new captions scroll the caption box, not the page", () => {
  it("never calls scrollIntoView, which also scrolled the page and moved the typing box away", () => {
    const spy = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = spy;
    try {
      const props = { partials: {}, participants: { pat: { displayName: "Pat" } }, meId: "me" };
      const { container, rerender } = render(<CaptionStream utterances={[]} {...props} />);
      const box = container.querySelector(".conv-captions");
      Object.defineProperty(box, "scrollHeight", { configurable: true, value: 900 });
      rerender(<CaptionStream utterances={[{ id: 1, participant_id: "pat", source: "speech", text: "Where is the lift?" }]} {...props} />);
      expect(spy).not.toHaveBeenCalled();
      expect(box.scrollTop).toBe(900);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});

describe("suggested replies can be hidden without losing anything", () => {
  const suggestions = { draftId: "d1", items: [{ text: "Thank you, that helps." }, { text: "Could you show me on the map?" }] };
  beforeEach(() => sessionStorage.clear());
  afterEach(() => sessionStorage.clear());

  function tray(extra = {}) {
    const props = { onSpeak: vi.fn(), onReject: vi.fn(), onTyping: vi.fn(), onRequestSuggestions: vi.fn(), llmAvailable: true, suggestions, ...extra };
    return { props, ...render(<ComposeTray {...props} />) };
  }

  it("Hide folds the row away; the typed text stays and nothing is reported as rejected", () => {
    const { props } = tray();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "I am writing" } });
    const hide = screen.getByRole("button", { name: "Hide suggestions" });
    expect(hide).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(hide);
    expect(screen.queryByRole("group", { name: "Suggested replies" })).toBeNull();
    expect(screen.getByRole("textbox").value).toBe("I am writing");
    expect(props.onReject).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(SUGGESTIONS_HIDDEN_KEY)).toBe("1");
    const show = screen.getByRole("button", { name: "Suggestions (2)" });
    expect(show).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(show);
    expect(screen.getByRole("button", { name: "Thank you, that helps." })).toBeTruthy();
    expect(sessionStorage.getItem(SUGGESTIONS_HIDDEN_KEY)).toBeNull();
  });

  it("stays hidden for this tab, and asking for suggestions shows them again", () => {
    sessionStorage.setItem(SUGGESTIONS_HIDDEN_KEY, "1");
    const { props } = tray();
    expect(screen.queryByRole("group", { name: "Suggested replies" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Suggest replies/ }));
    expect(props.onRequestSuggestions).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("group", { name: "Suggested replies" })).toBeTruthy();
  });
});
