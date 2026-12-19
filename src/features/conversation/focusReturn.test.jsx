/**
 * W-5: a button that removes itself must hand keyboard focus on, never leave it on the page body.
 * Reviewer (REVIEW-WP45): "Hide" and "Suggestions (n)" remove themselves when activated and focus
 * falls to BODY; the R-2 "Start listening" button does the same after Enter.
 *
 * jsdom moves focus like a browser for .focus(); whether a screen reader announces the new place
 * is not checked here.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import ComposeTray from "./components/ComposeTray";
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

const suggestions = { draftId: "d1", items: [{ text: "Thank you, that helps." }, { text: "Could you show me on the map?" }] };
const trayProps = () => ({
  onSpeak: vi.fn(),
  onReject: vi.fn(),
  onTyping: vi.fn(),
  onRequestSuggestions: vi.fn(),
  llmAvailable: true,
  suggestions,
});

/** Keyboard activation: focus the button, then the click a browser sends for Enter or Space. */
function press(button) {
  button.focus();
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
}

describe("suggestions: Hide and Suggestions (n) hand focus to each other (W-5)", () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => sessionStorage.clear());

  it("Hide -> 'Suggestions (2)' has focus", () => {
    render(<ComposeTray {...trayProps()} />);
    press(screen.getByRole("button", { name: "Hide suggestions" }));
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Suggestions (2)" }));
  });

  it("'Suggestions (2)' -> Hide has focus, first in the row, so the replies come next", () => {
    render(<ComposeTray {...trayProps()} />);
    press(screen.getByRole("button", { name: "Hide suggestions" }));
    press(screen.getByRole("button", { name: "Suggestions (2)" }));
    const hide = screen.getByRole("button", { name: "Hide suggestions" });
    expect(document.activeElement).toBe(hide);
    const row = screen.getByRole("group", { name: "Suggested replies" });
    expect(row.querySelector("button")).toBe(hide);
  });

  it("the same at phone size (typing box first)", () => {
    const original = window.matchMedia;
    window.matchMedia = (query) => ({
      matches: /max-width: 767px/.test(query) && !/orientation: landscape/.test(query),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    });
    try {
      render(<ComposeTray {...trayProps()} />);
      press(screen.getByRole("button", { name: "Hide suggestions" }));
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Suggestions (2)" }));
      press(screen.getByRole("button", { name: "Suggestions (2)" }));
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Hide suggestions" }));
    } finally {
      window.matchMedia = original;
    }
  });

  it("'Not these' -> the typing box, and focus stays there when the row goes", () => {
    const props = trayProps();
    const { rerender } = render(<ComposeTray {...props} />);
    press(screen.getByRole("button", { name: "Not these" }));
    expect(props.onReject).toHaveBeenCalledTimes(2);
    const box = screen.getByRole("textbox", { name: "Type what you want to say" });
    expect(document.activeElement).toBe(box);
    rerender(<ComposeTray {...props} suggestions={null} />);
    expect(screen.queryByRole("group", { name: "Suggested replies" })).toBeNull();
    expect(document.activeElement).toBe(box);
  });

  it("a later render does not pull focus back after the person moved on", () => {
    const props = trayProps();
    const { rerender } = render(
      <>
        <ComposeTray {...props} />
        <button type="button">elsewhere</button>
      </>
    );
    press(screen.getByRole("button", { name: "Hide suggestions" }));
    const elsewhere = screen.getByRole("button", { name: "elsewhere" });
    elsewhere.focus();
    rerender(
      <>
        <ComposeTray {...props} disabled />
        <button type="button">elsewhere</button>
      </>
    );
    expect(document.activeElement).toBe(elsewhere);
  });
});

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
    asr_provider: "kyutai",
    asr_server_side: true,
    tts_provider: "browser",
    llm_available: false,
    participants: [{ participant_id: "me", role: "primary", display_name: "Me", online: true }],
  },
};

describe("Start listening hands focus to the listen switch (W-5)", () => {
  let restore;
  beforeEach(() => {
    localStorage.clear();
    resetPreferencesForTests();
    restore = installFakeWebSocket();
  });
  afterEach(() => {
    restore();
    localStorage.clear();
  });

  it("after Start listening, focus is on the switch that now says listening", () => {
    renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} startWith="captions" />, {
      preloadedState: { flags: flagsState({ conversation_v2: true }) },
    });
    const ws = FakeWebSocket.instances[0];
    act(() => ws.serverOpen());
    act(() => ws.serverSend(hello));
    press(screen.getByRole("button", { name: "Start listening" }));
    expect(screen.queryByRole("button", { name: "Start listening" })).toBeNull();
    const toggle = screen.getByRole("switch", { name: "Listen to speech" });
    expect(toggle).toBeChecked();
    expect(document.activeElement).toBe(toggle);
  });
});
