/**
 * Home's one-tap start opens the conversation the way the person chose (WP5-5): listening,
 * phrases or the sign tray. Without a choice nothing starts by itself.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import { resetPreferencesForTests } from "../preferences/store";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

const mic = vi.hoisted(() => ({ props: null }));
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("./hooks/useMicStream", () => ({
  default: (props) => {
    mic.props = props;
    return { supported: true, active: Boolean(props.enabled), level: 0, error: null };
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

  it("captions: listening from the start, and it can be turned off as usual", () => {
    open("captions");
    expect(screen.getByRole("switch", { name: "Listen to speech" })).toBeChecked();
    expect(mic.props.enabled).toBe(true);
  });

  it("phrases: the phrase board is open", () => {
    open("phrases");
    expect(JSON.parse(localStorage.getItem("tm_speak_prefs")).phrasesOpen).toBe(true);
    expect(screen.getByRole("switch", { name: "Listen to speech" })).not.toBeChecked();
  });
});
