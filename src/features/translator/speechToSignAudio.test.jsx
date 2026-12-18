/**
 * The Translator's "Speech to sign" with the audio_intent flag (AUD-4): sounds are not signed,
 * unclear speech waits for the person, the page's own spoken sentences are not taken for new
 * speech, and the heard words stay next to a correction. Synthetic transcripts only.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import conversationReducer, { addConversationEntry } from "../../app/features/conversationSlice";
import SpeechToSignPanel from "./SpeechToSignPanel";

const flags = vi.hoisted(() => ({ audio_intent: true }));
const input = vi.hoisted(() => ({ onFinal: null }));
const avatar = vi.hoisted(() => ({ enqueued: [] }));
const language = vi.hoisted(() => ({ available: false, answer: null }));

vi.mock("../../hooks/useFlag", () => ({ useFlag: (name) => Boolean(flags[name]) }));
vi.mock("../../api/rpc", () => ({
  hasRpc: (name) => name === "englishToGloss" && language.available,
  rpc: vi.fn(async () => {
    if (language.answer instanceof Error) throw language.answer;
    return language.answer;
  }),
  rpcErrorMessage: (e, f) => f,
  sessionToken: () => "s",
}));
vi.mock("./useSpeechInput", () => ({
  default: ({ onFinal }) => {
    input.onFinal = onFinal;
    return { status: "listening", listening: true, engine: "webspeech", interim: "", transcribing: false, supported: true, start() {}, stop() {} };
  },
}));
vi.mock("./useAvatarQueue", () => ({
  default: () => ({ enqueue: (items) => avatar.enqueued.push(...items), stop() {}, playing: false }),
}));
vi.mock("./AvatarPlayer", () => ({ default: ({ placeholder }) => <div>{placeholder}</div> }));
vi.mock("./avatar/signSets", () => ({
  useSignSet: () => ["talkmotion", vi.fn()],
  applySignSet: (items) => items,
  isExperimentalSet: () => false,
  prepareSignSet: vi.fn(),
}));
vi.mock("../../components/ui/PlainLanguage", () => ({ PlainLanguage: () => null }));
vi.mock("../videoSubtitles/viewer/avatarPoseBook", () => ({ loadPoseBook: vi.fn(async () => null) }));
vi.mock("./avatarPoses", () => ({
  fetchSharedPoses: async (words, deliver) => deliver(words.map((w) => ({ label: w })), []),
  fetchPoses: vi.fn(),
}));

function renderPanel() {
  const store = configureStore({ reducer: { conversation: conversationReducer } });
  const onTranscript = vi.fn((text) => store.dispatch(addConversationEntry({ source: "voice", text })));
  render(
    <Provider store={store}>
      <SpeechToSignPanel sharedAvatar onTranscript={onTranscript} />
    </Provider>
  );
  return { store, onTranscript };
}

const signed = () => avatar.enqueued.map((i) => i.label);
const hear = (text) => act(() => input.onFinal(text));

describe("Speech to sign checks what it heard (AUD-4)", () => {
  beforeEach(() => {
    flags.audio_intent = true;
    avatar.enqueued = [];
    language.available = false;
    language.answer = null;
  });

  it("an error in the language layer signs only the words heard, never a guess", async () => {
    language.available = true;
    language.answer = new Error("language layer down");
    renderPanel();
    await hear("I need water");
    await waitFor(() => expect(signed()).toEqual(["i", "need", "water"]));
  });

  it("a gloss that adds a word nobody said is replaced by the words heard", async () => {
    language.available = true;
    language.answer = { gloss: ["ME", "ALLERGIC", "PENICILLIN"] };
    renderPanel();
    await hear("I need water");
    await waitFor(() => expect(signed()).toEqual(["i", "need", "water"]));
  });
  afterEach(() => vi.useRealTimers());

  it("signs accepted speech as before, short and atypical speech included", async () => {
    const { onTranscript } = renderPanel();
    await hear("Yes.");
    await hear("pleas help me");
    await waitFor(() => expect(signed()).toEqual(["yes", "pleas", "help", "me"]));
    expect(onTranscript).toHaveBeenCalledTimes(2);
  });

  it.each(["[laughter]", "(coughs)", "...", "♪♪"])("signs nothing for %j and says so", async (text) => {
    const { onTranscript } = renderPanel();
    await hear(text);
    expect(signed()).toEqual([]);
    expect(onTranscript).not.toHaveBeenCalled();
    expect(screen.getByText("Sound, no words. Nothing was written or signed.")).toBeTruthy();
  });

  it("waits for the person on unclear speech, then signs it when asked", async () => {
    const { onTranscript } = renderPanel();
    await hear("Hmm.");
    const box = screen.getByRole("group", { name: "Speech unclear" });
    expect(within(box).getByText(/sound rather than words/)).toBeTruthy();
    expect(signed()).toEqual([]);
    expect(onTranscript).not.toHaveBeenCalled();
    fireEvent.click(within(box).getByRole("button", { name: "Sign it" }));
    await waitFor(() => expect(signed()).toEqual(["hmm"]));
    expect(screen.getByText("Marked unclear; you chose to sign it")).toBeTruthy();
  });

  it("a correction is signed, and the heard words are kept beside it", async () => {
    renderPanel();
    await hear("uh");
    const box = screen.getByRole("group", { name: "Speech unclear" });
    fireEvent.click(within(box).getByRole("button", { name: "Correct the words" }));
    fireEvent.change(within(box).getByRole("textbox", { name: "What was said" }), { target: { value: "I need water" } });
    fireEvent.click(within(box).getByRole("button", { name: "Save and sign" }));
    await waitFor(() => expect(signed()).toEqual(["i", "need", "water"]));
    expect(screen.getByText("Your correction (heard: “uh”)")).toBeTruthy();
  });

  it("'Don't sign' drops it", async () => {
    renderPanel();
    await hear("haha");
    fireEvent.click(screen.getByRole("button", { name: "Don't sign" }));
    expect(screen.queryByRole("group", { name: "Speech unclear" })).toBeNull();
    expect(signed()).toEqual([]);
  });

  it("the page's own spoken sentence heard back is unclear, not new speech", async () => {
    const { store } = renderPanel();
    act(() => store.dispatch(addConversationEntry({ source: "sign", text: "I want coffee" })));
    await hear("I want coffee");
    expect(screen.getByRole("group", { name: "Speech unclear" })).toBeTruthy();
    expect(screen.getByText(/own spoken words/)).toBeTruthy();
    expect(signed()).toEqual([]);
  });

  it("with the flag off, everything is signed as today", async () => {
    flags.audio_intent = false;
    renderPanel();
    await hear("[laughter]");
    await waitFor(() => expect(signed()).toEqual(["laughter"]));
    expect(screen.queryByText(/Sound, no words/)).toBeNull();
  });
});
