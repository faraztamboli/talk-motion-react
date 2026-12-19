/**
 * Home's one-tap start opens the conversation the way the person chose (WP5-5): captions,
 * phrases or the sign tray. The microphone never starts by itself (R-2, D-27): with captions the
 * conversation opens ready, and listening starts only from the person's own tap.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import { resetPreferencesForTests } from "../preferences/store";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

const mic = vi.hoisted(() => ({ props: null, error: null }));
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("./hooks/useMicStream", () => ({
  default: (props) => {
    mic.props = props;
    return { supported: true, active: Boolean(props.enabled), level: 0, error: mic.error };
  },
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
    asr_provider: "kyutai",
    asr_server_side: true,
    tts_provider: "browser",
    llm_available: false,
    participants: [{ participant_id: "me", role: "primary", display_name: "Me", online: true }],
  },
};

function open(startWith) {
  renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} startWith={startWith} />, {
    preloadedState: { flags: flagsState({ conversation_v2: true }) },
  });
  const ws = FakeWebSocket.instances[0];
  act(() => ws.serverOpen());
  act(() => ws.serverSend(hello));
}

describe("what a conversation opens with", () => {
  let restore;
  beforeEach(() => {
    localStorage.clear();
    resetPreferencesForTests();
    mic.props = null;
    mic.error = null;
    restore = installFakeWebSocket();
  });
  afterEach(() => {
    restore();
    localStorage.clear();
  });

  it("nothing chosen: not listening until the person turns it on", () => {
    open(null);
    expect(screen.getByRole("switch", { name: "Listen to speech" })).not.toBeChecked();
    expect(mic.props.enabled).toBe(false);
  });

  it("captions: opens ready, but the microphone starts only from the person's tap (R-2)", () => {
    open("captions");
    expect(mic.props.enabled).toBe(false);
    expect(screen.getByRole("switch", { name: "Listen to speech" })).not.toBeChecked();
    const startButton = screen.getByRole("button", { name: "Start listening" });
    expect(document.activeElement).toBe(startButton);
    expect(screen.getByText(/The microphone starts only when you tap/)).toBeTruthy();
    fireEvent.click(startButton);
    expect(mic.props.enabled).toBe(true);
    expect(screen.getByRole("switch", { name: "Listen to speech" })).toBeChecked();
    expect(screen.queryByRole("button", { name: "Start listening" })).toBeNull();
  });

  it("a refused microphone is not shown as listening (R-2)", () => {
    open(null);
    fireEvent.click(screen.getByRole("switch", { name: "Listen to speech" }));
    expect(mic.props.enabled).toBe(true);
    // The browser refuses; the next render sees it.
    mic.error = "mic_denied";
    act(() => FakeWebSocket.instances[0].serverSend(hello));
    expect(screen.getByText(/Microphone access was blocked/)).toBeTruthy();
    expect(mic.props.enabled).toBe(false);
    expect(screen.getByRole("switch", { name: "Listen to speech" })).not.toBeChecked();
    expect(screen.queryByText("Listening to speech on this device")).toBeNull();
  });

  it("phrases: the phrase board is open", () => {
    open("phrases");
    expect(JSON.parse(localStorage.getItem("tm_speak_prefs")).phrasesOpen).toBe(true);
    expect(screen.getByRole("switch", { name: "Listen to speech" })).not.toBeChecked();
  });
});
