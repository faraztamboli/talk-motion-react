/**
 * PRIV-1 (REVIEW-R3, P1): in a private-mode conversation with "Captions + avatar", every caption
 * from the other person was sent to the classic englishToGloss call, which passes it to an outside
 * language model, while the page said "what is said stays on TalkMotion's servers and these phones".
 * The reviewer saw "My prescription is for my heart condition" leave word for word.
 *
 * These tests watch the classic calls the page makes. In a private conversation the avatar may look
 * its signs up in TalkMotion's own store (getAvatarPoses) but never asks englishToGloss.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import reducer from "./state/conversationV2Slice";
import ConversationView from "./components/ConversationView";
import { sentenceMoves, wordsAsSaid } from "./components/TheirWordsInSign";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

const classic = vi.hoisted(() => ({ calls: [], posesFail: false, book: null }));
const queued = vi.hoisted(() => ({ items: [] }));

vi.mock("../../api/rpc", async (importOriginal) => ({
  ...(await importOriginal()),
  hasRpc: () => true,
  sessionToken: () => "sid",
  rpc: vi.fn(async (name, args) => {
    classic.calls.push({ name, args });
    if (name === "englishToGloss") return { gloss: ["MY", "PRESCRIPTION", "HEART", "CONDITION"] };
    // The server has a sign the file on the device lacks: outside private mode it would be asked for.
    if (name === "getAvatarPoseIndex") return { concepts: ["prescription"] };
    if (name === "getAvatarPoses") {
      if (classic.posesFail) throw new Error("sign lookup unavailable");
      return { items: [], missing: [] };
    }
    return {};
  }),
}));
vi.mock("../videoSubtitles/viewer/avatarPoseBook", async (importOriginal) => ({
  ...(await importOriginal()),
  loadPoseBook: vi.fn(async () => classic.book), // null: no pose file on the device
}));
vi.mock("../translator/AvatarPlayer", () => ({ default: ({ placeholder }) => <div>{placeholder}</div> }));
vi.mock("../translator/useAvatarQueue", () => ({
  default: () => ({ enqueue: (items) => queued.items.push(...items), stop: vi.fn(), frame: null, sample: () => null, playing: false }),
}));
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
vi.mock("./api", () => ({
  listUtterances: () => Promise.resolve({ items: [] }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({}),
  transcriptToText: () => "",
}));

const env = (type, payload) => ({ id: "x", type, conversation_id: "c1", payload });
const SENTENCE = "My prescription is for my heart condition";

function helloAck(isPrivate) {
  return env("hello.ack", {
    participant_id: "me",
    role: "partner",
    display_name: "Pharmacist",
    is_owner: true,
    conversation: { settings: isPrivate ? { private: true } : {}, spoken_language: "en", words_grace_minutes: isPrivate ? 15 : null },
    asr_provider: "browser",
    asr_server_side: false,
    tts_provider: "browser",
    llm_available: !isPrivate,
    participants: [
      { participant_id: "me", role: "partner", display_name: "Pharmacist", online: true },
      { participant_id: "guest", role: "primary", display_name: "Customer", online: true },
    ],
  });
}

function openWithAvatar(isPrivate) {
  localStorage.setItem("tm_conv_their_words", "avatar");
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
  act(() => ws.serverSend(helloAck(isPrivate)));
  return ws;
}

const lookedUp = () => classic.calls.some((c) => c.name === "getAvatarPoses");
const toldCouldNotSign = () => Boolean(screen.queryByText(/couldn't sign that sentence/));
const signed = () => queued.items.length > 0;

async function theyType(ws, until = lookedUp) {
  // The avatar is loaded lazily; it signs only sentences that arrive once it is shown.
  await screen.findByText("When the other person finishes a sentence, the avatar signs it here.");
  act(() => ws.serverSend(env("utterance.final", { id: 7, participant_id: "guest", text: SENTENCE, source: "typed" })));
  await waitFor(() => expect(until()).toBe(true));
}

/** A pose file with every letter and one whole sign ("heart"). */
function bookOnDevice() {
  const pose = () => ({ fps: 25, mirrored: false, frames: [{ lh: [[0.1, 0, 0]], rh: [], pose: [] }, { lh: [[0.2, 0, 0]], rh: [], pose: [] }] });
  const poses = { heart: pose() };
  for (const letter of "abcdefghijklmnopqrstuvwxyz") poses[letter] = pose();
  return { poses, extras: {} };
}

const NO_WORDS_SENT = (calls) => calls.every((c) => !/prescription|heart|condition/.test(JSON.stringify(c.args)));

