/**
 * PRIV-1 (REVIEW-R3) with audio_intent: in a private conversation, "Sign it" and "Save and sign"
 * (R-CORR) sign through the same avatar, so they too must never reach englishToGloss (the outside
 * language model), and the notice before saving must not say the words go to OpenAI.
 * Real ConversationView and TheirWordsInSign; the classic calls are watched. Synthetic text only.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";
// ConversationView loads the avatar lazily. Its first, cold import took over a second under the
// full suite's parallel load (privaudio-suite-run3/4 logs), so it is loaded here first, as
// privateAvatar.test.jsx does by importing from it.
import "./components/TheirWordsInSign";

const classic = vi.hoisted(() => ({ calls: [], book: null }));
const queued = vi.hoisted(() => ({ items: [] }));

vi.mock("../../api/rpc", async (importOriginal) => ({
  ...(await importOriginal()),
  hasRpc: () => true,
  sessionToken: () => "sid",
  rpc: vi.fn(async (name, args) => {
    classic.calls.push({ name, args });
    if (name === "englishToGloss") return { gloss: String(args[1]).toUpperCase().split(/\s+/) };
    if (name === "getAvatarPoses") return { items: [], missing: [] };
    // The server has signs the file on the device lacks: outside private mode they would be asked for.
    if (name === "getAvatarPoseIndex") return { concepts: ["medicine", "pharmacy"] };
    return {};
  }),
}));
vi.mock("../videoSubtitles/viewer/avatarPoseBook", async (importOriginal) => ({
  ...(await importOriginal()),
  loadPoseBook: vi.fn(async () => classic.book),
}));
vi.mock("../translator/AvatarPlayer", () => ({ default: ({ placeholder }) => <div>{placeholder}</div> }));
vi.mock("../translator/useAvatarQueue", () => ({
  default: () => ({ enqueue: (items) => queued.items.push(...items), stop: vi.fn(), frame: null, sample: () => null, playing: false }),
}));
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("./hooks/useMicStream", () => ({
  default: (props) => ({ supported: true, active: Boolean(props.enabled), level: 0, error: null }),
  micStreamSupported: () => true,
}));
vi.mock("./hooks/useBrowserASR", () => ({
  default: (props) => ({ supported: true, listening: Boolean(props.enabled), error: null }),
  browserASRSupported: () => true,
}));
vi.mock("./hooks/useTTSPlayer", async (importOriginal) => ({
  ...(await importOriginal()),
  default: () => ({ begin() {}, end() {}, speakText() {}, chunk() {}, unlock() {} }),
}));
vi.mock("../signInput/SignDraftTray", () => ({ default: () => <div>sign tray</div> }));
vi.mock("./api", () => ({
  listUtterances: () => Promise.resolve({ items: [] }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({}),
  transcriptToText: () => "",
}));

const env = (type, payload) => ({ id: "x", type, conversation_id: "c1", payload });

function hello(isPrivate) {
  return env("hello.ack", {
    participant_id: "me",
    role: "primary",
    display_name: "Me",
    is_owner: true,
    conversation: { mode: "two_device", settings: isPrivate ? { private: true } : {}, spoken_language: "en", words_grace_minutes: isPrivate ? 15 : null },
    asr_provider: "kyutai",
    asr_server_side: true,
    tts_provider: "browser",
    llm_available: !isPrivate,
    audio_intent: true,
    participants: [
      { participant_id: "me", role: "primary", display_name: "Me", online: true },
      { participant_id: "pat", role: "partner", display_name: "Pat", online: true },
    ],
  });
}

let nextId = 1;
const unclear = (text) =>
  env("utterance.final", {
    id: nextId++,
    participant_id: "pat",
    source: "speech",
    modality: "speech_server",
    text,
    acceptance: { outcome: "uncertain", reasons: ["low_confidence"], policy: "aud4-4", words_kept: false },
  });

async function open(isPrivate) {
  localStorage.setItem("tm_conv_their_words", "avatar");
  renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} />, {
    preloadedState: { flags: flagsState({ conversation_v2: true }) },
  });
  const ws = FakeWebSocket.instances[0];
  act(() => ws.serverOpen());
  act(() => ws.serverSend(hello(isPrivate)));
  await screen.findByText("When the other person finishes a sentence, the avatar signs it here.");
  return ws;
}

const captionOf = (text) =>
  [...document.querySelectorAll(".conv-caption")].find((c) => c.querySelector(".conv-text")?.textContent === text);
const glossCalls = () => classic.calls.filter((c) => c.name === "englishToGloss").map((c) => c.args[1]);
const lookups = () => classic.calls.filter((c) => c.name === "getAvatarPoses").map((c) => c.args[1]);
const signedWords = () => [...new Set(queued.items.map((i) => i.word))];
const signedOrLookedUp = () => queued.items.length + lookups().length > 0;

/** A pose file on the device: every letter and one whole sign ("heart"). */
function bookOnDevice() {
  const pose = () => ({ fps: 25, mirrored: false, frames: [{ lh: [[0.1, 0, 0]], rh: [], pose: [] }, { lh: [[0.2, 0, 0]], rh: [], pose: [] }] });
  const poses = { heart: pose() };
  for (const letter of "abcdefghijklmnopqrstuvwxyz") poses[letter] = pose();
  return { poses, extras: {} };
}

