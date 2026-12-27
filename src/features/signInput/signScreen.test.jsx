/**
 * Signing to the camera when a sign is not recognised (Deaf-first WP16, flag sign_screen;
 * TM-SIGN-001). A sentence that lost a sign can say the opposite of what was signed, so the sign
 * keeps its place, the person decides about it, and nothing is sent or spoken by itself meanwhile.
 */
import "../videoSubtitles/testI18n";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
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
vi.mock("../landmarks/LandmarkerView", () => ({ default: ({ overlay }) => overlay || null }));
vi.mock("../models/ModelPicker", () => ({ default: () => <span>model picker</span> }));
vi.mock("./useBrowserModel", () => ({ default: () => ({ status: "server", ready: false, predict: vi.fn(), legacyInput: null }) }));
// The shared model: ready and naming its signs when a panel is given one, otherwise off.
vi.mock("./isolated/useSharedSignModel", async (importOriginal) => ({
  ...(await importOriginal()),
  default: (entry) => ({ status: entry ? "ready" : "off", ready: Boolean(entry), predict: vi.fn(async () => []), labels: entry?.labels || [], version: entry?.version || null, thresholds: {} }),
}));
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
    expect(s.words[1].confidence).toBe(0.2); // a guess stays as unsure as it was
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

  it("signed again before an earlier sign was answered: that one still comes after, where it was signed", () => {
    let s = after(initialSentence, [[1, NOT], [2, sure("agree")]]);
    s = sentenceReducer(s, { type: "requested", generation: 0, requestId: 3 });
    s = sentenceReducer(s, { type: "again", id: s.words[0].id });
    s = after(s, [[4, sure("not")]]);
    expect(shape(s)).toBe("not agree");
    expect(s.again).toBeNull(); // done: nothing waits to be signed again
    expect(shape(after(s, [[3, sure("today")]]))).toBe("not agree today");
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
      expect(sentenceReducer(again, action).again, action.type).toBeNull();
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
  it("never when a sign was not recognised, whatever became of it", () => {
    const missed = after(initialSentence, [[1, sure("I")], [2, NOT], [3, sure("agree")]]);
    const { id } = missed.words[1];
    const signedAgain = after(sentenceReducer(missed, { type: "again", id }), [[4, sure("not")]]);
    const guessed = sentenceReducer(missed, { type: "choose", id, word: "not" });
    const out = sentenceReducer(missed, { type: "remove", id });
    expect([missed, signedAgain, guessed, out].map((s) => s.unrecognised)).toEqual([true, true, true, true]);
    expect([missed, signedAgain, guessed, out].map((s) => s.dropped)).toEqual([0, 0, 0, 1]);
    expect(clearEnough({ minConfidence: 0.99, hadUnrecognised: true })).toBe(false);
    // the next sentence starts clean, and a word that was recognised is not counted when it goes
    expect(sentenceReducer(out, { type: "sent" })).toMatchObject({ unrecognised: false, dropped: 0 });
    expect(sentenceReducer(after(initialSentence, [[1, sure("I")]]), { type: "undo" })).toMatchObject({ unrecognised: false, dropped: 0 });
    const last = after(initialSentence, [[1, sure("I")], [2, NOT]]);
    expect(sentenceReducer(last, { type: "undo" })).toMatchObject({ unrecognised: true, dropped: 1 });
    const failed = sentenceReducer(sentenceReducer(initialSentence, { type: "requested", generation: 0, requestId: 1 }), { type: "failed", generation: 0, requestId: 1, keepUnknown: true });
    expect(failed.unrecognised).toBe(true);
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
  const use = (keepUnknown = true, toEnglish = vi.fn(async () => null)) => {
    const onSentence = vi.fn();
    const hook = renderHook(() => useSignRecognizer({ modelId: "7", autoSend: true, idleMs: 400, onSentence, toEnglish, keepUnknown }));
    return { onSentence, toEnglish, rec: () => hook.result.current };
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

  it("left out with the button: said so, and no English is written over the gap", async () => {
    answersInTurn(sure("I"), NOT, sure("agree"), sure("I"), sure("agree"));
    const { rec, onSentence, toEnglish } = use(true, vi.fn(async () => "I fully agree with you."));
    for (let i = 0; i < 3; i += 1) signOnce((...a) => rec().onFrame(...a));
    await settled(rec, "I ? agree");
    act(() => rec().remove(rec().words[1].id));
    handsDown((...a) => rec().onFrame(...a));
    await waitFor(() => expect(onSentence).toHaveBeenCalledTimes(1));
    expect(onSentence.mock.calls[0]).toEqual(["I agree", ["I", "agree"], expect.objectContaining({ leftOut: 1, hadUnrecognised: true })]);
    expect(toEnglish).not.toHaveBeenCalled();
    // the next sentence, with nothing missing, is written in English as before
    for (let i = 0; i < 2; i += 1) signOnce((...a) => rec().onFrame(...a));
    await settled(rec, "I agree");
    act(() => rec().send());
    await waitFor(() => expect(onSentence).toHaveBeenCalledTimes(2));
    expect(onSentence.mock.calls[1][0]).toBe("I fully agree with you.");
    expect(onSentence.mock.calls[1][2]).not.toHaveProperty("hadUnrecognised");
    expect(onSentence.mock.calls[1][2]).not.toHaveProperty("leftOut");
  });

  it("signed again and recognised: whole, and still marked as one to look at", async () => {
    answersInTurn(sure("I"), NOT, sure("not"));
    const { rec, onSentence } = use();
    signOnce((...a) => rec().onFrame(...a));
    signOnce((...a) => rec().onFrame(...a));
    await settled(rec, "I ?");
    act(() => rec().signAgain(rec().words[1].id));
    signOnce((...a) => rec().onFrame(...a));
    await settled(rec, "I not");
    act(() => rec().send());
    await waitFor(() => expect(onSentence).toHaveBeenCalled());
    expect(onSentence.mock.calls[0][2]).toMatchObject({ hadUnrecognised: true, minConfidence: 0.9 });
    expect(onSentence.mock.calls[0][2]).not.toHaveProperty("leftOut");
  });

  it("a model that asks for more than the usual threshold: its own goes with the sentence", async () => {
    const said = async (firm) => {
      const onSentence = vi.fn();
      const sharedModel = { status: "ready", version: "x1", thresholds: { firm, tentative: 0.3 }, predict: async () => sure("agree") };
      const { result, unmount } = renderHook(() => useSignRecognizer({ sharedModel, onSentence, toEnglish: async () => null, keepUnknown: true }));
      signOnce((...a) => result.current.onFrame(...a));
      await waitFor(() => expect(result.current.words).toHaveLength(1));
      act(() => result.current.send());
      await waitFor(() => expect(onSentence).toHaveBeenCalled());
      unmount();
      return onSentence.mock.calls[0][2];
    };
    expect((await said(0.8)).firm).toBe(0.8);
    expect(await said(CONFIDENCE_FIRM)).not.toHaveProperty("firm");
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

  it("two missing: asks about the first one first", () => {
    const on = show({ words: [words[0], words[1], words[2], { ...words[1], id: 4, alternatives: [{ word: "today", confidence: 0.2 }] }] });
    expect(screen.queryByRole("button", { name: "today" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Leave it out" }));
    expect(on.onRemove).toHaveBeenCalledWith(2);
  });

  it("after a choice the keyboard goes to the next question, or stays in this place when there is none", () => {
    const two = [words[1], words[0], { ...words[1], id: 4 }];
    const fn = () => {};
    const ui = (list) => <UnknownSign words={list} cameraOn onChoose={fn} onAgain={fn} onRemove={fn} />;
    const { rerender } = render(ui(two));
    expect(document.body).toHaveFocus(); // the question does not take the keyboard by itself
    fireEvent.click(screen.getByRole("button", { name: "go" }));
    rerender(ui([words[0], two[2]]));
    expect(screen.getByRole("region", { name: "A sign that was not recognised" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Leave it out" }));
    rerender(ui([words[0]]));
    expect(screen.getByRole("status")).toHaveFocus();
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
      expect(screen.getByRole("button", { name: "agree. Choose to change or remove." })).toBeInTheDocument(); // no percentage
      fireEvent.click(screen.getByRole("button", { name: "not" }));
      expect(screen.queryByText("I didn't recognise that sign.")).toBeNull();
      expect(screen.queryByRole("button", { name: /without what is missing/ })).toBeNull();
    });

    it(`${name}: a button pressed with a hand that is still moving: the page says to hold still, then to sign`, async () => {
      answersInTurn(sure("agree"), NOT);
      renderWithProviders(panel(), { preloadedState: { flags: flagsState({ sign_screen: true }) } });
      signOnce((...a) => camera.props.onFrame(...a));
      signOnce((...a) => camera.props.onFrame(...a));
      await screen.findByText("I didn't recognise that sign.");
      const wave = (n) => act(() => {
        for (let i = 0; i < n; i += 1) camera.props.onFrame(hand(0.3 + 0.02 * (i % 2)), { timestamp: (t += 33) });
      });
      wave(4);
      expect(screen.getByText("Signing…")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Sign it again" }));
      expect(screen.queryByText("Signing…")).toBeNull();
      expect(screen.getByText("Hold your hands still for a moment, then sign it.")).toBeInTheDocument();
      expect(screen.queryByText("Hold your hands still for a moment")).toBeNull();
      wave(24);
      expect(screen.getByText("Hold your hands still for a moment")).toBeInTheDocument(); // on the picture
      act(() => {
        for (let i = 0; i < 8; i += 1) camera.props.onFrame(hand(0.3), { timestamp: (t += 33) });
      });
      expect(screen.getByText("Sign it now. It goes in the same place.")).toBeInTheDocument();
      expect(screen.queryByText("Hold your hands still for a moment")).toBeNull();
    });

    it(`${name}: "Sign it again" pressed with the hands down: the way back in is not the sign, and the page says so`, async () => {
      answersInTurn(sure("agree"), NOT, sure("not"));
      renderWithProviders(panel(), { preloadedState: { flags: flagsState({ sign_screen: true }) } });
      signOnce((...a) => camera.props.onFrame(...a));
      signOnce((...a) => camera.props.onFrame(...a));
      await screen.findByText("I didn't recognise that sign.");
      act(() => {
        for (let i = 0; i < 6; i += 1) camera.props.onFrame({ poseLandmarks: [] }, { timestamp: (t += 33) });
      });
      fireEvent.click(screen.getByRole("button", { name: "Sign it again" }));
      expect(screen.getByText("Sign it now. It goes in the same place.")).toBeInTheDocument();
      signOnce((...a) => camera.props.onFrame(...a)); // a line from outside to where the hand rests
      expect(screen.getByText(/^I only saw your hand come into the picture\./)).toBeInTheDocument();
      expect(server.rpc.mock.calls.filter(([n]) => n === "translateGestureSample")).toHaveLength(2);
      signOnce((...a) => camera.props.onFrame(...a));
      expect(await screen.findByRole("button", { name: "not. Choose to change or remove." })).toBeInTheDocument();
      expect(screen.queryByText("I didn't recognise that sign.")).toBeNull();
    });

    it(`${name}: signed again and still being recognised: a sign made straight in from outside is the next sign, and is read`, async () => {
      let answer;
      const list = [sure("agree"), NOT, new Promise((resolve) => { answer = resolve; }), sure("today")];
      server.rpc.mockImplementation(async (rpc) => (rpc === "translateGestureSample" ? { predictions: await list.shift() } : { text: "" }));
      renderWithProviders(panel(), { preloadedState: { flags: flagsState({ sign_screen: true }) } });
      const asked = () => server.rpc.mock.calls.filter(([n]) => n === "translateGestureSample");
      signOnce((...a) => camera.props.onFrame(...a));
      signOnce((...a) => camera.props.onFrame(...a));
      await screen.findByText("I didn't recognise that sign.");
      fireEvent.click(screen.getByRole("button", { name: "Sign it again" }));
      act(() => {
        for (let i = 0; i < 8; i += 1) camera.props.onFrame(hand(0.46), { timestamp: (t += 33) });
      });
      signOnce((...a) => camera.props.onFrame(...a)); // the sign that was asked for; its answer takes a while
      expect(asked()).toHaveLength(3);
      act(() => {
        for (let i = 0; i < 6; i += 1) camera.props.onFrame({ poseLandmarks: [] }, { timestamp: (t += 33) });
      });
      signOnce((...a) => camera.props.onFrame(...a));
      expect(asked()).toHaveLength(4);
      expect(screen.queryByText(/^I only saw your hand come into the picture\./)).toBeNull();
      await act(async () => answer(sure("not")));
      expect(await screen.findByRole("button", { name: "today. Choose to change or remove." })).toBeInTheDocument();
      expect(screen.getByLabelText("Sentence so far")).toHaveTextContent(/agree.*not.*today/);
    });

    it(`${name}: straight in from outside three times: the words stay, each try is announced once, and there is a way out each time`, async () => {
      answersInTurn(sure("agree"), NOT, sure("not"));
      renderWithProviders(panel(), { preloadedState: { flags: flagsState({ sign_screen: true }) } });
      signOnce((...a) => camera.props.onFrame(...a));
      signOnce((...a) => camera.props.onFrame(...a));
      await screen.findByText("I didn't recognise that sign.");
      const gone = (n) => act(() => {
        for (let i = 0; i < n; i += 1) camera.props.onFrame({ poseLandmarks: [] }, { timestamp: (t += 33) });
      });
      gone(6);
      fireEvent.click(screen.getByRole("button", { name: "Sign it again" }));
      const live = screen.getByRole("region", { name: "A sign that was not recognised" }).querySelector("[role=status]");
      expect(live).toHaveTextContent(/^$/); // there before its words are
      const said = []; // every text the region had, in order
      const watch = new MutationObserver(() => { said.push(live.textContent); });
      watch.observe(live, { childList: true, characterData: true, subtree: true });
      for (const tries of [1, 2, 3]) {
        for (const xs of [Array.from({ length: 14 }, (_, i) => 0.2 + i * 0.02), Array(8).fill(0.46)]) {
          await act(async () => xs.forEach((x) => camera.props.onFrame(hand(x), { timestamp: (t += 33) })));
        }
        expect(screen.getByText(/^I only saw your hand come into the picture\./), String(tries)).toBeInTheDocument();
        expect(live, String(tries)).toHaveTextContent(/^That was not read as a sign\./);
        gone(150); // five seconds with the hands down
        await act(async () => {});
        expect(screen.getByText(/^I only saw your hand come into the picture\./), String(tries)).toBeInTheDocument();
        expect(said.filter(Boolean), String(tries)).toHaveLength(tries);
        for (const way of ["Leave it out", "Don't sign it again"]) expect(screen.getByRole("button", { name: way })).toBeEnabled();
      }
      // Hands that only twitch say nothing, and the words stay.
      await act(async () => {
        for (const x of [0.3, 0.3, 0.32, 0.3, ...Array(8).fill(0.3)]) camera.props.onFrame(hand(x), { timestamp: (t += 33) });
      });
      watch.disconnect();
      expect(said.filter(Boolean)).toHaveLength(3);
      expect(screen.getByText(/^I only saw your hand come into the picture\./)).toBeInTheDocument();
      expect(server.rpc.mock.calls.filter(([n]) => n === "translateGestureSample")).toHaveLength(2);
      fireEvent.click(screen.getByRole("button", { name: "Leave it out" }));
      expect(screen.queryByText("I didn't recognise that sign.")).toBeNull();
      expect(screen.queryByText(/^I only saw your hand/)).toBeNull();
      expect(screen.getByLabelText("Sentence so far")).toHaveTextContent(/^agree$/);
    });

    it(`${name}: signed again and missed again: that is announced again`, async () => {
      answersInTurn(sure("agree"), NOT, NOT);
      renderWithProviders(panel(), { preloadedState: { flags: flagsState({ sign_screen: true }) } });
      signOnce((...a) => camera.props.onFrame(...a));
      signOnce((...a) => camera.props.onFrame(...a));
      await screen.findByText("I didn't recognise that sign.");
      const live = screen.getByText("1 not recognised. The sentence waits for you.");
      fireEvent.click(screen.getByRole("button", { name: "Sign it again" }));
      expect(live).toHaveTextContent(/^$/);
      signOnce((...a) => camera.props.onFrame(...a));
      await screen.findByRole("button", { name: "Sign it again" });
      expect(live).toHaveTextContent("1 not recognised. The sentence waits for you.");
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
      expect(await screen.findByRole("button", { name: "agree (90%). Choose to change or remove." })).toBeInTheDocument();
      expect(screen.getByLabelText("Sentence so far")).toHaveTextContent(/^agree$/);
      expect(screen.queryByText("I didn't recognise that sign.")).toBeNull();
      expect(screen.queryByText(/It recognises some single signs/)).toBeNull();
      expect(camera.props.points).toBe(true);
    });
  }

  const translate = (on) => renderWithProviders(places.Translate(), { preloadedState: { flags: flagsState({ sign_screen: on }) } });

  it("Translate: a missed sign is said once: the old message only without the flag", async () => {
    answersInTurn(NOT, NOT);
    const { unmount } = translate(true);
    signOnce((...a) => camera.props.onFrame(...a));
    await screen.findByText("I didn't recognise that sign.");
    expect(screen.queryByText("That sign wasn't clear. Try it again.")).toBeNull();
    expect(screen.queryByText(/Lower your hands for .* to send/)).toBeNull(); // not true while a sign is missing
    unmount();
    translate(false);
    signOnce((...a) => camera.props.onFrame(...a));
    expect(await screen.findByText("That sign wasn't clear. Try it again.")).toBeInTheDocument();
  });

  it("Translate: sent without a sign, the sentence says so; a whole one does not", async () => {
    const LEFT_OUT = "A sign that was not recognised is left out here";
    answersInTurn(sure("agree"), NOT, sure("today"));
    translate(true);
    signOnce((...a) => camera.props.onFrame(...a));
    signOnce((...a) => camera.props.onFrame(...a));
    await screen.findByText("I didn't recognise that sign.");
    fireEvent.click(screen.getByRole("button", { name: /without what is missing/ }));
    expect(await screen.findByText(LEFT_OUT)).toBeInTheDocument();
    signOnce((...a) => camera.props.onFrame(...a));
    await screen.findByRole("button", { name: "today. Choose to change or remove." });
    fireEvent.click(screen.getByRole("button", { name: /Send$/ }));
    await waitFor(() => expect(screen.queryByText(LEFT_OUT)).toBeNull());
  });

  it("Translate: the points are drawn when the person asks for them, and that is remembered", () => {
    const { unmount } = translate(true);
    expect(camera.props.points).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Sentence settings" }));
    fireEvent.click(screen.getByRole("switch", { name: "Show the points it follows on my hands" }));
    expect(camera.props.points).toBe(true);
    unmount();
    translate(true);
    expect(camera.props.points).toBe(true);
  });

  it("Conversation Mode: with the shared model, the signs it knows are named, with the flag only", () => {
    const panel = <SignWordsPanel onSentence={vi.fn()} sharedEntry={{ id: "s", kind: "signs", version: "x1", labels: ["water", "dog"] }} />;
    const { unmount } = renderWithProviders(panel, { preloadedState: { flags: flagsState({ sign_screen: true }) } });
    expect(screen.getByText(/^Signs it knows: /)).toHaveTextContent(/water/);
    unmount();
    renderWithProviders(panel, { preloadedState: { flags: flagsState({ sign_screen: false }) } });
    expect(screen.queryByText(/^Signs it knows: /)).toBeNull();
  });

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