describe("the avatar in a private conversation (PRIV-1)", () => {
  let restore;
  beforeEach(() => {
    restore = installFakeWebSocket();
    classic.calls = [];
    classic.posesFail = false;
    classic.book = null;
    queued.items = [];
    localStorage.clear();
  });
  afterEach(() => restore());

  it("never sends their words to englishToGloss (the outside language model)", async () => {
    classic.book = bookOnDevice();
    const ws = openWithAvatar(true);
    await theyType(ws, signed);
    expect(classic.calls.filter((c) => c.name === "englishToGloss")).toEqual([]);
    expect(classic.calls.some((c) => JSON.stringify(c.args).includes(SENTENCE))).toBe(false);
  });

  it("R4-1: signs the words as said from the signs on this device, with no classic-server call at all", async () => {
    classic.book = bookOnDevice();
    const ws = openWithAvatar(true);
    await theyType(ws, signed);
    expect(lookedUp()).toBe(false);
    expect(classic.calls.filter((c) => c.name === "getAvatarPoseIndex")).toEqual([]);
    expect(NO_WORDS_SENT(classic.calls)).toBe(true);
    const words = [...new Set(queued.items.map((i) => i.word))];
    expect(words).toEqual(["my", "prescription", "is", "for", "heart", "condition"]);
    expect(queued.items.find((i) => i.word === "heart").fingerspelled).toBe(false);
    expect(queued.items.filter((i) => i.word === "prescription").every((i) => i.fingerspelled)).toBe(true);
  });

  it("R4-1: with no pose file on the device, nothing is signed, it says so, and nothing is sent", async () => {
    const ws = openWithAvatar(true);
    await theyType(ws, toldCouldNotSign);
    expect(lookedUp()).toBe(false);
    expect(classic.calls.filter((c) => c.name === "englishToGloss")).toEqual([]);
    expect(NO_WORDS_SENT(classic.calls)).toBe(true);
    expect(signed()).toBe(false);
  });

  it("R4-1: words in the captions are not tappable (a lookup puts the word in a URL)", async () => {
    classic.book = bookOnDevice();
    const ws = openWithAvatar(true);
    await theyType(ws, signed);
    expect(screen.getByText(SENTENCE)).toBeTruthy();
    expect(document.querySelectorAll(".conv-word")).toHaveLength(0);
  });

  it("an ordinary conversation still offers tap-a-word (control)", async () => {
    classic.book = bookOnDevice();
    const ws = openWithAvatar(false);
    await theyType(ws, signed);
    expect(document.querySelectorAll(".conv-word").length).toBeGreaterThan(0);
  });

  it("R4-1: an experimental sign set (one file per word, named in the address) is not used", async () => {
    classic.book = bookOnDevice();
    localStorage.setItem("tm_avatar_sign_set", "phone");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => ({ ok: false, status: 404 }));
    try {
      const ws = openWithAvatar(true);
      await theyType(ws, signed);
      expect(fetchSpy.mock.calls.filter(([url]) => String(url).includes("/avatar/sets/"))).toEqual([]);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("says how the avatar signs in private mode, and what that cannot do (D-28)", async () => {
    openWithAvatar(true);
    const note = await screen.findByText(/^Private mode: the avatar signs one word at a time/);
    expect(note.textContent).toBe(
      "Private mode: the avatar signs one word at a time, in English word order. That is not sign language grammar, so it can be harder to follow than a person signing. Words without a sign of their own are fingerspelled. It uses only the signs already on this device: the words are not sent to an outside AI service or to TalkMotion's sign server."
    );
    expect(note.getAttribute("role")).toBe("note");
  });

  it("never falls back to englishToGloss, even with the server's lookup failing (D-28)", async () => {
    classic.posesFail = true;
    const ws = openWithAvatar(true);
    await theyType(ws, toldCouldNotSign);
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
    expect(classic.calls.filter((c) => c.name === "englishToGloss")).toEqual([]);
    expect(classic.calls.some((c) => JSON.stringify(c.args).includes(SENTENCE))).toBe(false);
  });

  it("an ordinary conversation still puts the words in sign order (this test sees the call)", async () => {
    const ws = openWithAvatar(false);
    await theyType(ws);
    expect(classic.calls.filter((c) => c.name === "englishToGloss").map((c) => c.args[1])).toEqual([SENTENCE]);
    expect(screen.queryByText(/the avatar signs one word at a time/)).toBeNull();
  });
});

describe("sentenceMoves in private mode (PRIV-1)", () => {
  it("does not ask the gloss service at all", async () => {
    const gloss = vi.fn(async () => ["SHOULD", "NOT", "BE", "USED"]);
    const poses = vi.fn(async (words, onItems) => onItems(words.map((w) => ({ label: w })), []));
    const items = await sentenceMoves("Take Two Tablets!", "talkmotion", { gloss, poses, privateMode: true });
    expect(gloss).not.toHaveBeenCalled();
    expect(items.map((i) => i.label)).toEqual(["take", "two", "tablets"]);
  });

  it("does not ask the gloss service when the sign lookup fails either (D-28: no fallback)", async () => {
    const gloss = vi.fn(async () => ["SHOULD", "NOT", "BE", "USED"]);
    const poses = vi.fn(async () => {
      throw new Error("sign lookup unavailable");
    });
    await expect(sentenceMoves("Take two tablets", "talkmotion", { gloss, poses, privateMode: true })).rejects.toThrow();
    expect(gloss).not.toHaveBeenCalled();
  });

  it("asks only for the signs on this device, and never an experimental set (R4-1)", async () => {
    const poses = vi.fn(async (words, onItems) => onItems(words.map((w) => ({ word: w, label: w })), []));
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      await sentenceMoves("Take two tablets", "phone", { poses, privateMode: true });
      expect(poses).toHaveBeenCalledWith(["take", "two", "tablets"], expect.any(Function), undefined, { localOnly: true });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("fetchSharedPoses localOnly: the file on the device only; without it, an error and no server call", async () => {
    const { fetchSharedPoses } = await import("../translator/avatarPoses");
    const callsBefore = classic.calls.length;
    const book = bookOnDevice();
    const got = [];
    await fetchSharedPoses(["heart", "zebra"], (items, missing) => got.push([items.length, missing]), undefined, {
      loadBook: async () => book,
      localOnly: true,
    });
    expect(got[0][0]).toBeGreaterThan(0);
    await expect(
      fetchSharedPoses(["heart"], () => {}, undefined, { loadBook: async () => null, localOnly: true })
    ).rejects.toThrow(/aren't on this device/);
    expect(classic.calls.length).toBe(callsBefore);
  });

  it("wordsAsSaid keeps letters, digits, apostrophes and hyphens", () => {
    expect(wordsAsSaid("  It's 2 o'clock — follow-up, OK?  ")).toEqual(["it's", "2", "o'clock", "follow-up", "ok"]);
    expect(wordsAsSaid(undefined)).toEqual([]);
  });
});