async function correct(ws, heard, said) {
  act(() => ws.serverSend(unclear(heard)));
  const caption = captionOf(heard);
  fireEvent.click(within(caption).getByRole("button", { name: "Correct the words" }));
  const box = within(caption).getByRole("textbox", { name: "What was said" });
  const note = document.getElementById(box.getAttribute("aria-describedby")).textContent;
  fireEvent.change(box, { target: { value: said } });
  fireEvent.click(within(caption).getByRole("button", { name: "Save and sign" }));
  await waitFor(() => expect(signedOrLookedUp()).toBe(true));
  return { caption, note };
}

describe("corrections and Sign it in a private conversation (PRIV-1)", () => {
  let restore;
  beforeEach(() => {
    restore = installFakeWebSocket();
    classic.calls = [];
    classic.book = bookOnDevice();
    queued.items = [];
    localStorage.clear();
  });
  afterEach(() => restore());

  it("Save and sign: told the truth before saving, and never sent to englishToGloss", async () => {
    const ws = await open(true);
    const { caption, note } = await correct(ws, "uh my heart", "My heart medicine");
    expect(note).not.toMatch(/OpenAI/);
    expect(note).toMatch(/one word at a time in English word order \(not sign language grammar\), from TalkMotion's own signs/);
    expect(note).toMatch(/not sent to an outside AI service or to the other person/);
    expect(glossCalls()).toEqual([]);
    // R4-1: signed from the pose file on the device; the classic server is not asked at all.
    expect(lookups()).toEqual([]);
    expect(signedWords()).toEqual(["my", "heart", "medicine"]);
    expect(within(caption).getByText(/one word at a time in English word order \(not sign language grammar\)/)).toBeTruthy();
    expect(within(caption).queryByText(/OpenAI/)).toBeNull();
  });

  it("Sign it: the words as heard, never sent to englishToGloss", async () => {
    const ws = await open(true);
    act(() => ws.serverSend(unclear("pharmacy closes at six")));
    fireEvent.click(within(captionOf("pharmacy closes at six")).getByRole("button", { name: "Sign it" }));
    await waitFor(() => expect(signedOrLookedUp()).toBe(true));
    expect(glossCalls()).toEqual([]);
    expect(lookups()).toEqual([]);
    expect(signedWords()).toEqual(["pharmacy", "closes", "at", "six"]);
  });

  it("an ordinary conversation still says OpenAI and still uses it (the test sees the call)", async () => {
    const ws = await open(false);
    const { note } = await correct(ws, "uh water", "I need water");
    expect(note).toMatch(/TalkMotion's sign service and OpenAI/);
    expect(glossCalls()).toEqual(["I need water"]);
  });
});
