/**
 * Signing to the camera when a sign is not recognised (Deaf-first WP16, flag sign_screen;
 * TM-SIGN-001). A sentence that lost a sign can say the opposite of what was signed, so the sign
 * keeps its place, the person decides about it, and nothing is sent or spoken by itself meanwhile.
 */
import "../videoSubtitles/testI18n";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import { FLAG_NAMES, envDefaults } from "../../config/flags";
import { CONFIDENCE_FIRM, clearEnough, glossOf, initialSentence, sentenceReducer } from "./sentence";
import useSignRecognizer from "./useSignRecognizer";
import SentenceChips from "./SentenceChips";
import UnknownSign from "./UnknownSign";
import SignWordsPanel from "./SignWordsPanel";
import SignToSpeechPanel from "../translator/SignToSpeechPanel";

const camera = vi.hoisted(() => ({ props: null }));
vi.mock("../landmarks/useLandmarker", () => ({
  default: (props) => {
    camera.props = props;
    return { isActive: true, status: "running", start: vi.fn(), stop: camera.stop, handsVisible: true, devices: [] };
  },
}));
vi.mock("../landmarks/LandmarkerView", () => ({ default: () => null }));
vi.mock("../models/ModelPicker", () => ({ default: () => <span>model picker</span> }));
vi.mock("./useBrowserModel", () => ({ default: () => ({ status: "server", ready: false, predict: vi.fn(), legacyInput: null }) }));
const server = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../../api/rpc", () => ({
  rpc: (...args) => server.rpc(...args),
  hasRpc: () => true,
  sessionToken: () => "tok",
  rpcErrorMessage: (err, fallback) => err?.message || fallback,
}));

const NOT = [{ word: "not", confidence: 0.2 }, { word: "go", confidence: 0.15 }, { word: "no", confidence: 0.1 }];
const sure = (word) => [{ word, confidence: 0.9 }];

/** Runs answers through the reducer: [requestId, predictions]. */
const after = (state, answers, more = { keepUnknown: true }) =>
  answers.reduce((s, [requestId, predictions]) => {
    const asked = s.pending.includes(requestId) ? s : sentenceReducer(s, { type: "requested", generation: s.generation, requestId });
    return sentenceReducer(asked, { type: "predicted", generation: s.generation, requestId, predictions, ...more });
  }, state);
const shape = (s) => s.words.map((w) => w.word || "?").join(" ");

beforeEach(() => {
  camera.stop = vi.fn();
  server.rpc.mockReset();
  localStorage.clear();
});
afterEach(() => localStorage.clear());

describe("a sign that was not recognised keeps its place", () => {
  it("stands where it was signed, with the guesses, and is not in the gloss", () => {
    const s = after(initialSentence, [[1, sure("I")], [2, NOT], [3, sure("agree")]]);
    expect(shape(s)).toBe("I ? agree");
    expect(s.words[1]).toMatchObject({ status: "unknown", word: null, alternatives: NOT });
    expect(glossOf(s)).toEqual(["I", "agree"]);
  });

  it("without the flag it is a miss, as before", () => {
    const s = after(initialSentence, [[1, sure("I")], [2, NOT], [3, sure("agree")]], {});
    expect(shape(s)).toBe("I agree");
    expect(s.lastMiss.best.word).toBe("not");
  });

  it("an answer that never came keeps the place too, with no guesses", () => {
    let s = after(initialSentence, [[1, sure("I")]]);
    s = sentenceReducer(s, { type: "requested", generation: 0, requestId: 2 });
    s = sentenceReducer(s, { type: "failed", generation: 0, requestId: 2, message: "timeout", keepUnknown: true });
    expect(shape(s)).toBe("I ?");
    expect(s.words[1].alternatives).toEqual([]);
    expect(s.error).toBe("timeout");
  });

  it("answers that come in another order are put in the order of the signs", () => {
    let s = [1, 2, 3].reduce((x, requestId) => sentenceReducer(x, { type: "requested", generation: 0, requestId }), initialSentence);
    s = after(s, [[3, sure("agree")], [1, sure("I")], [2, NOT]]);
    expect(shape(s)).toBe("I ? agree");
  });

  it("choosing a guess puts it in that place", () => {
    let s = after(initialSentence, [[1, sure("I")], [2, NOT], [3, sure("agree")]]);
    s = sentenceReducer(s, { type: "choose", id: s.words[1].id, word: "not" });
    expect(glossOf(s)).toEqual(["I", "not", "agree"]);
    expect(s.words[1].alternatives.map((a) => a.word)).toEqual(["go", "no"]);
  });

  it("signed again, the next sign takes its place, not one that was already being recognised", () => {
    let s = after(initialSentence, [[1, NOT], [2, sure("agree")]]);
    s = sentenceReducer(s, { type: "requested", generation: 0, requestId: 3 });
    s = sentenceReducer(s, { type: "again", id: s.words[0].id });
    s = after(s, [[3, sure("today")]]);
    expect(shape(s)).toBe("? agree today");
    s = after(s, [[4, sure("not")]]);
    expect(shape(s)).toBe("not agree today");
    s = after(s, [[5, sure("please")]]);
    expect(shape(s)).toBe("not agree today please");
  });

  it("not recognised again: the place stays, with the new guesses, and the next sign goes to the end", () => {
    let s = after(initialSentence, [[1, NOT], [2, sure("agree")]]);
    s = sentenceReducer(s, { type: "again", id: s.words[0].id });
    s = after(s, [[3, [{ word: "never", confidence: 0.3 }]]]);
    expect(shape(s)).toBe("? agree");
    expect(s.words[0].alternatives.map((a) => a.word)).toEqual(["never"]);
    expect(shape(after(s, [[4, sure("today")]]))).toBe("? agree today");
  });

  it("left out, chosen or asked twice: the next sign goes to the end", () => {
    const start = after(initialSentence, [[1, NOT], [2, sure("agree")]]);
    const { id } = start.words[0];
    const again = sentenceReducer(start, { type: "again", id });
    for (const action of [{ type: "remove", id }, { type: "choose", id, word: "not" }, { type: "again", id }]) {
      const s = after(sentenceReducer(again, action), [[3, sure("today")]]);
      expect(shape(s).endsWith("agree today"), action.type).toBe(true);
    }
  });
});

