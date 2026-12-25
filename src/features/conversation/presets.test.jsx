/**
 * Presets for situations (Deaf-first WP12, TM-COMM-010, flag `situation_presets`).
 *
 * - the presets are data, and the data is checked: six situations, every one usable;
 * - no preset can switch speaking by itself on, and health care switches it off: a clear sign
 *   waits for a tap there even when the person's own setting is on, and that setting is not
 *   changed (TM-INV-001);
 * - the choice stays on the device: nothing about it is in the request to the server, and a
 *   ready sentence is sent as words without an id;
 * - it is chosen for one conversation, never taken from last time, and not kept after the end;
 * - with the flag off the setup page and the conversation are as they were.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import reducer from "./state/conversationV2Slice";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import ConversationStart from "./pages/ConversationStart";
import InterpreterNotice, { INTERPRETER_NOTICE_KEY } from "./components/InterpreterNotice";
import PhraseBoard from "../speakingForMe/PhraseBoard";
import { readLastSetup, saveLastSetup, startConversation } from "./setup";
import {
  HANDS_FREE_OFF,
  HANDS_FREE_OWN,
  PRESETS,
  REQUEST_LABELS,
  SITUATIONS_KEPT,
  SITUATIONS_KEY,
  boardForPreset,
  forgetEndedSituations,
  forgetSituation,
  handsFreeAllowed,
  noticeEachTime,
  orderRequests,
  presetById,
  presetProblems,
  presetStartMode,
  rememberSituation,
  situationOf,
} from "./presets";
import { PERSONAL_DEVICE_KEYS, clearPersonalDeviceData } from "../account/deviceOwner";
import { resetPreferencesForTests } from "../preferences/store";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

const api = vi.hoisted(() => ({ createConversation: vi.fn() }));
const recognizer = vi.hoisted(() => ({ props: null, api: null }));
const landmarker = vi.hoisted(() => ({ api: null }));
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
  createConversation: api.createConversation,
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
      { id: "m1", phrase_set: "mine", text: "My name is Dana.", label: null, own: true, favourite: false },
      { id: "g1", phrase_set: "general", text: "Thank you.", label: null, own: false, favourite: false },
      { id: "d1", phrase_set: "doctor", text: "I have an appointment.", label: null, own: false, favourite: false },
      { id: "p1", phrase_set: "pharmacy", text: "How often should I take this?", label: null, own: false, favourite: false },
    ];
    const requests = REQUEST_LABELS.map((label, i) => ({
      id: `r${i}`, phrase_set: "repair", text: `${label}, please.`, label, own: false, favourite: false,
    }));
    return Promise.resolve({ items: options.repair ? [...board, ...requests] : board });
  },
}));
vi.mock("../signInput/useSignRecognizer", () => ({
  default: (props) => {
    recognizer.props = props;
    return recognizer.api;
  },
}));
vi.mock("../landmarks/useLandmarker", () => ({ default: () => landmarker.api }));
vi.mock("../signInput/fingerspell/useFingerspellRecognizer", () => ({ default: () => ({}) }));
vi.mock("../signInput/fingerspell/useSignModels", () => ({ default: () => [], fingerspellingModel: () => null }));
vi.mock("../landmarks/LandmarkerView", () => ({ default: () => null }));
vi.mock("../models/ModelPicker", () => ({ default: () => <span>model picker</span> }));

const health = presetById("healthcare");
const restaurant = presetById("restaurant");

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

/** A conversation on this device. `flags` are this person's; a guest has none. */
async function open({ flags = {}, situation = null, startWith = null, guest = false, guestFlags = {} } = {}) {
  const store = configureStore({
    reducer: {
      conversationV2: reducer,
      flags: () => ({ values: guest ? guestFlags : flags }),
      login: () => ({ isLoggedIn: !guest }),
    },
  });
  render(
    <Provider store={store}>
      <MemoryRouter>
        <ConversationView conversationId="c1" getToken={() => "tok"} situation={situation} startWith={startWith} guest={guest} />
      </MemoryRouter>
    </Provider>
  );
  const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  act(() => ws.serverOpen());
  act(() => ws.serverSend(hello));
  await act(async () => {});
  return ws;
}
const spoken = (ws) => ws.sentJson().filter((m) => m.type === "speak.confirm").map((m) => m.payload);
const tick = (seconds) => {
  for (let i = 0; i < seconds; i++) act(() => vi.advanceTimersByTime(1000));
};
async function openTray() {
  fireEvent.click(screen.getByRole("button", { name: "Sign" }));
  return screen.findByRole("region", { name: "Sign to speak" }, { timeout: 5000 });
}
const clearSign = (text = "water please", gloss = ["water", "please"]) =>
  act(() => recognizer.props.onSentence(text, gloss, { modelVersion: "legacy:7", confidence: 0.95, minConfidence: 0.9, draftId: "d1" }));

