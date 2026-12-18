import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import reducer from "./state/conversationV2Slice";
import ConversationView from "./components/ConversationView";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

const mic = vi.hoisted(() => ({ props: null }));
const browserAsr = vi.hoisted(() => ({ props: null }));
const tts = vi.hoisted(() => ({ props: null }));

vi.mock("./hooks/useMicStream", () => ({
  default: (props) => {
    mic.props = props;
    return { supported: true, active: Boolean(props.enabled), level: 0.3, error: null };
  },
  micStreamSupported: () => true,
}));
vi.mock("./hooks/useBrowserASR", () => ({
  default: (props) => {
    browserAsr.props = props;
    return { supported: true, listening: Boolean(props.enabled), error: null };
  },
  browserASRSupported: () => true,
}));
vi.mock("./hooks/useTTSPlayer", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    default: (props) => {
      tts.props = props;
      return { begin() {}, end() {}, speakText() {}, chunk() {}, unlock() {} };
    },
  };
});
vi.mock("./api", () => ({
  listUtterances: () => Promise.resolve({ items: [] }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({}),
  transcriptToText: () => "",
}));

const env = (type, payload) => ({ id: "x", type, conversation_id: "c1", payload });

function helloAck({ asrServerSide, mode = "same_device" }) {
  return env("hello.ack", {
    participant_id: "me",
    role: "partner",
    display_name: "Pharmacist",
    is_owner: true,
    conversation: { mode, settings: {}, spoken_language: "en" },
    asr_provider: asrServerSide ? "kyutai" : "browser",
    asr_server_side: asrServerSide,
    tts_provider: "browser",
    llm_available: false,
    participants: [{ participant_id: "me", role: "partner", display_name: "Pharmacist", online: true }],
  });
}

function renderView() {
  const store = configureStore({ reducer: { conversationV2: reducer } });
  render(
    <Provider store={store}>
      <MemoryRouter>
        <ConversationView conversationId="c1" getToken={() => "tok"} />
      </MemoryRouter>
    </Provider>
  );
  const ws = FakeWebSocket.instances[0];
  act(() => ws.serverOpen());
  return ws;
}

const captions = (ws) => ws.sentJson().filter((m) => m.type === "caption.external");
const wait = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));

/**
 * TalkMotion must not hear its own voice as the other person (AUDIO-INV-04), and nothing
 * without words becomes a sentence (AUDIO-INV-02). See AUDIO_INTENT_AUDIT.md.
 */
describe("self-speech guard", () => {
  let restore;
  beforeEach(() => {
    restore = installFakeWebSocket();
    mic.props = browserAsr.props = tts.props = null;
  });
  afterEach(() => restore());

  it("pauses the browser recognizer while this device speaks, and says so", async () => {
    const ws = renderView();
    act(() => ws.serverSend(helloAck({ asrServerSide: false })));
    fireEvent.click(screen.getByRole("switch", { name: "Listen to speech" }));
    expect(browserAsr.props.enabled).toBe(true);

    act(() => tts.props.onStart({ utterance_id: 1, text: "I am allergic to penicillin" }));
    expect(browserAsr.props.enabled).toBe(false);
    expect(screen.getByText("Listening paused while this device speaks")).toBeTruthy();
    // A late result from the recognizer that heard the speaker is not sent.
    act(() => browserAsr.props.onFinal("I am allergic to penicillin", 0.9));
    act(() => browserAsr.props.onPartial("I am allergic"));
    expect(captions(ws)).toHaveLength(0);

    act(() => tts.props.onEnd());
    expect(browserAsr.props.enabled).toBe(false); // echo tail
    await wait(800);
    expect(browserAsr.props.enabled).toBe(true);
    act(() => browserAsr.props.onFinal("Thank you", 0.8));
    expect(captions(ws).map((m) => m.payload.text)).toEqual(["Thank you"]);
  });

  it("does not stream microphone audio to the server while this device speaks", () => {
    const ws = renderView();
    act(() => ws.serverSend(helloAck({ asrServerSide: true })));
    fireEvent.click(screen.getByRole("switch", { name: "Listen to speech" }));
    act(() => ws.serverSend(env("audio.ready", { provider: "kyutai" })));
    const binary = () => ws.sent.filter((d) => typeof d !== "string").length;
    act(() => mic.props.onFrame(new ArrayBuffer(640)));
    const before = binary();
    expect(before).toBe(1);
    act(() => tts.props.onStart({ utterance_id: 2, text: "Yes" }));
    act(() => mic.props.onFrame(new ArrayBuffer(640)));
    expect(binary()).toBe(before);
  });

  it("never sends a 'sentence' with no words in it", () => {
    const ws = renderView();
    act(() => ws.serverSend(helloAck({ asrServerSide: false })));
    fireEvent.click(screen.getByRole("switch", { name: "Listen to speech" }));
    act(() => browserAsr.props.onFinal("…", 0.2));
    act(() => browserAsr.props.onFinal("♪ ♪", 0.1));
    expect(captions(ws)).toHaveLength(0);
  });
});