describe("clear enough to be spoken by itself", () => {
  it("never with a sign missing", () => {
    expect(clearEnough({ minConfidence: 0.99 })).toBe(true);
    expect(clearEnough({ minConfidence: 0.99, leftOut: 1 })).toBe(false);
  });
  it("a model can ask for more than the usual threshold, not for less", () => {
    expect(clearEnough({ minConfidence: 0.8, firm: 0.9 })).toBe(false);
    expect(clearEnough({ minConfidence: CONFIDENCE_FIRM - 0.01, firm: 0.1 })).toBe(false);
  });
});

const hand = (x) => ({ rightHandLandmarks: [{ x, y: 0.5, z: 0 }] });
let t = 0;
const signOnce = (onFrame) => act(() => {
  for (let i = 0; i < 14; i += 1) onFrame(hand(0.2 + i * 0.02), { timestamp: (t += 33) });
  for (let i = 0; i < 8; i += 1) onFrame(hand(0.46), { timestamp: (t += 33) });
});
const handsDown = (onFrame) => act(() => {
  for (let i = 0; i < 70; i += 1) onFrame({ poseLandmarks: [] }, { timestamp: (t += 33) });
});
const answersInTurn = (...list) => server.rpc.mockImplementation(async (name) => (name === "translateGestureSample" ? { predictions: list.shift() } : { text: "" }));