let restoreSocket;
beforeEach(() => {
  restoreSocket = installFakeWebSocket();
  localStorage.clear();
  resetPreferencesForTests();
  api.createConversation.mockReset();
  phrasesApi.calls = [];
  phrasesApi.fail = false;
  const fn = () => {};
  recognizer.props = null;
  recognizer.api = {
    onFrame: fn, words: [], pendingCount: 0, lastMiss: null, error: null, signing: false, sending: false,
    send: fn, clear: fn, reset: fn, undo: fn, remove: fn, choose: fn, confirm: fn, dismissError: fn,
    recognitionMode: "server", fullFace: false,
  };
  landmarker.api = { isActive: false, status: "idle", start: vi.fn(), stop: vi.fn() };
});
afterEach(() => {
  vi.useRealTimers();
  restoreSocket();
  localStorage.clear();
});

describe("the presets are data", () => {
  it("six situations, each one usable as it is written", () => {
    expect(PRESETS.map((p) => p.id)).toEqual(["healthcare", "restaurant", "work", "travel", "education", "shopping"]);
    PRESETS.forEach((p) => expect({ id: p.id, problems: presetProblems(p) }).toEqual({ id: p.id, problems: [] }));
    expect(new Set(PRESETS.map((p) => p.name)).size).toBe(PRESETS.length);
  });

  it("cannot be changed while the app runs", () => {
    expect(Object.isFrozen(PRESETS)).toBe(true);
    expect(Object.isFrozen(health)).toBe(true);
    expect(Object.isFrozen(health.phrases)).toBe(true);
    expect(() => {
      "use strict";
      health.handsFree = HANDS_FREE_OWN;
    }).toThrow();
    expect(health.handsFree).toBe(HANDS_FREE_OFF);
  });

  it("the check finds what is wrong with a preset", () => {
    expect(presetProblems(null)).toEqual(["not a preset"]);
    const bad = presetProblems({
      id: "Health care",
      name: " ",
      where: "x",
      startWith: "signs",
      handsFree: "on",
      interpreterNotice: "never",
      phraseSets: ["secrets"],
      requests: ["Slower", "Slower", "Shout"],
      phrases: ["Hello.", "hello", ""],
    });
    expect(bad.join("\n")).toMatch(/id must be/);
    expect(bad.join("\n")).toMatch(/name is missing/);
    expect(bad.join("\n")).toMatch(/startWith must be one of captions, type, phrases/);
    expect(bad.join("\n")).toMatch(/a preset cannot switch it on/);
    expect(bad.join("\n")).toMatch(/interpreterNotice/);
    expect(bad.join("\n")).toMatch(/built-in sets/);
    expect(bad.join("\n")).toMatch(/built-in quick requests/);
    expect(bad.join("\n")).toMatch(/named twice/);
    expect(bad.join("\n")).toMatch(/an empty phrase/);
    expect(bad.join("\n")).toMatch(/there twice/);
  });

  it("no ready sentence names an identity, a condition, a medicine, an allergy or an account", () => {
    const facts = /\b(i am (deaf|hard of hearing|blind|disabled)|allerg|diagnos|i (take|am on)\b|i have (no|an?|been) (allerg|condition|illness|disab|insurance|account|pain|diagnos)|my (medication|medicine|account|condition|name is))/i;
    // the check itself: it knows a stated fact from a question
    expect(facts.test("I am Deaf.")).toBe(true);
    expect(facts.test("I have no allergies.")).toBe(true);
    expect(facts.test("I take insulin.")).toBe(true);
    expect(facts.test("Could I have a receipt, please?")).toBe(false);
    PRESETS.forEach((p) => p.phrases.forEach((phrase) => expect({ phrase, fact: facts.test(phrase) }).toEqual({ phrase, fact: false })));
  });

  it("a preset opens with captions, typing or phrases, never with the camera", () => {
    PRESETS.forEach((p) => expect(["captions", "type", "phrases"]).toContain(presetStartMode(p)));
    expect(presetStartMode({ startWith: "signs" })).toBeNull();
    expect(presetStartMode(null)).toBeNull();
  });
});

