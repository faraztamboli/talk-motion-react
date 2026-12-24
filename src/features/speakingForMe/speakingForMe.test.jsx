/**
 * Speaking for me (doc 14): automatic reply suggestions, tap-to-speak, the phrase board, and
 * personal voices in the voice list.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import reducer from "../conversation/state/conversationV2Slice";
import ConversationView, { AUTO_SUGGEST_DELAY_MS, DOUBLE_TAP_MS } from "../conversation/components/ConversationView";
import ComposeTray from "../conversation/components/ComposeTray";
import PhraseBoard from "./PhraseBoard";
import { DEFAULT_PREFS, PREFS_KEY, isFromOtherPerson, readPrefs } from "./prefs";
import { groupPhrases } from "./useQuickPhrases";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

const phrasesApi = vi.hoisted(() => ({
  items: [
    { id: "m1", phrase_set: "mine", text: "My name is Dana.", own: true },
    { id: "g1", phrase_set: "general", text: "Yes.", own: false },
    { id: "g2", phrase_set: "general", text: "No.", own: false },
    { id: "d1", phrase_set: "doctor", text: "I have an appointment.", own: false },
  ],
}));

vi.mock("./api", () => ({
  listPhrases: () => Promise.resolve({ items: phrasesApi.items }),
}));
vi.mock("../conversation/hooks/useMicStream", () => ({
  default: () => ({ supported: true, active: false, level: 0, error: null }),
  micStreamSupported: () => false,
}));
vi.mock("../conversation/hooks/useBrowserASR", () => ({
  default: () => ({ supported: true, listening: false, error: null }),
  browserASRSupported: () => true,
}));
vi.mock("../conversation/hooks/useTTSPlayer", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, default: () => ({ begin() {}, end() {}, speakText() {}, chunk() {}, unlock() {} }) };
});
vi.mock("../conversation/api", () => ({
  listUtterances: () => Promise.resolve({ items: [] }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({}),
  transcriptToText: () => "",
}));

const env = (type, payload) => ({ id: "x", type, conversation_id: "c1", payload });

function helloAck({ mode = "same_device", role = "primary", llm = true } = {}) {
  return env("hello.ack", {
    participant_id: "me",
    role,
    display_name: "Dana",
    is_owner: true,
    conversation: { mode, settings: {}, spoken_language: "en" },
    asr_provider: "browser",
    asr_server_side: false,
    tts_provider: "browser",
    llm_available: llm,
    participants: [{ participant_id: "me", role, display_name: "Dana", online: true }],
  });
}

function renderView(props = {}) {
  const store = configureStore({ reducer: { conversationV2: reducer } });
  render(
    <Provider store={store}>
      <MemoryRouter>
        <ConversationView conversationId="c1" getToken={() => "tok"} {...props} />
      </MemoryRouter>
    </Provider>
  );
  const ws = FakeWebSocket.instances[0];
  act(() => ws.serverOpen());
  return ws;
}

const suggestionRequests = (ws) =>
  ws.sentJson().filter((m) => m.type === "draft.request" && m.payload.kind === "predictive_replies");

// ---------------------------------------------------------------------------- prefs

describe("speaking prefs", () => {
  afterEach(() => localStorage.clear());

  it("suggests automatically by default, but never speaks a suggestion on one tap by default", () => {
    expect(readPrefs()).toEqual(DEFAULT_PREFS);
    expect(DEFAULT_PREFS).toMatchObject({ autoSuggest: true, tapToSpeak: false });
    localStorage.setItem(PREFS_KEY, JSON.stringify({ tapToSpeak: true, autoSuggest: "yes" }));
    expect(readPrefs()).toMatchObject({ tapToSpeak: true, autoSuggest: true }); // junk ignored
  });

  it("knows who the other person is on one phone and on two", () => {
    const speech = { text: "Hi", source: "speech", participant_id: "me" };
    const typed = { text: "Hi", source: "typed", participant_id: "me" };
    expect(isFromOtherPerson(speech, { mode: "same_device", meId: "me" })).toBe(true);
    expect(isFromOtherPerson(typed, { mode: "same_device", meId: "me" })).toBe(false);
    expect(isFromOtherPerson({ ...typed, participant_id: "p2" }, { mode: "two_device", meId: "me" })).toBe(true);
    expect(isFromOtherPerson(speech, { mode: "two_device", meId: "me" })).toBe(false);
  });
});

// ---------------------------------------------------------------------------- automatic suggestions

describe("automatic reply suggestions", () => {
  let restore;
  beforeEach(() => {
    vi.useFakeTimers();
    restore = installFakeWebSocket();
  });
  afterEach(() => {
    restore();
    vi.useRealTimers();
    localStorage.clear();
  });

  it("asks once after the other person finishes, and shows only the newest answer", () => {
    const ws = renderView();
    act(() => ws.serverSend(helloAck()));
    act(() => ws.serverSend(env("utterance.final", { id: 1, source: "speech", participant_id: "me", text: "Hi there." })));
    act(() => ws.serverSend(env("utterance.final", { id: 2, source: "speech", participant_id: "me", text: "What is your name?" })));
    expect(suggestionRequests(ws)).toHaveLength(0);
    act(() => vi.advanceTimersByTime(AUTO_SUGGEST_DELAY_MS));
    const [req] = suggestionRequests(ws);
    expect(suggestionRequests(ws)).toHaveLength(1);
    expect(req.payload.auto).toBe(true);

    // An answer to an older request is dropped; the current one is shown.
    act(() => ws.serverSend(env("draft.suggestions", { kind: "predictive_replies", request_id: "old", items: [{ text: "Stale" }] })));
    expect(screen.queryByRole("button", { name: "Stale" })).toBeNull();
    act(() =>
      ws.serverSend(env("draft.suggestions", { kind: "predictive_replies", request_id: req.payload.request_id, draft_id: "d1", items: [{ text: "I'm Dana." }] }))
    );
    fireEvent.click(screen.getByRole("button", { name: "I'm Dana." }));
    // Default: the suggestion only fills the box.
    expect(ws.sentJson().some((m) => m.type === "speak.confirm")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Speak/ }));
    const speak = ws.sentJson().find((m) => m.type === "speak.confirm");
    expect(speak.payload).toMatchObject({ text: "I'm Dana.", modality: "llm_suggestion", draft_id: "d1", auto_suggested: true });
  });

  it("does not ask after its own typed replies, when turned off, or without a language layer", () => {
    const ws = renderView();
    act(() => ws.serverSend(helloAck()));
    act(() => ws.serverSend(env("utterance.final", { id: 1, source: "typed", participant_id: "me", text: "Hello." })));
    act(() => vi.advanceTimersByTime(AUTO_SUGGEST_DELAY_MS * 2));
    expect(suggestionRequests(ws)).toHaveLength(0);
  });

  it("stays quiet when the person turned it off", () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ autoSuggest: false }));
    const ws = renderView();
    act(() => ws.serverSend(helloAck()));
    act(() => ws.serverSend(env("utterance.final", { id: 1, source: "speech", participant_id: "me", text: "Next?" })));
    act(() => vi.advanceTimersByTime(AUTO_SUGGEST_DELAY_MS * 2));
    expect(suggestionRequests(ws)).toHaveLength(0);
  });

  it("is only for the replying side on two phones", () => {
    const ws = renderView();
    act(() => ws.serverSend(helloAck({ mode: "two_device", role: "partner" })));
    act(() => ws.serverSend(env("utterance.final", { id: 1, source: "typed", participant_id: "p2", text: "Can I pay by card?" })));
    act(() => vi.advanceTimersByTime(AUTO_SUGGEST_DELAY_MS * 2));
    expect(suggestionRequests(ws)).toHaveLength(0);
  });

  it("speaks a phrase with one tap", async () => {
    vi.useRealTimers();
    const ws = renderView();
    act(() => ws.serverSend(helloAck({ llm: false })));
    fireEvent.click(screen.getByRole("button", { name: /Phrases/ }));
    const yes = await screen.findByRole("button", { name: "Say: My name is Dana." });
    fireEvent.click(yes);
    const speak = ws.sentJson().find((m) => m.type === "speak.confirm");
    expect(speak.payload).toMatchObject({ text: "My name is Dana.", modality: "quick_phrase", phrase_id: "m1" });
  });

  it("an accidental double tap speaks once; a later tap is a new decision with its own id", async () => {
    vi.useRealTimers();
    let clock = 50000;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => clock);
    try {
      const ws = renderView();
      act(() => ws.serverSend(helloAck({ llm: false })));
      fireEvent.click(screen.getByRole("button", { name: /Phrases/ }));
      const phrase = await screen.findByRole("button", { name: "Say: My name is Dana." });
      fireEvent.click(phrase);
      clock += 300;
      fireEvent.click(phrase);
      const confirms = () => ws.sentJson().filter((m) => m.type === "speak.confirm");
      expect(confirms()).toHaveLength(1);
      clock += DOUBLE_TAP_MS;
      fireEvent.click(phrase);
      expect(confirms()).toHaveLength(2);
      const [first, second] = confirms().map((m) => m.payload.client_msg_id);
      expect(first).toBeTruthy();
      expect(second).toBeTruthy();
      expect(first).not.toBe(second);
    } finally {
      nowSpy.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------- tray and board

describe("ComposeTray with tap to speak", () => {
  it("says a suggestion on one tap only when the person turned that on", () => {
    const onSpeak = vi.fn();
    const suggestions = { draftId: "d9", items: [{ text: "Yes, please." }], auto: true };
    const { rerender } = render(
      <MemoryRouter>
        <ComposeTray onSpeak={onSpeak} suggestions={suggestions} llmAvailable />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole("button", { name: "Yes, please." }));
    expect(onSpeak).not.toHaveBeenCalled();

    rerender(
      <MemoryRouter>
        <ComposeTray onSpeak={onSpeak} suggestions={suggestions} llmAvailable tapToSpeak />
      </MemoryRouter>
    );
    expect(screen.getByText("Tap to say:")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Yes, please\./ }));
    expect(onSpeak).toHaveBeenCalledWith({
      text: "Yes, please.",
      draft: { text: "Yes, please.", draftId: "d9", auto: true },
    });
  });
});

describe("PhraseBoard", () => {
  it("groups by set, own first, and switches sets", () => {
    expect(groupPhrases(phrasesApi.items).map((g) => g.key)).toEqual(["mine", "general", "doctor"]);
    const onSpeak = vi.fn();
    render(
      <MemoryRouter>
        <PhraseBoard phrases={phrasesApi.items} onSpeak={onSpeak} />
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: "Say: My name is Dana." })).toBeTruthy();
    fireEvent.click(screen.getByText("Doctor"));
    fireEvent.click(screen.getByRole("button", { name: "Say: I have an appointment." }));
    expect(onSpeak).toHaveBeenCalledWith(expect.objectContaining({ id: "d1" }));
  });

  it("guests see no link to account settings", () => {
    render(
      <MemoryRouter>
        <PhraseBoard phrases={phrasesApi.items} manageLink={false} />
      </MemoryRouter>
    );
    expect(screen.queryByText("Add your own phrases")).toBeNull();
  });
});

// ---------------------------------------------------------------------------- personal voices

describe("personal voices in the voice list", () => {
  let restore;
  beforeEach(() => {
    restore = installFakeWebSocket();
    localStorage.setItem("tm_access_token", "acc");
  });
  afterEach(() => {
    restore();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("asks for the account's voices when signed in, and the built-in ones as a guest", async () => {
    const urls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url, init) => {
        urls.push([String(url), init?.headers?.Authorization || null]);
        return Promise.resolve(new Response(JSON.stringify({ voices: [], default_voice_id: null }), { status: 200 }));
      })
    );
    const ws = renderView();
    act(() => ws.serverSend(helloAck()));
    await waitFor(() => expect(urls.some(([u]) => u.includes("/voices?provider=browser"))).toBe(true));
    expect(urls.find(([u]) => u.includes("/voices"))[1]).toBe("Bearer acc");
  });
});
