/** Conversation Mode with saved preferences (Deaf-first WP3): caption size and new-message alerts. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import reducer from "./state/conversationV2Slice";
import ConversationView from "./components/ConversationView";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";
import { getPreferences, resetPreferencesForTests, setPreference, setPreferencesEnabled } from "../preferences/store";

vi.mock("./hooks/useMicStream", () => ({
  default: () => ({ supported: true, active: false, level: 0, error: null }),
  micStreamSupported: () => false,
}));
vi.mock("./hooks/useBrowserASR", () => ({
  default: () => ({ supported: true, listening: false, error: null }),
  browserASRSupported: () => true,
}));
vi.mock("./hooks/useTTSPlayer", () => ({
  default: () => ({ begin() {}, end() {}, speakText() {}, chunk() {}, unlock() {} }),
}));
const history = vi.hoisted(() => ({ items: [] }));
vi.mock("./api", () => ({
  listUtterances: () => Promise.resolve({ items: history.items }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [] }),
  shareConversation: () => Promise.resolve({ join_code: "NEWCODE" }),
  getConversation: () => Promise.resolve({ join_code: "ABCD23" }),
  createLesson: () => Promise.resolve({}),
  transcriptToText: () => "",
}));

const env = (type, payload) => ({ id: "x", type, conversation_id: "c1", payload });
const hello = env("hello.ack", {
  participant_id: "me",
  role: "primary",
  display_name: "Ana",
  is_owner: true,
  conversation: { settings: {}, spoken_language: "en" },
  asr_provider: "browser",
  asr_server_side: false,
  tts_provider: "browser",
  llm_available: true,
  participants: [{ participant_id: "them", role: "partner", display_name: "Sam" }],
});
const said = (id, who, text) => env("utterance.final", { id, participant_id: who, text, source: who === "me" ? "typed" : "speech" });

function renderView(flags) {
  const store = configureStore({ reducer: { conversationV2: reducer, flags: () => ({ values: flags }) } });
  render(
    <Provider store={store}>
      <MemoryRouter>
        <ConversationView conversationId="c1" getToken={() => "tok"} />
      </MemoryRouter>
    </Provider>
  );
  const ws = FakeWebSocket.instances[0];
  act(() => ws.serverOpen());
  act(() => ws.serverSend(hello));
  return ws;
}

const root = () => document.querySelector(".conv-root");
const size = () => document.querySelector("[data-text-size]").dataset.textSize;

describe("Conversation Mode with saved preferences", () => {
  let restore;
  let vibrate;
  beforeEach(() => {
    restore = installFakeWebSocket();
    localStorage.clear();
    resetPreferencesForTests();
    setPreferencesEnabled(true);
    vibrate = vi.fn();
    navigator.vibrate = vibrate;
  });
  afterEach(() => {
    restore();
    setPreferencesEnabled(false);
    resetPreferencesForTests();
    localStorage.clear();
    delete navigator.vibrate;
    vi.useRealTimers();
  });

  it("uses the caption size from Accessibility, and a change here is saved there", () => {
    setPreference("accessibility.caption_size", "xl");
    setPreference("accessibility.text_size", "s"); // the page's text size does not change captions
    renderView({ preferences: true });
    expect(size()).toBe("xl");
    fireEvent.click(screen.getByText("A+"));
    expect(getPreferences().accessibility.caption_size).toBe("m");
    expect(getPreferences().accessibility.text_size).toBe("s");
    expect(localStorage.getItem("tm_conv_text_size")).toBeNull();
  });

  it("keeps the screen's own caption size when none was chosen", () => {
    renderView({ preferences: true });
    expect(size()).toBe("m");
  });

  it("highlights and vibrates for a new message from the other person, only when chosen", () => {
    vi.useFakeTimers();
    setPreference("accessibility.visual_alerts", true);
    setPreference("accessibility.vibration", true);
    const ws = renderView({ preferences: true });
    act(() => ws.serverSend(said(1, "me", "Hello")));
    expect(root()).not.toHaveClass("conv-alert"); // my own message
    act(() => ws.serverSend(said(2, "them", "Hi, how can I help?")));
    expect(root()).toHaveClass("conv-alert");
    expect(vibrate).toHaveBeenCalledTimes(1);
    // A setting changing mid-highlight cannot leave it on.
    act(() => setPreference("accessibility.vibration", false));
    act(() => vi.advanceTimersByTime(1300));
    expect(root()).not.toHaveClass("conv-alert");
  });

  it("does not alert by default, nor without the flag", () => {
    const ws = renderView({ preferences: true });
    act(() => ws.serverSend(said(2, "them", "Hi")));
    expect(root()).not.toHaveClass("conv-alert");
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("does not alert for the messages already there when the conversation opens", async () => {
    setPreference("accessibility.visual_alerts", true);
    history.items = [{ id: 1, participant_id: "them", text: "Earlier", source: "speech", is_final: true }];
    renderView({ preferences: true });
    await act(async () => {});
    expect(root()).not.toHaveClass("conv-alert");
    history.items = [];
  });
});