describe("speaking by itself (hands-free)", () => {
  it("no preset can switch it on; health care switches it off", () => {
    PRESETS.forEach((p) => expect([HANDS_FREE_OWN, HANDS_FREE_OFF]).toContain(p.handsFree));
    expect(health.handsFree).toBe(HANDS_FREE_OFF);
    expect(handsFreeAllowed(health)).toBe(false);
    expect(handsFreeAllowed(restaurant)).toBe(true);
    // no situation: the person's own setting decides
    expect(handsFreeAllowed(null)).toBe(true);
    // anything that is not "own" is off: a value that would mean "on" does not exist
    ["on", true, "always", undefined, null, 1].forEach((value) => expect(handsFreeAllowed({ handsFree: value })).toBe(false));
  });

  it("health care: a clear sign waits for a tap although the person's own setting is on, and the setting stays", async () => {
    localStorage.setItem("tm_conv_sign_autospeak", "1"); // the person's own choice
    const ws = await open({ flags: { sign_input: true, situation_presets: true }, situation: "healthcare" });
    const tray = await openTray();
    const toggle = within(tray).getByRole("switch");
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeDisabled();
    expect(within(tray).getByRole("note").textContent).toMatch(/^Health care: on this device nothing is spoken by itself in this conversation\. Tap Speak each time\./);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    clearSign();
    expect(within(tray).queryByText(/Speaking in/)).toBeNull();
    tick(10);
    expect(spoken(ws)).toHaveLength(0);
    // a tap on the switch changes nothing, here or in what is kept
    fireEvent.click(toggle);
    expect(localStorage.getItem("tm_conv_sign_autospeak")).toBe("1");
    // the person's own tap speaks, and it is not marked as spoken by itself
    fireEvent.click(within(tray).getByRole("button", { name: /Speak/ }));
    expect(spoken(ws)).toHaveLength(1);
    expect(spoken(ws)[0]).toMatchObject({ text: "water please", modality: "sign" });
    expect(spoken(ws)[0].auto_spoken).toBeUndefined();
  });

  it("another situation leaves it to the person: their own setting works as before", async () => {
    localStorage.setItem("tm_conv_sign_autospeak", "1");
    const ws = await open({ flags: { sign_input: true, situation_presets: true }, situation: "restaurant" });
    const tray = await openTray();
    expect(within(tray).getByRole("switch")).toBeChecked();
    expect(within(tray).queryByRole("note")).toBeNull();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    clearSign();
    tick(3);
    expect(spoken(ws)[0]).toMatchObject({ text: "water please", auto_spoken: true });
  });

  it("a preset never turns it on for someone who has it off", async () => {
    for (const p of PRESETS) {
      localStorage.clear();
      const ws = await open({ flags: { sign_input: true, situation_presets: true }, situation: p.id });
      const tray = await openTray();
      expect(within(tray).getByRole("switch")).not.toBeChecked();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      clearSign();
      tick(5);
      expect({ preset: p.id, spoken: spoken(ws).length }).toEqual({ preset: p.id, spoken: 0 });
      expect(localStorage.getItem("tm_conv_sign_autospeak")).toBeNull();
      vi.useRealTimers();
      document.body.innerHTML = "";
    }
  });

  it("health care holds when the flag is off or not known yet: nothing is spoken by itself, and the tray says so (R57-W1)", async () => {
    // A situation is only kept by a device that had the flag when the conversation started. The
    // flags may not have loaded (no connection), or the flag was turned off since: the rule the
    // person was told about at the start does not go away without a word.
    localStorage.setItem("tm_conv_sign_autospeak", "1");
    const ws = await open({ flags: { sign_input: true }, situation: "healthcare" });
    const tray = await openTray();
    const toggle = within(tray).getByRole("switch");
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeDisabled();
    expect(within(tray).getByRole("note").textContent).toMatch(/^Health care: on this device nothing is spoken by itself/);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    clearSign();
    tick(10);
    expect(spoken(ws)).toHaveLength(0);
    expect(localStorage.getItem("tm_conv_sign_autospeak")).toBe("1");
    fireEvent.click(within(tray).getByRole("button", { name: /Speak/ }));
    expect(spoken(ws)).toHaveLength(1);
    expect(spoken(ws)[0].auto_spoken).toBeUndefined();
  });

  it("with the flag off another kept situation changes nothing", async () => {
    localStorage.setItem("tm_conv_sign_autospeak", "1");
    const ws = await open({ flags: { sign_input: true }, situation: "restaurant" });
    const tray = await openTray();
    expect(within(tray).getByRole("switch")).toBeChecked();
    expect(within(tray).queryByRole("note")).toBeNull();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    clearSign();
    tick(3);
    expect(spoken(ws)[0]).toMatchObject({ auto_spoken: true });
  });
});