describe("sending", () => {
  const use = (keepUnknown = true) => {
    const onSentence = vi.fn();
    const hook = renderHook(() => useSignRecognizer({ modelId: "7", autoSend: true, idleMs: 400, onSentence, toEnglish: async () => null, keepUnknown }));
    return { onSentence, rec: () => hook.result.current };
  };
  const settled = (rec, words) => waitFor(() => {
    expect(rec().words.map((w) => w.word || "?").join(" ")).toBe(words);
    expect(rec().pendingCount).toBe(0);
  });

  it("hands down does not send a sentence with a sign missing; without the flag it did", async () => {
    answersInTurn(sure("I"), NOT, sure("agree"), sure("I"), NOT, sure("agree"));
    const now = use();
    for (let i = 0; i < 3; i += 1) signOnce((...a) => now.rec().onFrame(...a));
    await settled(now.rec, "I ? agree");
    handsDown((...a) => now.rec().onFrame(...a));
    await act(async () => {});
    expect(now.onSentence).not.toHaveBeenCalled();
    expect(now.rec().words).toHaveLength(3);

    const before = use(false);
    for (let i = 0; i < 3; i += 1) signOnce((...a) => before.rec().onFrame(...a));
    await settled(before.rec, "I agree");
    handsDown((...a) => before.rec().onFrame(...a));
    await waitFor(() => expect(before.onSentence).toHaveBeenCalledWith("I agree", ["I", "agree"], expect.any(Object)));
  });

  it("Send sends without what was seen to be missing, and says how much that is", async () => {
    answersInTurn(sure("I"), NOT);
    const { rec, onSentence } = use();
    signOnce((...a) => rec().onFrame(...a));
    signOnce((...a) => rec().onFrame(...a));
    await settled(rec, "I ?");
    act(() => rec().send());
    await waitFor(() => expect(onSentence).toHaveBeenCalled());
    expect(onSentence.mock.calls[0][1]).toEqual(["I"]);
    expect(onSentence.mock.calls[0][2]).toMatchObject({ leftOut: 1, minConfidence: 0.9 });
  });

  it("a sign that turns out not recognised after Send was pressed holds the sentence back", async () => {
    let answer;
    server.rpc.mockImplementationOnce(async () => ({ predictions: sure("agree") })).mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    const { rec, onSentence } = use();
    signOnce((...a) => rec().onFrame(...a));
    await settled(rec, "agree");
    signOnce((...a) => rec().onFrame(...a));
    act(() => rec().send());
    await act(async () => answer({ predictions: NOT }));
    await settled(rec, "agree ?");
    expect(onSentence).not.toHaveBeenCalled();
    act(() => rec().choose(rec().words[1].id, "not"));
    act(() => rec().send());
    await waitFor(() => expect(onSentence).toHaveBeenCalledWith("agree not", ["agree", "not"], expect.not.objectContaining({ leftOut: expect.anything() })));
  });

  it("lowering the hands does not undo a Send that was pressed with one missing", async () => {
    let answer;
    server.rpc.mockImplementationOnce(async () => ({ predictions: NOT })).mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    const { rec, onSentence } = use();
    signOnce((...a) => rec().onFrame(...a));
    await settled(rec, "?");
    signOnce((...a) => rec().onFrame(...a));
    act(() => rec().send());
    handsDown((...a) => rec().onFrame(...a));
    await act(async () => answer({ predictions: sure("agree") }));
    await waitFor(() => expect(onSentence).toHaveBeenCalledWith("agree", ["agree"], expect.objectContaining({ leftOut: 1 })));
  });

  it("nothing but missing signs is not a sentence", async () => {
    answersInTurn(NOT);
    const { rec, onSentence } = use();
    signOnce((...a) => rec().onFrame(...a));
    await settled(rec, "?");
    act(() => rec().send());
    await act(async () => {});
    expect(onSentence).not.toHaveBeenCalled();
    expect(rec().words).toHaveLength(1);
  });
});

