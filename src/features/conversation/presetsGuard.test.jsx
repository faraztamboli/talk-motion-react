/**
 * The one place a conversation sends words to be spoken (Deaf-first WP12, TM-INV-001): in a
 * situation where nothing is spoken by itself (health care), words that arrive marked as spoken
 * without a tap are not sent. They go to the typing box, where the person decides.
 *
 * The real sign tray never offers such words there (presets.test.jsx). Here the tray is replaced
 * by one that does, so the conversation's own guard is what is tested.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import reducer from "./state/conversationV2Slice";
import ConversationView from "./components/ConversationView";
import { resetPreferencesForTests } from "../preferences/store";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

const tray = vi.hoisted(() => ({ props: null, saidByDevice: [] }));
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
  default: () => ({
    begin() {},
    end() {},
    speakText() {},
    chunk() {},
    unlock() {},
    sayOnDevice(text, onResult) {
      tray.saidByDevice.push(text);
      onResult?.(true);
    },
  }),
}));
vi.mock("./api", () => ({
  listUtterances: () => Promise.resolve({ items: [] }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({}),
  transcriptToText: () => "",
}));
// A tray that does what the real one must not: it hands over words as "spoken by itself".
vi.mock("../signInput/SignDraftTray", () => ({
  default: (props) => {
    tray.props = props;
    const draft = { text: "water please", draftId: "d1", modality: "sign", modelVersion: "legacy:7", confidence: 0.99, shownAt: 1 };
    return (
      <section aria-label="Sign to speak">
        <button onClick={() => props.onSpeak({ text: "water please", draft: { ...draft, autoSpoken: true } })}>by itself</button>
        <button onClick={() => props.onSpeak({ text: "water please", draft })}>with a tap</button>
      </section>
    );
  },
}));

const hello = {
  id: "x",
  type: "hello.ack",
  conversation_id: "c1",
  payload: {
    participant_id: "me",
    role: "primary",
    display_name: "Dana",
    is_owner: true,
    conversation: { settings: {}, spoken_language: "en" },
    asr_provider: "browser",
    asr_server_side: false,
    tts_provider: "browser",
    llm_available: false,
    participants: [{ participant_id: "me", role: "primary", display_name: "Dana", online: true }],
  },
};

async function open(situation, flags = { sign_input: true, situation_presets: true }) {
  const store = configureStore({
    reducer: { conversationV2: reducer, flags: () => ({ values: flags }), login: () => ({ isLoggedIn: true }) },
  });
  render(
    <Provider store={store}>
      <MemoryRouter>
        <ConversationView conversationId="c1" getToken={() => "tok"} situation={situation} />
      </MemoryRouter>
    </Provider>
  );
  const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  act(() => ws.serverOpen());
  act(() => ws.serverSend(hello));
  fireEvent.click(screen.getByRole("button", { name: "Sign" }));
  await screen.findByRole("region", { name: "Sign to speak" }, { timeout: 5000 });
  return ws;
}
const spoken = (ws) => ws.sentJson().filter((m) => m.type === "speak.confirm").map((m) => m.payload);

describe("words that arrive without a tap", () => {
  let restore;
  beforeEach(() => {
    localStorage.clear();
    resetPreferencesForTests();
    tray.props = null;
    tray.saidByDevice = [];
    restore = installFakeWebSocket();
  });
  afterEach(() => {
    restore();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("health care: they are not spoken; they are put in the typing box, and Speak there says them as a tap", async () => {
    const ws = await open("healthcare");
    expect(tray.props.noAutoSpeak).toBe("Health care");
    fireEvent.click(screen.getByRole("button", { name: "by itself" }));
    expect(spoken(ws)).toHaveLength(0);
    const box = screen.getByRole("textbox");
    expect(box.value).toBe("water please");
    fireEvent.click(screen.getByRole("button", { name: /^Speak/ }));
    expect(spoken(ws)).toHaveLength(1);
    expect(spoken(ws)[0]).toMatchObject({ text: "water please" });
    expect(spoken(ws)[0].auto_spoken).toBeUndefined();
  });

  it("health care: a tap in the tray speaks as always", async () => {
    const ws = await open("healthcare");
    fireEvent.click(screen.getByRole("button", { name: "with a tap" }));
    expect(spoken(ws)).toHaveLength(1);
    expect(spoken(ws)[0].auto_spoken).toBeUndefined();
  });

  it("health care with the flag off or not known yet: still not spoken (R57-W1)", async () => {
    const ws = await open("healthcare", { sign_input: true });
    expect(tray.props.noAutoSpeak).toBe("Health care");
    fireEvent.click(screen.getByRole("button", { name: "by itself" }));
    expect(spoken(ws)).toHaveLength(0);
    expect(screen.getByRole("textbox").value).toBe("water please");
  });

  // Deaf-first WP15 (flag offline_mode): while the connection is gone, Speak uses the device's
  // own voice. Words that arrive without a tap are not said by the device by itself either.
  it("connection gone, with a voice on the device: they are not said by the device; a tap is", async () => {
    vi.stubGlobal("speechSynthesis", { getVoices: () => [{ localService: true, lang: "en-US", default: true }], speak: vi.fn(), cancel: vi.fn(), speaking: false });
    vi.stubGlobal("SpeechSynthesisUtterance", function Utterance(text) {
      this.text = text;
    });
    const ws = await open(null, { sign_input: true, offline_mode: true });
    act(() => ws.serverClose(1006));
    fireEvent.click(screen.getByRole("button", { name: "by itself" }));
    expect(tray.saidByDevice).toEqual([]);
    expect(spoken(ws)).toHaveLength(0);
    expect(screen.getByRole("textbox").value).toBe("water please");
    // the person's own tap says them, on the device, and nothing is sent
    fireEvent.click(screen.getByRole("button", { name: "with a tap" }));
    expect(tray.saidByDevice).toEqual(["water please"]);
    expect(FakeWebSocket.instances.flatMap((w) => spoken(w))).toHaveLength(0);
  });

  it("no situation, or another situation with or without the flag: the conversation is as it was", async () => {
    for (const [situation, flags] of [
      [null, undefined],
      ["work", undefined],
      ["work", { sign_input: true }],
    ]) {
      const ws = await open(situation, flags);
      expect(tray.props.noAutoSpeak).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "by itself" }));
      expect(spoken(ws)).toHaveLength(1);
      expect(spoken(ws)[0]).toMatchObject({ text: "water please", auto_spoken: true });
      document.body.innerHTML = "";
    }
  });
});