describe("phrases and quick requests in the situation's order", () => {
  const item = (id, set, text, over = {}) => ({ id, phrase_set: set, text, label: null, own: false, favourite: false, ...over });
  const items = [
    item("m1", "mine", "My name is Dana.", { own: true }),
    item("h1", "health care", "My own sentence for the doctor.", { own: true }),
    item("g1", "general", "Thank you."),
    item("d1", "doctor", "I have an appointment."),
    item("d2", "doctor", "Please write down the date and time."),
    item("p1", "pharmacy", "How often should I take this?"),
  ];

  it("the situation's set first (the person's own of that name, then the ready sentences), then the named sets, then the rest", () => {
    const board = boardForPreset(items, health);
    expect(board.slice(0, 2).map((p) => [p.id, p.phrase_set])).toEqual([
      ["h1", "Health care"],
      ["situation:healthcare:0", "Health care"],
    ]);
    // a sentence already on the board is not there twice
    expect(board.filter((p) => p.text === "Please write down the date and time.").map((p) => p.id)).toEqual(["d2"]);
    const sets = [...new Set(board.map((p) => p.phrase_set))];
    expect(sets).toEqual(["Health care", "doctor", "pharmacy", "mine", "general"]);
    // nothing of the person's is taken away, and their list is not changed
    items.forEach((p) => expect(board.some((b) => b.id === p.id)).toBe(true));
    expect(items[1].phrase_set).toBe("health care");
    expect(board.filter((p) => p.situation).length).toBe(health.phrases.length - 1);
  });

  it("without a situation the board is the list as it came", () => {
    expect(boardForPreset(items, null)).toBe(items);
    expect(orderRequests(items, null)).toBe(items);
  });

  it("works with nothing loaded: the ready sentences are on the device", () => {
    expect(boardForPreset([], restaurant).map((p) => p.text)).toEqual(restaurant.phrases);
  });

  it("the board opens on the situation's set, and the person can choose another", () => {
    render(
      <MemoryRouter>
        <PhraseBoard phrases={boardForPreset([{ ...items[0], favourite: true }, ...items.slice(1)], health)} openWith={health.name} large onSpeak={() => {}} />
      </MemoryRouter>
    );
    const sets = within(screen.getByRole("group", { name: "Phrase sets" })).getAllByRole("button");
    expect(sets.map((b) => b.textContent.trim())).toEqual(["Favourites", "Health care", "Doctor", "Pharmacy", "My phrases", "Everyday"]);
    expect(screen.getByRole("button", { name: "Health care" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: `Say: ${health.phrases[0]}` })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Doctor" }));
    expect(screen.getByRole("button", { name: "Doctor" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: `Say: ${health.phrases[0]}` })).toBeNull();
  });

  it("the quick requests: the person's own first, then the preset's order, then the others as they were", () => {
    const requests = [
      item("own", "repair", "Please wave to get my attention.", { own: true }),
      ...REQUEST_LABELS.map((label, i) => item(`r${i}`, "repair", `${label}.`, { label })),
    ];
    expect(orderRequests(requests, health).map((p) => p.label || p.id)).toEqual([
      "own", "Interpreter", "Write it down", "Say it again", "Slower", "Face me", "One moment", "I want to answer",
    ]);
    expect(orderRequests(requests, health)).toHaveLength(requests.length);
  });

  it("in a conversation: restaurant opens on its sentences; one is said as words, without an id that names the place", async () => {
    const ws = await open({ flags: { workspace: true, phrase_board: true, situation_presets: true }, situation: "restaurant", startWith: "phrases" });
    expect(screen.getByRole("button", { name: "Restaurant" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Say: A table, please." }));
    expect(spoken(ws)).toHaveLength(1);
    expect(spoken(ws)[0]).toMatchObject({ text: "A table, please.", modality: "quick_phrase" });
    expect(spoken(ws)[0]).not.toHaveProperty("phrase_id");
    expect(JSON.stringify(ws.sentJson())).not.toMatch(/restaurant|situation/i);
    // one of the person's phrases keeps its id
    fireEvent.click(screen.getByRole("button", { name: "My phrases" }));
    fireEvent.click(screen.getByRole("button", { name: "Say: My name is Dana." }));
    expect(spoken(ws)[1]).toMatchObject({ text: "My name is Dana.", phrase_id: "m1" });
  });

  it("in a conversation: the ready sentences are there when the phrases cannot be loaded", async () => {
    phrasesApi.fail = true;
    await open({ flags: { workspace: true, phrase_board: true, situation_presets: true }, situation: "shopping", startWith: "phrases" });
    expect(screen.getByRole("button", { name: "Say: How much is this?" })).toBeTruthy();
  });

  it("in a conversation: health care asks for the interpreter first; no situation keeps the usual order", async () => {
    const labels = () =>
      within(screen.getByRole("group", { name: "Quick requests" }))
        .getAllByRole("button")
        .map((b) => b.querySelector(".conv-requests__label")?.textContent);
    await open({ flags: { phrase_board: true, situation_presets: true }, situation: "healthcare" });
    expect(labels().slice(0, 4)).toEqual(["Interpreter", "Write it down", "Say it again", "Slower"]);
    document.body.innerHTML = "";
    await open({ flags: { phrase_board: true, situation_presets: true } });
    expect(labels()).toEqual(REQUEST_LABELS);
  });

  it("a person who joined by code has no situation", async () => {
    await open({ flags: { phrase_board: true, situation_presets: true }, situation: "healthcare", guest: true });
    expect(screen.queryByRole("button", { name: "Health care" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/Health care/);
  });

  it("nor when the device they joined on has the flags of a person signed in there (R57-T1)", async () => {
    // Someone with an account can join another person's conversation by its code. Their device
    // has their flags; the conversation is still not one they started, so it has no situation.
    const mine = { phrase_board: true, situation_presets: true };
    localStorage.setItem(INTERPRETER_NOTICE_KEY, "1"); // the reminder was closed before on this device
    await open({ flags: mine, situation: "healthcare" });
    expect(screen.getByText(/does not replace one/i)).toBeTruthy(); // started here: whole all the same
    cleanup();
    await open({ guestFlags: mine, situation: "healthcare", guest: true });
    expect(screen.queryByText(/does not replace one/i)).toBeNull();
    expect(document.body.textContent).not.toMatch(/Health care/);
  });

  it("with the flag off a kept situation is not applied: the usual order, the reminder as it was left, no sentences of the place (R61-T1)", async () => {
    // Without the flag one thing of a kept situation holds: in health care nothing is spoken by
    // itself (R57-W1, tested above). Nothing else a situation changes may come with it.
    const labels = () =>
      within(screen.getByRole("group", { name: "Quick requests" }))
        .getAllByRole("button")
        .map((b) => b.querySelector(".conv-requests__label")?.textContent);
    localStorage.setItem(INTERPRETER_NOTICE_KEY, "1"); // the reminder was closed before on this device
    await open({ flags: { phrase_board: true }, situation: "healthcare" });
    expect(labels()).toEqual(REQUEST_LABELS);
    expect(screen.queryByText(/does not replace one/i)).toBeNull();
    expect(screen.getByText(/interpreter is best/i)).toBeTruthy();
    cleanup();
    await open({ flags: { workspace: true, phrase_board: true }, situation: "restaurant", startWith: "phrases" });
    const sets = within(screen.getByRole("group", { name: "Phrase sets" })).getAllByRole("button").map((b) => b.textContent.trim());
    expect(sets).toContain("My phrases");
    expect(sets).not.toContain("Restaurant");
    expect(screen.queryByRole("button", { name: "Say: A table, please." })).toBeNull();
    expect(screen.getByRole("button", { name: "Say: My name is Dana." })).toBeTruthy();
  });
});

describe("the reminder about interpreters", () => {
  it("only health care shows it whole each time", () => {
    expect(PRESETS.filter(noticeEachTime).map((p) => p.id)).toEqual(["healthcare"]);
    expect(noticeEachTime(null)).toBe(false);
  });

  it("each time: whole although it was closed before; closing it is for this conversation and is not remembered", () => {
    localStorage.setItem(INTERPRETER_NOTICE_KEY, "1");
    function Held() {
      const [folded, setFolded] = React.useState(false);
      return <InterpreterNotice eachTime folded={folded} onFold={() => setFolded(true)} onAsk={() => {}} />;
    }
    const { unmount } = render(<Held />);
    expect(screen.getByText(/does not replace one/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /close/i }));
    expect(screen.queryByText(/does not replace one/i)).toBeNull();
    expect(screen.getByRole("note").textContent).toMatch(/interpreter is best/i);
    expect(screen.getByRole("button", { name: /ask for an interpreter/i })).toBeTruthy();
    unmount();
    // never closed before: closing it in such a conversation does not close it for the others
    localStorage.clear();
    render(<Held />);
    fireEvent.click(screen.getByRole("button", { name: /close/i }));
    expect(localStorage.getItem(INTERPRETER_NOTICE_KEY)).toBeNull();
  });

  it("in a conversation: whole in health care, the one line elsewhere when it was closed before", async () => {
    localStorage.setItem(INTERPRETER_NOTICE_KEY, "1");
    await open({ flags: { situation_presets: true }, situation: "healthcare" });
    expect(screen.getByText(/does not replace one/i)).toBeTruthy();
    document.body.innerHTML = "";
    await open({ flags: { situation_presets: true }, situation: "work" });
    expect(screen.queryByText(/does not replace one/i)).toBeNull();
    expect(screen.getByText(/interpreter is best/i)).toBeTruthy();
  });
});

describe("the situation stays on this device", () => {
  it("is kept per conversation, for at most twenty, and only as two ids", () => {
    expect(situationOf("c1")).toBeNull();
    rememberSituation("c1", "healthcare");
    rememberSituation("c2", "work");
    expect(situationOf("c1")).toBe("healthcare");
    expect(localStorage.getItem(SITUATIONS_KEY)).toBe('[["c1","healthcare"],["c2","work"]]');
    rememberSituation("c1", "travel"); // started again differently: one entry, the newest
    expect(JSON.parse(localStorage.getItem(SITUATIONS_KEY))).toEqual([["c2", "work"], ["c1", "travel"]]);
    for (let i = 0; i < SITUATIONS_KEPT + 5; i++) rememberSituation(`n${i}`, "shopping");
    expect(JSON.parse(localStorage.getItem(SITUATIONS_KEY))).toHaveLength(SITUATIONS_KEPT);
    expect(situationOf("c1")).toBeNull();
    forgetSituation(`n${SITUATIONS_KEPT + 4}`);
    expect(JSON.parse(localStorage.getItem(SITUATIONS_KEY))).toHaveLength(SITUATIONS_KEPT - 1);
  });

  it("refuses what it does not know, and reads nothing from a damaged entry", () => {
    rememberSituation("c1", "casino");
    rememberSituation("", "work");
    rememberSituation(7, "work");
    expect(localStorage.getItem(SITUATIONS_KEY)).toBeNull();
    localStorage.setItem(SITUATIONS_KEY, "{not json");
    expect(situationOf("c1")).toBeNull();
    localStorage.setItem(SITUATIONS_KEY, JSON.stringify([["c1", "casino"], "x", ["c2"], ["c3", "work"]]));
    expect(situationOf("c1")).toBeNull();
    expect(situationOf("c3")).toBe("work");
    forgetSituation("c3");
    expect(localStorage.getItem(SITUATIONS_KEY)).toBeNull();
  });

  it("goes when the person signs out or someone else signs in on the device", () => {
    expect(PERSONAL_DEVICE_KEYS).toContain(SITUATIONS_KEY);
    rememberSituation("c1", "healthcare");
    clearPersonalDeviceData();
    expect(localStorage.getItem(SITUATIONS_KEY)).toBeNull();
  });

  it("goes for a conversation the server lists as ended, and for no other (R57-W3)", () => {
    rememberSituation("ended-elsewhere", "healthcare");
    rememberSituation("still-open", "healthcare");
    rememberSituation("not-in-the-list", "travel");
    forgetEndedSituations([
      { id: "ended-elsewhere", status: "ended" },
      { id: "still-open", status: "open" },
      { id: "never-had-one", status: "ended" },
      null,
    ]);
    expect(situationOf("ended-elsewhere")).toBeNull();
    expect(situationOf("still-open")).toBe("healthcare");
    expect(situationOf("not-in-the-list")).toBe("travel");
    // a list that could not be read changes nothing
    forgetEndedSituations(undefined);
    forgetEndedSituations({ items: [] });
    expect(situationOf("still-open")).toBe("healthcare");
  });

  it("starting: the request to the server is the same with and without a situation", async () => {
    api.createConversation.mockResolvedValue({ id: "c9", join_code: "ABC123", join_code_expires_at: "later" });
    const setup = { role: "primary", mode: "two_device", plainLanguage: false, location: null };
    const plain = await startConversation(setup, { remember: true });
    const withIt = await startConversation(setup, { remember: true, situation: "healthcare" });
    expect(api.createConversation.mock.calls[1]).toEqual(api.createConversation.mock.calls[0]);
    expect(JSON.stringify(api.createConversation.mock.calls[1])).not.toMatch(/health|situation/i);
    expect(plain.state).toEqual({ joinCode: "ABC123", expiresAt: "later" });
    expect(withIt.state).toEqual({ joinCode: "ABC123", expiresAt: "later", startWith: "captions", situation: "healthcare" });
    expect(situationOf("c9")).toBe("healthcare");
    // not part of what is remembered for next time
    expect(JSON.stringify(readLastSetup())).not.toMatch(/health|situation/i);
    // what the person asked to open with wins over the preset's; an unknown situation is none
    expect((await startConversation(setup, { situation: "restaurant", startWith: "type" })).state.startWith).toBe("type");
    expect((await startConversation(setup, { situation: "casino" })).state).toEqual({ joinCode: "ABC123", expiresAt: "later" });
  });

  it("is not kept once the conversation has ended", async () => {
    rememberSituation("c1", "healthcare");
    const ws = await open({ flags: { situation_presets: true }, situation: "healthcare" });
    expect(situationOf("c1")).toBe("healthcare");
    act(() => ws.serverSend({ id: "e", type: "conversation.ended", conversation_id: "c1", payload: {} }));
    await act(async () => {});
    expect(situationOf("c1")).toBeNull();
  });
});

describe("the setup page", () => {
  function Arrived() {
    const location = useLocation();
    return <p data-testid="arrived">{JSON.stringify(location.state)}</p>;
  }
  const renderPage = (flags) =>
    renderWithProviders(
      <Routes>
        <Route path="/conversation" element={<ConversationStart />} />
        <Route path="/conversation/:id" element={<Arrived />} />
      </Routes>,
      { route: "/conversation", preloadedState: { flags: flagsState(flags) } }
    );
  const start = () =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });

  it("with the flag off there is no such question, and nothing is kept", async () => {
    api.createConversation.mockResolvedValue({ id: "c1" });
    renderPage({ workspace: true });
    expect(screen.queryByRole("radiogroup", { name: /What is it for/ })).toBeNull();
    expect(document.body.textContent).not.toMatch(/Health care/);
    await start();
    expect(screen.getByTestId("arrived").textContent).toBe("null");
    expect(localStorage.getItem(SITUATIONS_KEY)).toBeNull();
  });

  it("the question is optional: nothing is chosen, and starting is as before", async () => {
    api.createConversation.mockResolvedValue({ id: "c1" });
    renderPage({ workspace: true, situation_presets: true });
    const group = screen.getByRole("radiogroup", { name: "What is it for? (optional)" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((r) => r.closest("label").textContent)).toEqual([
      "Nothing special", "Health care", "Restaurant", "Work", "Travel", "Education", "Shopping",
    ]);
    expect(radios[0].checked).toBe(true);
    expect(screen.getByRole("status").textContent).toMatch(/You can leave it out/);
    await start();
    expect(api.createConversation).toHaveBeenCalledWith({ mode: "same_device", owner_role: "primary", settings: { plain_language: false } });
    expect(screen.getByTestId("arrived").textContent).toBe("null");
    expect(localStorage.getItem(SITUATIONS_KEY)).toBeNull();
  });

  it("health care: the page says before the start what will be different, and the server is told nothing", async () => {
    api.createConversation.mockResolvedValue({ id: "c7" });
    renderPage({ workspace: true, phrase_board: true, situation_presets: true });
    fireEvent.click(screen.getByRole("radio", { name: "Health care" }));
    const about = screen.getByRole("status").textContent;
    expect(about).toMatch(/Health care: Doctor, hospital, dentist, pharmacy/);
    expect(about).toMatch(/The microphone starts only when you tap Start listening/);
    expect(about).toMatch(/On this device nothing is spoken by itself in this conversation\. If you sign, you tap Speak each time\. Your own setting stays as it is/);
    expect(about).toMatch(/The reminder about interpreters is shown whole at the start/);
    expect(about).toMatch(/The quick requests come in an order that fits/);
    expect(about).toMatch(/kept on this device only, for this conversation\. It is not sent to TalkMotion/);
    await start();
    expect(api.createConversation).toHaveBeenCalledWith({ mode: "same_device", owner_role: "primary", settings: { plain_language: false } });
    expect(JSON.parse(screen.getByTestId("arrived").textContent)).toEqual({ startWith: "captions", situation: "healthcare" });
    expect(situationOf("c7")).toBe("healthcare");
  });

  it("another situation does not claim what it does not do; choosing 'Nothing special' takes it back", async () => {
    api.createConversation.mockResolvedValue({ id: "c8" });
    renderPage({ workspace: true, situation_presets: true });
    fireEvent.click(screen.getByRole("radio", { name: "Restaurant" }));
    const about = screen.getByRole("status").textContent;
    expect(about).toMatch(/It opens on your phrases/);
    expect(about).toMatch(/A table, please\./);
    expect(about).not.toMatch(/Nothing is spoken by itself|shown whole|quick requests/);
    fireEvent.click(screen.getByRole("radio", { name: "Nothing special" }));
    await start();
    expect(screen.getByTestId("arrived").textContent).toBe("null");
    expect(localStorage.getItem(SITUATIONS_KEY)).toBeNull();
  });

  it("is never taken from last time", async () => {
    api.createConversation.mockResolvedValue({ id: "c1" });
    saveLastSetup({ role: "partner", mode: "two_device", plainLanguage: false, location: null });
    const first = renderPage({ workspace: true, situation_presets: true });
    fireEvent.click(screen.getByRole("radio", { name: "Travel" }));
    await start();
    first.unmount();
    renderPage({ workspace: true, situation_presets: true });
    expect(screen.getByRole("radio", { name: /Two phones/ }).checked).toBe(true); // the setup is from last time
    expect(screen.getByRole("radio", { name: "Nothing special" }).checked).toBe(true); // the situation is not
    expect(localStorage.getItem("tm_conv_last_setup")).not.toMatch(/travel|situation/i);
  });
});
