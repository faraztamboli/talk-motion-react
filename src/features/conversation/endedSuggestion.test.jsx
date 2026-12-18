/**
 * The end of a conversation is the natural moment for the "save your phrases" tip (WP4-R4):
 * shown to the signed-in person, never to a guest who joined by code.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import { resetPreferencesForTests } from "../preferences/store";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("./hooks/useMicStream", () => ({
  default: () => ({ supported: true, active: false, level: 0, error: null }),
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

const env = (type, payload) => ({ id: "x", type, conversation_id: "c1", payload });
const hello = env("hello.ack", {
  participant_id: "me",
  role: "primary",
  display_name: "Me",
  is_owner: true,
  conversation: { settings: {}, spoken_language: "en" },
  asr_provider: "browser",
  asr_server_side: false,
  tts_provider: "browser",
  llm_available: false,
  participants: [{ participant_id: "me", role: "primary", display_name: "Me", online: true }],
});

function endConversationAs({ guest }) {
  renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} guest={guest} />, {
    preloadedState: { flags: flagsState({ destinations: true, conversation_v2: true }) },
  });
  const ws = FakeWebSocket.instances[0];
  act(() => ws.serverOpen());
  act(() => ws.serverSend(hello));
  act(() => ws.serverSend(env("conversation.ended", {})));
  expect(screen.getByText("This conversation has ended")).toBeTruthy();
}

describe("the ended conversation screen", () => {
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

  it("offers the saved-phrases tip to the signed-in person", () => {
    endConversationAs({ guest: false });
    expect(screen.getByRole("complementary", { name: "Save the phrases you say often" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open my saved phrases" })).toHaveAttribute("href", "/conversation/speaking");
  });

  it("does not offer it to a guest, who has no saved phrases", () => {
    endConversationAs({ guest: true });
    expect(screen.queryByRole("complementary")).toBeNull();
  });
});
