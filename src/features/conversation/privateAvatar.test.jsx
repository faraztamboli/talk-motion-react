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

const classic = vi.hoisted(() => ({ calls: [], posesFail: false }));

vi.mock("../../api/rpc", async (importOriginal) => ({
  ...(await importOriginal()),
  hasRpc: () => true,
  sessionToken: () => "sid",
  rpc: vi.fn(async (name, args) => {
    classic.calls.push({ name, args });
    if (name === "englishToGloss") return { gloss: ["MY", "PRESCRIPTION", "HEART", "CONDITION"] };
    if (name === "getAvatarPoses") {
      if (classic.posesFail) throw new Error("sign lookup unavailable");
      return { items: [], missing: [] };
    }
    return {};
  }),
}));
vi.mock("../videoSubtitles/viewer/avatarPoseBook", async (importOriginal) => ({
  ...(await importOriginal()),
  loadPoseBook: vi.fn(async () => null), // no pose file: the classic server's lookup answers
}));
vi.mock("../translator/AvatarPlayer", () => ({ default: ({ placeholder }) => <div>{placeholder}</div> }));
vi.mock("../translator/useAvatarQueue", () => ({
  default: () => ({ enqueue: vi.fn(), stop: vi.fn(), frame: null, sample: () => null, playing: false }),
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

async function theyType(ws) {
  // The avatar is loaded lazily; it signs only sentences that arrive once it is shown.
  await screen.findByText("When the other person finishes a sentence, the avatar signs it here.");
  act(() => ws.serverSend(env("utterance.final", { id: 7, participant_id: "guest", text: SENTENCE, source: "typed" })));
  await waitFor(() => expect(classic.calls.some((c) => c.name === "getAvatarPoses")).toBe(true));
}

describe("the avatar in a private conversation (PRIV-1)", () => {
  let restore;
  beforeEach(() => {
    restore = installFakeWebSocket();
    classic.calls = [];
    classic.posesFail = false;
    localStorage.clear();
  });
  afterEach(() => restore());

  it("never sends their words to englishToGloss (the outside language model)", async () => {
    const ws = openWithAvatar(true);
    await theyType(ws);
    expect(classic.calls.filter((c) => c.name === "englishToGloss")).toEqual([]);
    expect(classic.calls.some((c) => JSON.stringify(c.args).includes(SENTENCE))).toBe(false);
  });

  it("signs the words as they were said, looked up in TalkMotion's own signs", async () => {
    const ws = openWithAvatar(true);
    await theyType(ws);
    const lookup = classic.calls.find((c) => c.name === "getAvatarPoses");
    expect(lookup.args[1]).toEqual(["my", "prescription", "is", "for", "my", "heart", "condition"]);
  });

  it("R4-1 P5: words in the captions are not tappable (a lookup puts the word in a URL)", async () => {
    const ws = openWithAvatar(true);
    await theyType(ws);
    expect(screen.getByText(SENTENCE)).toBeTruthy();
    expect(document.querySelectorAll(".conv-word")).toHaveLength(0);
  });

  it("an ordinary conversation still offers tap-a-word (control)", async () => {
    const ws = openWithAvatar(false);
    await theyType(ws);
    expect(document.querySelectorAll(".conv-word").length).toBeGreaterThan(0);
  });

  it("says how the avatar signs in private mode, and what that cannot do (D-28)", async () => {
    openWithAvatar(true);
    const note = await screen.findByText(/^Private mode: the avatar signs one word at a time/);
    expect(note.textContent).toBe(
      "Private mode: the avatar signs one word at a time, in English word order. That is not sign language grammar, so it can be harder to follow than a person signing. Words without a sign of their own are fingerspelled. Nothing is sent to an outside AI service. Experimental sign sets are not used in private mode."
    );
    expect(note.getAttribute("role")).toBe("note");
  });

  it("never falls back to englishToGloss when TalkMotion's own sign lookup fails (D-28)", async () => {
    classic.posesFail = true;
    const ws = openWithAvatar(true);
    await theyType(ws);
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

  it("wordsAsSaid keeps letters, digits, apostrophes and hyphens", () => {
    expect(wordsAsSaid("  It's 2 o'clock — follow-up, OK?  ")).toEqual(["it's", "2", "o'clock", "follow-up", "ok"]);
    expect(wordsAsSaid(undefined)).toEqual([]);
  });
});

// R4-1 P13 (D-35): an experimental sign set fetches /avatar/sets/<set>/<word>.json.gz from the video
// host, so the word would be in that host's access log. Private conversations use the default set.
const setFetches = (spy) => spy.mock.calls.map(([url]) => String(url)).filter((url) => url.includes("/avatar/sets/"));

describe("experimental sign sets and private conversations (R4-1 P13)", () => {
  let restore;
  let fetchSpy;
  beforeEach(() => {
    restore = installFakeWebSocket();
    classic.calls = [];
    classic.posesFail = false;
    localStorage.clear();
    localStorage.setItem("tm_avatar_sign_set", "phone"); // an experimental set chosen on this device
    fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => ({ ok: false, status: 404 }));
  });
  afterEach(() => {
    fetchSpy.mockRestore();
    restore();
  });

  it("a private conversation fetches nothing from an experimental set", async () => {
    const ws = openWithAvatar(true);
    await theyType(ws);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(setFetches(fetchSpy)).toEqual([]);
  });

  it("an ordinary conversation still uses the chosen set (control: this test sees the fetch)", async () => {
    const ws = openWithAvatar(false);
    await screen.findByText("When the other person finishes a sentence, the avatar signs it here.");
    act(() => ws.serverSend(env("utterance.final", { id: 7, participant_id: "guest", text: SENTENCE, source: "typed" })));
    await waitFor(() => expect(setFetches(fetchSpy).length).toBeGreaterThan(0));
    expect(setFetches(fetchSpy)[0]).toContain("/avatar/sets/phone/");
  });

  it("sentenceMoves in private mode signs with the default set and fetches no set file", async () => {
    const poses = vi.fn(async (words, onItems) => onItems(words.map((w) => ({ word: w, label: w })), []));
    const items = await sentenceMoves("Take two tablets", "phone", { poses, privateMode: true });
    expect(items.map((i) => i.label)).toEqual(["take", "two", "tablets"]);
    expect(setFetches(fetchSpy)).toEqual([]);
  });
});