describe("what the person sees", () => {
  const words = [
    { id: 1, word: "I", confidence: 0.9, status: "firm", alternatives: [] },
    { id: 2, word: null, confidence: 0, status: "unknown", alternatives: NOT },
    { id: 3, word: "agree", confidence: 0.5, status: "tentative", alternatives: [] },
  ];
  const show = (props = {}) => {
    const on = { onChoose: vi.fn(), onAgain: vi.fn(), onRemove: vi.fn() };
    renderWithProviders(<UnknownSign words={words} cameraOn {...on} {...props} />);
    return on;
  };

  it("says it in words, says where, and offers three ways on", () => {
    const on = show();
    const box = screen.getByRole("region", { name: "A sign that was not recognised" });
    expect(box).toHaveTextContent("I didn't recognise that sign.");
    expect(box).toHaveTextContent("It comes after “I”.");
    expect(box).toHaveTextContent("The sentence is not sent by itself while a sign is missing.");
    const guesses = within(box).getByRole("group", { name: "Was it one of these? They are guesses." });
    expect(within(guesses).getAllByRole("button").map((b) => b.textContent)).toEqual(["not", "go", "no"]);
    fireEvent.click(within(guesses).getByRole("button", { name: "not" }));
    expect(on.onChoose).toHaveBeenCalledWith(2, "not");
    fireEvent.click(within(box).getByRole("button", { name: "Sign it again" }));
    expect(on.onAgain).toHaveBeenCalledWith(2);
    fireEvent.click(within(box).getByRole("button", { name: "Leave it out" }));
    expect(on.onRemove).toHaveBeenCalledWith(2);
    expect(box.textContent).not.toMatch(/%/);
    expect(screen.getByRole("status")).toHaveTextContent("1 not recognised. The sentence waits for you.");
  });

  it("at the start of the sentence it is named by the word after it", () => {
    show({ words: words.slice(1) });
    expect(screen.getByText(/It comes before “agree”\./)).toBeInTheDocument();
  });

  it("while it is signed again it says so and takes the guesses away", () => {
    show({ againId: 2 });
    expect(screen.getByText("Sign it now. It goes in the same place.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "go" })).toBeNull();
    expect(screen.getByRole("button", { name: "Don't sign it again" })).toBeInTheDocument();
  });

  it("with the camera off it cannot be signed again; with no guesses none are offered", () => {
    show({ cameraOn: false, words: [{ ...words[1], alternatives: [] }] });
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Leave it out"]);
    expect(screen.queryByText(/Was it one of these/)).toBeNull();
  });

  it("nothing missing: only the empty live region", () => {
    show({ words: [words[0]] });
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("");
  });

  it("the chips say it in words, and no percentages", async () => {
    const fn = () => {};
    renderWithProviders(<SentenceChips words={words} pendingCount={0} onChoose={fn} onRemove={fn} onConfirm={fn} plain />);
    const sentence = screen.getByLabelText("Sentence so far");
    expect(sentence).toHaveTextContent("Inot recognisedagree?");
    expect(screen.getByRole("button", { name: "I. Choose to change or remove." })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "agree, not sure. Choose to change or remove." }));
    expect(await screen.findByText("Not sure about this one. Check it.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/%/);
  });
});

describe("the two places where people sign", () => {
  const speech = { volume: 1, voices: [], speaking: false };
  const speakDraft = { draft: null, speak: vi.fn(), dismiss: vi.fn() };
  const places = {
    "Conversation Mode": () => <SignWordsPanel onSentence={vi.fn()} toEnglish={async () => null} />,
    Translate: () => <SignToSpeechPanel modelId="7" simple speech={speech} speakDraft={speakDraft} onSentence={vi.fn()} />,
  };
  beforeEach(() => localStorage.setItem("tm_conv_sign_model", "7"));

  for (const [name, panel] of Object.entries(places)) {
    it(`${name}: a sign that is not recognised is said and waits; Send says what it does`, async () => {
      answersInTurn(sure("agree"), NOT);
      renderWithProviders(panel(), { preloadedState: { flags: flagsState({ sign_screen: true }) } });
      expect(screen.getByText(/It recognises some single signs, not whole sentences, and it is often wrong/)).toBeInTheDocument();
      expect(camera.props.points).toBe(false);
      signOnce((...a) => camera.props.onFrame(...a));
      signOnce((...a) => camera.props.onFrame(...a));
      expect(await screen.findByText("I didn't recognise that sign.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /without what is missing/ })).toBeEnabled();
      fireEvent.click(screen.getByRole("button", { name: "not" }));
      expect(screen.queryByText("I didn't recognise that sign.")).toBeNull();
      expect(screen.queryByRole("button", { name: /without what is missing/ })).toBeNull();
    });

    it(`${name}: with nothing but a missing sign there is nothing to send`, async () => {
      answersInTurn(NOT);
      renderWithProviders(panel(), { preloadedState: { flags: flagsState({ sign_screen: true }) } });
      signOnce((...a) => camera.props.onFrame(...a));
      await screen.findByText("I didn't recognise that sign.");
      expect(screen.getByRole("button", { name: /without what is missing/ })).toBeDisabled();
    });

    it(`${name}: without the flag nothing of this is there`, async () => {
      answersInTurn(sure("agree"), NOT);
      renderWithProviders(panel(), { preloadedState: { flags: flagsState({ sign_screen: false }) } });
      signOnce((...a) => camera.props.onFrame(...a));
      signOnce((...a) => camera.props.onFrame(...a));
      await waitFor(() => expect(server.rpc).toHaveBeenCalledTimes(2));
      await act(async () => {});
      expect(screen.queryByText("I didn't recognise that sign.")).toBeNull();
      expect(screen.queryByText(/It recognises some single signs/)).toBeNull();
      expect(camera.props.points).toBe(true);
    });
  }

  it("Conversation Mode: the choice of a model is folded away, open only while there is none", () => {
    const { unmount } = renderWithProviders(places["Conversation Mode"](), { preloadedState: { flags: flagsState({ sign_screen: true }) } });
    expect(screen.getByText("Advanced").closest("details")).not.toHaveAttribute("open");
    unmount();
    localStorage.removeItem("tm_conv_sign_model");
    renderWithProviders(places["Conversation Mode"](), { preloadedState: { flags: flagsState({ sign_screen: true }) } });
    expect(screen.getByText("Advanced").closest("details")).toHaveAttribute("open");
  });

  it("the flag is off unless it is turned on", () => {
    expect(FLAG_NAMES).toContain("sign_screen");
    expect(envDefaults({}).sign_screen).toBe(false);
    expect(envDefaults({ VITE_FLAG_SIGN_SCREEN: "true" }).sign_screen).toBe(true);
  });
});
