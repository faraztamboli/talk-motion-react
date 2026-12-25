/**
 * Quick requests and the larger phrase board inside a conversation (Deaf-first WP9, TM-COMM-008,
 * flag `phrase_board`). One tap says the request, as with a phrase. A guest's device follows the
 * flag of the person who started. With the flag off the conversation is as it was.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import { resetPreferencesForTests } from "../preferences/store";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

const phrasesApi = vi.hoisted(() => ({ calls: [], fail: false }));
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("./hooks/useMicStream", () => ({
  default: (props) => ({ supported: true, active: Boolean(props.enabled), level: 0, error: null }),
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
vi.mock("../speakingForMe/api", () => ({
  listPhrases: (options) => {
    phrasesApi.calls.push(options);
    if (phrasesApi.fail) return Promise.reject(new Error("Failed to fetch"));
    const board = [
      { id: "m1", phrase_set: "mine", text: "My name is Dana.", label: null, own: true, favourite: true },
      { id: "g1", phrase_set: "general", text: "Thank you.", label: null, own: false, favourite: false },
    ];
    const requests = [
      { id: "r1", phrase_set: "repair", text: "Could you say that again, please?", label: "Say it again", own: false, favourite: false },
      { id: "r2", phrase_set: "repair", text: "Please speak more slowly.", label: "Slower", own: false, favourite: false },
    ];
    const mine = options.signedIn ? board : board.filter((p) => !p.own);
    return Promise.resolve({ items: options.repair ? [mine[0], ...requests, ...mine.slice(1)] : mine });
  },
}));

const hello = (over = {}) => ({
  id: "x",
  type: "hello.ack",
  conversation_id: "c1",
  payload: {
    participant_id: "me",
    role: "primary",
    display_name: "Me",
    is_owner: true,
    conversation: { settings: {}, spoken_language: "en" },
    asr_provider: "kyutai",
    asr_server_side: true,
    tts_provider: "browser",
    llm_available: false,
    participants: [
      { participant_id: "me", role: "primary", display_name: "Me", online: true },
      { participant_id: "pat", role: "partner", display_name: "Pat", online: true },
    ],
    ...over,
  },
});

async function open({ flags = {}, ack = {}, guest = false } = {}) {
  renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} guest={guest} />, {
    preloadedState: { flags: flagsState({ conversation_v2: true, ...flags }) },
  });
  const ws = FakeWebSocket.instances[0];
  act(() => ws.serverOpen());
  act(() => ws.serverSend(hello(ack)));
  await act(async () => {});
  return ws;
}

const requests = () => screen.queryByRole("group", { name: "Quick requests" });
const choose = (name) =>
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "How to take part" })).getByRole("radio", { name }));
const spoken = (ws) => ws.sentJson().filter((m) => m.type === "speak.confirm").map((m) => m.payload);

describe("quick requests in a conversation", () => {
  let restore;
  beforeEach(() => {
    localStorage.clear();
    resetPreferencesForTests();
    phrasesApi.calls = [];
    phrasesApi.fail = false;
    restore = installFakeWebSocket();
  });
  afterEach(() => {
    restore();
    localStorage.clear();
  });

  it("with the flag off the conversation is as it was: no requests, nothing asked, nothing kept", async () => {
    await open({ flags: { workspace: true } });
    expect(requests()).toBeNull();
    expect(phrasesApi.calls).toEqual([]);
    expect(localStorage.getItem("tm_phrases_cache")).toBeNull();
    // the board is the one from before when it is opened
    choose("Phrases");
    await act(async () => {});
    expect(phrasesApi.calls).toEqual([{ signedIn: true }]);
    expect(document.querySelector(".sfm-tiles")).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Search your phrases" })).toBeNull();
  });

  it("with the flag on: the requests are there from the start, and one tap says the words", async () => {
    const ws = await open({ flags: { phrase_board: true } });
    expect(phrasesApi.calls).toEqual([{ signedIn: true, repair: true }]);
    const row = requests();
    expect(within(row).getAllByRole("button").map((b) => b.querySelector(".conv-requests__label").textContent)).toEqual([
      "Say it again", "Slower",
    ]);
    // R48-W1: the words each request says are written on it (not hidden, not a hover title)
    const slower = within(row).getByRole("button", { name: /^Slower/ });
    const words = slower.querySelector(".conv-requests__words");
    expect(words.textContent).toBe("Say: Please speak more slowly.");
    expect(words.className).not.toMatch(/visually-hidden/);
    expect(slower.getAttribute("title")).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: /^Slower/ }));
    expect(spoken(ws)).toHaveLength(1);
    expect(spoken(ws)[0]).toMatchObject({ text: "Please speak more slowly.", modality: "quick_phrase", phrase_id: "r2" });
    // the board was kept for when the connection is gone
    expect(JSON.parse(localStorage.getItem("tm_phrases_cache")).items).toHaveLength(4);
  });

  it("works with the workspace too, while reading captions and while typing", async () => {
    await open({ flags: { phrase_board: true, workspace: true } });
    expect(requests()).not.toBeNull();
    choose("Captions");
    expect(requests()).not.toBeNull();
    // the dock says which it is, for the phone layout (what steps aside on a small screen)
    expect(document.querySelector(".conv-dock").className).toContain("conv-dock--reading");
    // the phrase board is the larger one, favourites first, with the requests as a set
    choose("Phrases");
    expect(document.querySelector(".conv-dock").className).toContain("conv-dock--writing");
    expect(document.querySelector(".conv-dock").className).not.toContain("conv-dock--reading");
    const sets = screen.getByRole("group", { name: "Phrase sets" });
    expect(within(sets).getAllByRole("button").map((b) => b.textContent.trim())).toEqual([
      "Favourites", "My phrases", "Quick requests", "Everyday",
    ]);
    expect(screen.getByRole("textbox", { name: "Search your phrases" })).toBeTruthy();
  });

  it("a guest's device follows the flag of the person who started, with the built-in requests only", async () => {
    const ws = await open({ guest: true, ack: { phrase_board: true, role: "primary", is_owner: false } });
    expect(phrasesApi.calls).toEqual([{ signedIn: false, repair: true }]);
    fireEvent.click(within(requests()).getByRole("button", { name: /^Say it again/ }));
    expect(spoken(ws)[0]).toMatchObject({ text: "Could you say that again, please?", modality: "quick_phrase", phrase_id: "r1" });
    // a guest's board never goes into the signed-in person's copy
    expect(localStorage.getItem("tm_phrases_cache")).toBeNull();
    expect(localStorage.getItem("tm_phrases_builtin")).not.toContain("Dana");
  });

  it("a guest whose host does not have it sees no requests", async () => {
    await open({ guest: true, ack: { role: "primary", is_owner: false } });
    expect(requests()).toBeNull();
    expect(phrasesApi.calls).toEqual([]);
  });

  it("while the connection is down nothing is said, and it says why", async () => {
    const ws = await open({ flags: { phrase_board: true } });
    act(() => ws.serverClose(1006));
    const row = requests();
    expect(within(row).getAllByRole("button").every((b) => b.disabled)).toBe(true);
    fireEvent.click(within(row).getAllByRole("button")[0]);
    expect(spoken(ws)).toHaveLength(0);
    expect(within(row).getByRole("status").textContent).toBe("You can ask again when you are connected.");
  });

  it("when the phrases cannot be loaded and none are kept, there are no requests and nothing breaks", async () => {
    phrasesApi.fail = true;
    await open({ flags: { phrase_board: true } });
    expect(requests()).toBeNull();
    expect(screen.getByRole("textbox", { name: "Type what you want to say" })).toBeTruthy();
  });
});
