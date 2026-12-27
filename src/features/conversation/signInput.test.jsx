/**
 * Sign input in Conversation Mode (doc 13, M1): recognized signs become an English draft from
 * the conversation's language layer, nothing is spoken until the signer taps, and every draft
 * outcome is sent with its modality, model version, confidence and latency (M0).
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi, beforeAll } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import reducer from "./state/conversationV2Slice";
import ConversationView, { draftTimings } from "./components/ConversationView";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";
import { getPreferences, resetPreferencesForTests, setPreferencesEnabled } from "../preferences/store";

const recognizer = vi.hoisted(() => ({ props: null, api: null }));
const speller = vi.hoisted(() => ({ props: null, api: null }));
const SPELL_MODEL = { id: "fingerspelling-fs1-a", kind: "fingerspelling", attribution: "Trained on FSboard (Google LLC, CC BY 4.0)." };
const landmarker = vi.hoisted(() => ({ api: null }));
// What GET /sign/models answers: each model only when its kind's flag is on (set by renderView).
const registry = vi.hoisted(() => ({ fingerspelling: false }));

vi.mock("./hooks/useMicStream", () => ({
  default: () => ({ supported: true, active: false, level: 0, error: null }),
  micStreamSupported: () => true,
}));
vi.mock("./hooks/useBrowserASR", () => ({
  default: () => ({ supported: true, listening: false, error: null }),
  browserASRSupported: () => true,
}));
vi.mock("./hooks/useTTSPlayer", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, default: () => ({ begin() {}, end() {}, speakText() {}, chunk() {}, unlock() {} }) };
});
vi.mock("./api", () => ({
  listUtterances: () => Promise.resolve({ items: [] }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({}),
  transcriptToText: () => "",
}));
vi.mock("../signInput/useSignRecognizer", () => ({
  default: (props) => {
    recognizer.props = props;
    return recognizer.api;
  },
}));
vi.mock("../landmarks/useLandmarker", () => ({ default: () => landmarker.api }));
vi.mock("../signInput/fingerspell/useFingerspellRecognizer", () => ({
  default: (props) => {
    speller.props = props;
    return speller.api;
  },
}));
vi.mock("../signInput/fingerspell/useSignModels", () => ({
  default: (enabled) => (enabled && registry.fingerspelling ? [SPELL_MODEL] : []),
  fingerspellingModel: (models) => models.find((m) => m.kind === "fingerspelling") || null,
}));
vi.mock("../landmarks/LandmarkerView", () => ({ default: () => null }));
vi.mock("../models/ModelPicker", () => ({ default: () => <span>model picker</span> }));

const env = (type, payload) => ({ id: "x", type, conversation_id: "c1", payload });

const helloAck = env("hello.ack", {
  participant_id: "me",
  role: "primary",
  display_name: "Dana",
  is_owner: true,
  conversation: { settings: {}, spoken_language: "en" },
  asr_provider: "browser",
  asr_server_side: false,
  tts_provider: "elevenlabs",
  llm_available: true,
  participants: [{ participant_id: "me", role: "primary", display_name: "Dana", online: true }],
});

function renderView({ signInput = true, fingerspelling = false, classic = true, preferences = false } = {}) {
  registry.fingerspelling = fingerspelling;
  const store = configureStore({
    reducer: {
      conversationV2: reducer,
      flags: () => ({ values: { sign_input: signInput, fingerspelling, preferences } }),
      login: () => ({ isLoggedIn: classic }),
    },
  });
  render(
    <Provider store={store}>
      <MemoryRouter>
        <ConversationView conversationId="c1" getToken={() => "tok"} />
      </MemoryRouter>
    </Provider>
  );
  const ws = FakeWebSocket.instances[0];
  act(() => ws.serverOpen());
  act(() => ws.serverSend(helloAck));
  return ws;
}

const sent = (ws, type) => ws.sentJson().filter((m) => m.type === type);

async function openTray() {
  fireEvent.click(screen.getByRole("button", { name: "Sign" }));
  // The tray is lazy-loaded; under a full parallel test run its first import can take a while.
  return screen.findByRole("region", { name: "Sign to speak" }, { timeout: 5000 });
}

function signSentence(text = "Yes, a bag please.", gloss = ["yes", "bag"], meta = {}) {
  act(() =>
    recognizer.props.onSentence(text, gloss, {
      modelVersion: "legacy:7",
      confidence: 0.8,
      recognizeMs: 200,
      englishMs: 700,
      draftId: "d1",
      ...meta,
    })
  );
}

describe("sign input in Conversation Mode", () => {
  // The tray is loaded on demand. Loaded here once, so that how busy the computer is does not
  // decide whether it is there in time.
  beforeAll(() => import("../signInput/SignDraftTray"), 120000);

  let restore;
  beforeEach(() => {
    // These tests are about tapping; auto-speak has its own below.
    localStorage.setItem("tm_conv_sign_autospeak", "0");
    restore = installFakeWebSocket();
    const fn = () => {};
    recognizer.props = null;
    recognizer.api = {
      onFrame: fn, words: [], pendingCount: 0, lastMiss: null, error: null, signing: false, sending: false,
      send: fn, clear: fn, reset: fn, undo: fn, remove: fn, choose: fn, confirm: fn, dismissError: fn,
      recognitionMode: "server", fullFace: false,
    };
    landmarker.api = { isActive: false, status: "idle", start: vi.fn(), stop: vi.fn() };
    speller.props = null;
    speller.api = { status: "ready", error: null, live: "", signing: false, onFrame: fn, finish: vi.fn(async () => null), reset: fn, dismissError: fn };
  });
  afterEach(() => {
    restore();
    localStorage.removeItem("tm_conv_sign_autospeak");
    vi.useRealTimers();
  });

  const tick = (seconds) => {
    for (let i = 0; i < seconds; i++) act(() => vi.advanceTimersByTime(1000));
  };

  it("speaks a clear draft by itself after a countdown, marked as auto-spoken, once turned on", async () => {
    localStorage.setItem("tm_conv_sign_autospeak", "1"); // the person's own choice
    const ws = renderView();
    const tray = await openTray();
    expect(within(tray).getByRole("switch")).toBeChecked();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    signSentence("water please", ["water", "please"], { confidence: 0.9, minConfidence: 0.8 });
    expect(within(tray).getByText(/Speaking in/)).toBeTruthy();
    expect(within(tray).getByRole("button", { name: /Speak now/ })).toBeTruthy();
    tick(2);
    expect(sent(ws, "speak.confirm")).toHaveLength(0);
    tick(1);
    const [confirm] = sent(ws, "speak.confirm");
    expect(confirm.payload).toMatchObject({ text: "water please", modality: "sign", auto_spoken: true });
  });

  it("never speaks English the computer wrote from the signs by itself, however clear (D-01)", async () => {
    localStorage.setItem("tm_conv_sign_autospeak", "1");
    const ws = renderView();
    const tray = await openTray();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    signSentence("I would like some water.", ["water", "like"], { confidence: 0.99, minConfidence: 0.99 });
    expect(within(tray).queryByText(/Speaking in/)).toBeNull();
    expect(within(tray).getByText(/written by the computer/)).toBeTruthy();
    tick(10);
    expect(sent(ws, "speak.confirm")).toHaveLength(0);
    fireEvent.click(within(tray).getByRole("button", { name: /Speak/ }));
    expect(sent(ws, "speak.confirm")[0].payload.auto_spoken).toBeUndefined();
  });

  describe("with saved preferences (WP3)", () => {
    beforeEach(() => {
      localStorage.removeItem("tm_conv_sign_autospeak");
      resetPreferencesForTests();
      setPreferencesEnabled(true);
    });
    afterEach(() => {
      setPreferencesEnabled(false);
      resetPreferencesForTests();
      localStorage.removeItem("tm_prefs");
    });

    it("never speaks by itself for someone who never chose it", async () => {
      expect(getPreferences().communication.auto_speak_signs).toBeNull();
      const ws = renderView({ preferences: true });
      const tray = await openTray();
      expect(within(tray).getByRole("switch")).not.toBeChecked();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      signSentence("I would like some water.", ["water", "like"], { confidence: 0.9, minConfidence: 0.8 });
      expect(within(tray).queryByText(/Speaking in/)).toBeNull();
      tick(5);
      expect(sent(ws, "speak.confirm")).toHaveLength(0);
    });

    it("keeps an explicit choice made before, and saves a new one as a choice", async () => {
      localStorage.setItem("tm_conv_sign_autospeak", "1");
      resetPreferencesForTests();
      setPreferencesEnabled(true);
      expect(getPreferences().communication.auto_speak_signs).toBe(true);
      renderView({ preferences: true });
      const tray = await openTray();
      const toggle = within(tray).getByRole("switch");
      expect(toggle).toBeChecked();
      fireEvent.click(toggle);
      expect(getPreferences().communication.auto_speak_signs).toBe(false);
      expect(localStorage.getItem("tm_conv_sign_autospeak")).toBe("1"); // the old key is left alone
    });
  });

  it("waits for a tap when any sign was unclear, or after Cancel", async () => {
    localStorage.setItem("tm_conv_sign_autospeak", "1");
    const ws = renderView();
    const tray = await openTray();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    signSentence("Yes, a bag please.", ["yes", "bag"], { confidence: 0.8, minConfidence: 0.4 });
    expect(within(tray).queryByText(/Speaking in/)).toBeNull();
    tick(5);
    expect(sent(ws, "speak.confirm")).toHaveLength(0);
    fireEvent.click(within(tray).getByRole("button", { name: "Not this" }));

    signSentence("Hello.", ["hello"], { confidence: 0.9, minConfidence: 0.9 });
    fireEvent.click(within(tray).getByRole("button", { name: "Cancel" }));
    tick(5);
    expect(sent(ws, "speak.confirm")).toHaveLength(0);
    fireEvent.click(within(tray).getByRole("button", { name: /Speak/ }));
    expect(sent(ws, "speak.confirm")[0].payload.auto_spoken).toBeUndefined();
  });

  it("is off by default: a clear draft still waits for a tap (TM-INV-001)", async () => {
    localStorage.removeItem("tm_conv_sign_autospeak");
    const ws = renderView();
    const tray = await openTray();
    expect(within(tray).getByRole("switch")).not.toBeChecked();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    signSentence("Hello.", ["hello"], { confidence: 0.99, minConfidence: 0.99 });
    expect(within(tray).queryByText(/Speaking in/)).toBeNull();
    tick(10);
    expect(sent(ws, "speak.confirm")).toHaveLength(0);
  });

  it("can be switched off, and remembers it", async () => {
    localStorage.setItem("tm_conv_sign_autospeak", "1");
    const ws = renderView();
    const tray = await openTray();
    fireEvent.click(within(tray).getByRole("switch"));
    expect(localStorage.getItem("tm_conv_sign_autospeak")).toBe("0");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    signSentence("Hello.", ["hello"], { confidence: 0.9, minConfidence: 0.9 });
    tick(5);
    expect(sent(ws, "speak.confirm")).toHaveLength(0);
  });

  it("stays hidden unless the sign_input flag is on", () => {
    const ws = renderView({ signInput: false });
    expect(screen.queryByRole("button", { name: "Sign" })).toBeNull();
    expect(sent(ws, "hello")[0].payload.caps.sign_input).toBe(false);
  });

  it("announces the capability and opens the tray", async () => {
    const ws = renderView();
    expect(sent(ws, "hello")[0].payload.caps.sign_input).toBe(true);
    const tray = await openTray();
    expect(within(tray).getByText("model picker")).toBeTruthy();
    expect(within(tray).queryByRole("button", { name: /Speak/ })).toBeNull(); // no draft yet
  });

  it("speaks a draft only on tap, with what was recognized and how long it took", async () => {
    const ws = renderView();
    const tray = await openTray();
    signSentence();
    expect(within(tray).getByText("Yes, a bag please.")).toBeTruthy();
    expect(within(tray).getByText(/yes bag/)).toBeTruthy(); // the signs, shown when they differ
    expect(sent(ws, "speak.confirm")).toHaveLength(0);

    fireEvent.click(within(tray).getByRole("button", { name: /Speak/ }));
    const [confirm] = sent(ws, "speak.confirm");
    expect(confirm.payload).toMatchObject({
      text: "Yes, a bag please.",
      modality: "sign",
      draft_text: "Yes, a bag please.",
      draft_id: "d1",
      model_version: "legacy:7",
      confidence: 0.8,
      timings: { recognize_ms: 200, english_ms: 700 },
    });
    expect(confirm.payload.timings.decide_ms).toBeGreaterThanOrEqual(0);
    expect(within(tray).queryByText("Yes, a bag please.")).toBeNull();
  });

  it("marks an unsure draft and can say the signs as they are", async () => {
    const ws = renderView();
    const tray = await openTray();
    signSentence("Yes, a bag please.", ["yes", "bag"], { confidence: 0.4 });
    expect(within(tray).getByText(/Not sure/)).toBeTruthy();
    fireEvent.click(within(tray).getByRole("button", { name: "Say my signs as they are" }));
    expect(sent(ws, "speak.confirm")[0].payload).toMatchObject({
      text: "yes bag",
      draft_text: "Yes, a bag please.",
      modality: "sign",
    });
  });

  it("reports Not this as a rejected sign draft", async () => {
    const ws = renderView();
    const tray = await openTray();
    signSentence();
    fireEvent.click(within(tray).getByRole("button", { name: "Not this" }));
    expect(sent(ws, "speak.reject")[0].payload).toMatchObject({
      draft_text: "Yes, a bag please.",
      modality: "sign",
      model_version: "legacy:7",
      confidence: 0.8,
    });
    expect(sent(ws, "speak.confirm")).toHaveLength(0);
  });

  it("moves a draft into the text box to edit, and counts it as an edited sign draft", async () => {
    const ws = renderView();
    const tray = await openTray();
    signSentence();
    fireEvent.click(within(tray).getByRole("button", { name: /Edit/ }));
    const box = screen.getByRole("textbox", { name: "Type what you want to say" });
    expect(box.value).toBe("Yes, a bag please.");
    expect(screen.getByText("From your signing")).toBeTruthy();
    fireEvent.change(box, { target: { value: "Yes, a small bag please." } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(sent(ws, "speak.confirm")[0].payload).toMatchObject({
      text: "Yes, a small bag please.",
      draft_text: "Yes, a bag please.",
      modality: "sign",
      model_version: "legacy:7",
    });
  });

  it("asks the conversation's language layer for English and keeps it out of the suggestions", async () => {
    const ws = renderView();
    await openTray();
    let english;
    act(() => {
      english = recognizer.props.toEnglish(["yes", "bag"]);
    });
    const [request] = sent(ws, "draft.request");
    expect(request.payload).toMatchObject({ kind: "gloss_to_english", gloss: ["yes", "bag"] });
    act(() =>
      ws.serverSend(
        env("draft.suggestions", {
          kind: "gloss_to_english",
          request_id: request.payload.request_id,
          draft_id: "d9",
          model_version: "llm@1",
          items: [{ text: "Yes, a bag please." }],
          available: true,
        })
      )
    );
    await expect(english).resolves.toEqual({ text: "Yes, a bag please.", draftId: "d9", modelVersion: "llm@1" });
    // A late answer to a request that already gave up is dropped, never shown as chips.
    act(() =>
      ws.serverSend(env("draft.suggestions", { kind: "gloss_to_english", request_id: "gone", items: [{ text: "Late" }] }))
    );
    expect(screen.queryByRole("group", { name: "Suggested replies" })).toBeNull();
  });

  it("uses the signs when the language layer is off", async () => {
    const ws = renderView();
    await openTray();
    let english;
    act(() => {
      english = recognizer.props.toEnglish(["yes"]);
    });
    const [request] = sent(ws, "draft.request");
    act(() =>
      ws.serverSend(env("draft.suggestions", { kind: "gloss_to_english", request_id: request.payload.request_id, items: [], available: false }))
    );
    await expect(english).resolves.toBeNull();
  });
});

describe("fingerspelling in Conversation Mode", () => {
  let restore;
  beforeEach(() => {
    restore = installFakeWebSocket();
    const fn = () => {};
    recognizer.api = {
      onFrame: fn, words: [], pendingCount: 0, lastMiss: null, error: null, signing: false, sending: false,
      send: fn, clear: fn, reset: fn, undo: fn, remove: fn, choose: fn, confirm: fn, dismissError: fn,
      recognitionMode: "server", fullFace: false,
    };
    landmarker.api = { isActive: false, status: "idle", start: vi.fn(), stop: vi.fn() };
    speller.props = null;
    speller.api = { status: "ready", error: null, live: "", signing: false, onFrame: fn, finish: vi.fn(async () => null), reset: fn, dismissError: fn };
  });
  afterEach(() => restore());

  it("offers Spell only with the fingerspelling flag and a published model", async () => {
    renderView();
    const tray = await openTray();
    expect(within(tray).queryByText("Spell a word")).toBeNull();
  });

  it("spells a word, offers completions, and speaks it as a fingerspelled draft", async () => {
    const ws = renderView({ fingerspelling: true });
    const tray = await openTray();
    fireEvent.click(within(tray).getByText("Spell a word"));
    expect(within(tray).getByText(/Trained on FSboard/)).toBeTruthy();

    act(() => speller.props.onWord({ text: "jon", confidence: 0.9, recognizeMs: 150, modelVersion: "fingerspelling-fs1-a" }));
    expect(within(tray).getByText("jon")).toBeTruthy();
    const [request] = sent(ws, "draft.request");
    expect(request.payload).toMatchObject({ kind: "fingerspell_completion", letters: "jon" });
    act(() =>
      ws.serverSend(
        env("draft.suggestions", {
          kind: "fingerspell_completion",
          request_id: request.payload.request_id,
          items: [{ text: "John" }, { text: "Jon" }, { text: "Joan" }],
          available: true,
        })
      )
    );
    expect(screen.queryByRole("group", { name: "Suggested replies" })).toBeNull(); // not the reply chips
    fireEvent.click(await within(tray).findByRole("button", { name: "John" }));

    await act(async () => {
      fireEvent.click(within(tray).getByRole("button", { name: /Done spelling/ }));
    });
    expect(within(tray).getByText(/As spelled/)).toBeTruthy();
    fireEvent.click(within(tray).getByRole("button", { name: /Speak/ }));
    expect(sent(ws, "speak.confirm")[0].payload).toMatchObject({
      text: "John",
      draft_text: "John",
      modality: "fingerspell",
      model_version: "fingerspelling-fs1-a",
      confidence: 0.9,
      timings: { recognize_ms: 150 },
    });
  });

  it("can say it exactly as spelled", async () => {
    const ws = renderView({ fingerspelling: true });
    const tray = await openTray();
    fireEvent.click(within(tray).getByText("Spell a word"));
    act(() => speller.props.onWord({ text: "jon", confidence: 0.4, recognizeMs: 90, modelVersion: "fingerspelling-fs1-a" }));
    const [request] = sent(ws, "draft.request");
    act(() =>
      ws.serverSend(env("draft.suggestions", { kind: "fingerspell_completion", request_id: request.payload.request_id, items: [{ text: "John" }] }))
    );
    fireEvent.click(await within(tray).findByRole("button", { name: "John" }));
    await act(async () => {
      fireEvent.click(within(tray).getByRole("button", { name: /Done spelling/ }));
    });
    expect(within(tray).getByText(/Not sure/)).toBeTruthy();
    fireEvent.click(within(tray).getByRole("button", { name: "Say it as spelled" }));
    expect(sent(ws, "speak.confirm")[0].payload).toMatchObject({ text: "jon", draft_text: "John", modality: "fingerspell" });
  });

  it("one unclear letter makes a spelled word unclear, even when the average is high (TM-INV-003)", async () => {
    localStorage.setItem("tm_conv_sign_autospeak", "1");
    try {
      const ws = renderView({ fingerspelling: true });
      const tray = await openTray();
      fireEvent.click(within(tray).getByText("Spell a word"));
      act(() =>
        speller.props.onWord({ text: "sam", confidence: 0.9, confidences: [0.99, 0.3, 0.99], recognizeMs: 90, modelVersion: "fingerspelling-fs1-a" })
      );
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      await act(async () => {
        fireEvent.click(within(tray).getByRole("button", { name: /Done spelling/ }));
      });
      expect(within(tray).queryByText(/Speaking in/)).toBeNull();
      for (let i = 0; i < 5; i++) act(() => vi.advanceTimersByTime(1000));
      expect(sent(ws, "speak.confirm")).toHaveLength(0);
    } finally {
      vi.useRealTimers();
      localStorage.removeItem("tm_conv_sign_autospeak");
    }
  });

  it("opens straight into spelling for an account without classic sign models", async () => {
    renderView({ fingerspelling: true, classic: false });
    const tray = await openTray();
    expect(within(tray).getByRole("button", { name: /Done spelling/ })).toBeTruthy();
    expect(within(tray).queryByText("model picker")).toBeNull();
  });
});

describe("draftTimings", () => {
  it("only measures sign drafts and only sends what it knows", () => {
    expect(draftTimings(null)).toBeUndefined();
    expect(draftTimings({ modality: "llm_suggestion", shownAt: 0 })).toBeUndefined();
    expect(draftTimings({ modality: "sign", recognizeMs: 12.4, englishMs: null, shownAt: 1000 }, 2500)).toEqual({
      recognize_ms: 12,
      decide_ms: 1500,
    });
    expect(draftTimings({ modality: "sign" })).toBeUndefined();
    expect(draftTimings({ modality: "fingerspell", recognizeMs: 80, shownAt: 1000 }, 1200)).toEqual({ recognize_ms: 80, decide_ms: 200 });
  });
});
