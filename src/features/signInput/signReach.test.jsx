/**
 * The hand that goes to a button is not signing, and a corrected sentence stays the one that was
 * signed (Deaf-first WP16, REVIEW-R81 W1 to W5; flag sign_screen). The hands are made-up positions
 * put through the real segmenter and recogniser; no camera and no person.
 */
import "../videoSubtitles/testI18n";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import { clearEnough, initialSentence, sentenceReducer, unsureOf } from "./sentence";
import { createSegmenter } from "./segmenter";
import useSignRecognizer from "./useSignRecognizer";
import SignDraftTray from "./SignDraftTray";
import UnknownSign from "./UnknownSign";
import ComposeTray from "../conversation/components/ComposeTray";
import { DRAFT_KEY, useDraftStore } from "../conversation/draftStore";

vi.mock("./useBrowserModel", () => ({ default: () => ({ status: "server", ready: false, predict: vi.fn(), legacyInput: null }) }));
vi.mock("./fingerspell/useSignModels", () => ({ default: () => [], fingerspellingModel: () => null }));
const seen = vi.hoisted(() => ({ panel: null }));
vi.mock("./SignWordsPanel", () => ({
  default: (props) => {
    seen.panel = props;
    return null;
  },
}));
const server = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../../api/rpc", () => ({
  rpc: (...args) => server.rpc(...args),
  hasRpc: () => true,
  sessionToken: () => "tok",
  rpcErrorMessage: (err, fallback) => err?.message || fallback,
}));

const NOT = [{ word: "not", confidence: 0.2 }, { word: "go", confidence: 0.15 }];
const sure = (word) => [{ word, confidence: 0.9 }];
const LEFT_OUT = "A sign that was not recognised is left out here";

let t = 0;
const hand = (x, y = 0.5) => ({ rightHandLandmarks: [{ x, y, z: 0 }] });
const NO_HANDS = { poseLandmarks: [] };
const STEP = 33;

/** Answers in the order asked; `last` is every later answer. */
const answers = (list, last = NOT) =>
  server.rpc.mockImplementation(async (name) => (name === "translateGestureSample" ? { predictions: list.length ? list.shift() : last } : { text: "" }));

const use = ({ keepUnknown = true, toEnglish = vi.fn(async () => null) } = {}) => {
  const onSentence = vi.fn();
  const hook = renderHook(() => useSignRecognizer({ modelId: "7", autoSend: true, idleMs: 400, onSentence, toEnglish, keepUnknown }));
  const rec = () => hook.result.current;
  const frames = (list) => act(() => list.forEach((f) => rec().onFrame(f, { timestamp: (t += STEP) })));
  const range = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  return {
    rec,
    onSentence,
    toEnglish,
    unmount: hook.unmount,
    // a sign goes there and half back, then the hand is still
    sign: () => frames([...range(8, (i) => hand(0.3 + i * 0.02)), ...range(6, (i) => hand(0.44 - i * 0.02)), ...range(8, () => hand(0.34))]),
    still: (n = 8) => frames(range(n, () => hand(0.34))),
    reach: (n = 12) => frames(range(n, (i) => hand(0.36 + i * 0.03, 0.5))), // straight, and still moving
    curved: (n = 14) => frames(range(n, (i) => hand(0.5 + 0.12 * Math.cos(i * 0.5), 0.5 + 0.12 * Math.sin(i * 0.5)))), // still moving
    stop: (n = 8) => frames(range(n, () => hand(0.69, 0.5))), // where a reach of 12 ends
    gone: (n = 6) => frames(range(n, () => NO_HANDS)),
    // the hand comes back to where signs are made, from the side or up from the lap
    comeIn: (n = 14) => frames(range(n, (i) => hand(0.34 + (n - 1 - i) * 0.04))),
    rise: (n = 14) => frames(range(n, (i) => hand(0.34, 0.5 + (n - 1 - i) * 0.035))),
    lap: (n = 8) => frames(range(n, () => hand(0.34, 0.95))),
    line: () => frames([...range(8, (i) => hand(0.34 + i * 0.03)), ...range(8, () => hand(0.55))]), // a straight sign
  };
};
const said = (rec) => rec().words.map((w) => w.word || "?").join(" ");
const settled = (rec, words) => waitFor(() => {
  expect(said(rec)).toBe(words);
  expect(rec().pendingCount).toBe(0);
});
const asked = () => server.rpc.mock.calls.filter(([name]) => name === "translateGestureSample").length;
const rest = () => act(async () => {});

/** "I ? agree", settled. */
const withOneMissing = async (options, more = []) => {
  answers([sure("I"), NOT, sure("agree"), ...more], sure("bye"));
  const signer = use(options);
  for (let i = 0; i < 3; i += 1) signer.sign();
  await settled(signer.rec, "I ? agree");
  return signer;
};

beforeEach(() => {
  server.rpc.mockReset();
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

describe("W1: the hand that goes to a button is not a sign", () => {
  it("Sign it again: the reaching hand does not take the place; the sign made after it does", async () => {
    const s = await withOneMissing({}, [sure("not")]);
    s.reach();
    act(() => s.rec().signAgain(s.rec().words[1].id));
    s.reach(6);
    s.gone();
    await rest();
    expect(asked()).toBe(3); // nothing of the way to the button was asked about
    expect(said(s.rec)).toBe("I ? agree");
    expect(s.rec().againId).not.toBeNull();
    s.sign();
    await settled(s.rec, "I not agree");
  });

  it("Leave it out, three times: each question ends, and no new one comes", async () => {
    answers([sure("I")]);
    const s = use();
    for (let i = 0; i < 4; i += 1) s.sign();
    await settled(s.rec, "I ? ? ?");
    for (const left of ["I ? ?", "I ?", "I"]) {
      s.reach();
      act(() => s.rec().remove(s.rec().words[1].id));
      s.reach(6);
      s.gone();
      await settled(s.rec, left);
      s.still();
    }
    expect(asked()).toBe(4);
  });

  it("the hand stays in the picture: signs count again once it has been still", async () => {
    const s = await withOneMissing({}, [sure("not")]);
    s.reach();
    act(() => s.rec().signAgain(s.rec().words[1].id));
    expect(s.rec().waiting).toBe(true);
    expect(s.rec().signing).toBe(false);
    s.reach(4);
    s.still(6); // the first of these is the jump back
    expect(s.rec().waiting).toBe(true);
    s.still(1);
    expect(s.rec().waiting).toBe(false);
    s.sign();
    await settled(s.rec, "I not agree");
  });

  it.each([["out of the picture", "gone", "comeIn"], ["in the lap", "lap", "rise"]])(
    "Sign it again with the hand already %s: the way back does not take the place, and the page is told",
    async (_, away, back) => {
      const s = await withOneMissing({}, [sure("not")]);
      s[away](20);
      act(() => s.rec().signAgain(s.rec().words[1].id));
      expect(s.rec().waiting).toBe(false);
      for (let i = 0; i < 2; i += 1) { // also when it goes and comes once more
        s[back]();
        s.still();
        await rest();
        expect(asked()).toBe(3);
        expect(said(s.rec)).toBe("I ? agree");
        expect(s.rec().againId).not.toBeNull();
        expect(s.rec().cameIn).toBe(true);
        if (i === 0) s[away](20);
      }
      s.line(); // from rest inside the picture a straight sign is a sign
      expect(s.rec().cameIn).toBe(false);
      await settled(s.rec, "I not agree");
    }
  );

  it("the hand left after the press and comes back: the same", async () => {
    const s = await withOneMissing({}, [sure("not")]);
    s.reach();
    act(() => s.rec().signAgain(s.rec().words[1].id));
    s.reach(4);
    s.gone(20);
    s.comeIn();
    s.still();
    await rest();
    expect(said(s.rec)).toBe("I ? agree");
    s.sign();
    await settled(s.rec, "I not agree");
  });

  it("coming back and signing at once, without resting, is read", async () => {
    const s = await withOneMissing({}, [sure("not")]);
    s.gone(20);
    act(() => s.rec().signAgain(s.rec().words[1].id));
    s.comeIn(8);
    s.sign();
    await settled(s.rec, "I not agree");
    expect(s.rec().cameIn).toBe(false);
  });

  it("that the hand came back is not said any more after another press", async () => {
    const s = await withOneMissing();
    s.gone(20);
    act(() => s.rec().signAgain(s.rec().words[1].id));
    s.comeIn();
    s.still();
    expect(s.rec().cameIn).toBe(true);
    expect(s.rec().cameInSaid).toBe(true);
    act(() => s.rec().signAgain(s.rec().words[1].id)); // no longer
    expect(s.rec().cameIn).toBe(false);
    act(() => s.rec().signAgain(s.rec().words[1].id));
    expect(s.rec().cameIn).toBe(false);
    expect(s.rec().cameInSaid).toBe(false);
  });

  it("with nothing to sign again, a straight movement into the picture is asked about: it may be a sign", async () => {
    answers([sure("I"), NOT]);
    const s = use();
    s.sign();
    s.gone(); // short: a long pause sends the sentence
    await settled(s.rec, "I");
    act(() => s.rec().confirm(s.rec().words[0].id));
    s.comeIn();
    s.still();
    await settled(s.rec, "I ?");
    expect(s.rec().cameIn).toBe(false);
  });

  it("no hand in the picture, or one that is still already: nothing to wait for", async () => {
    const s = await withOneMissing({}, [sure("not")]);
    act(() => s.rec().signAgain(s.rec().words[1].id));
    expect(s.rec().waiting).toBe(false);
    s.gone();
    act(() => s.rec().confirm(s.rec().words[0].id));
    expect(s.rec().waiting).toBe(false);
    s.sign();
    await settled(s.rec, "I not agree");
  });

  it("a hand that keeps moving after a press is told to hold still, until it does", async () => {
    const s = await withOneMissing();
    const press = () => {
      s.reach();
      act(() => s.rec().signAgain(s.rec().words[1].id));
    };
    press();
    s.curved(19);
    expect(s.rec().holdStill).toBe(false);
    s.curved(2);
    expect(s.rec().holdStill).toBe(true);
    press(); // another press begins the count again
    expect(s.rec().holdStill).toBe(false);
    s.curved(21);
    expect(s.rec().holdStill).toBe(true);
    s.still(8);
    expect(s.rec().holdStill).toBe(false);
    expect(asked()).toBe(3);
  });

  it("the hand has left the picture just before the press: no new question, and it is counted as left out", async () => {
    const s = await withOneMissing({}, [NOT]);
    s.reach();
    s.gone();
    await settled(s.rec, "I ? agree ?");
    act(() => s.rec().remove(s.rec().words[1].id));
    expect(said(s.rec)).toBe("I agree");
    act(() => s.rec().send());
    await waitFor(() => expect(s.onSentence).toHaveBeenCalled());
    expect(s.onSentence.mock.calls[0][2]).toMatchObject({ leftOut: 2, hadUnrecognised: true });
  });

  it("the same while its answer is still on the way", async () => {
    const s = await withOneMissing();
    let answer;
    server.rpc.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    s.reach();
    s.gone();
    act(() => s.rec().choose(s.rec().words[1].id, "not"));
    await act(async () => answer({ predictions: NOT }));
    await settled(s.rec, "I not agree");
    expect(s.rec().words).toHaveLength(3);
  });

  it("what was recognised on the way out stays where the person can see it", async () => {
    const s = await withOneMissing();
    s.reach();
    s.gone();
    act(() => s.rec().choose(s.rec().words[1].id, "not"));
    await settled(s.rec, "I not agree bye");

    // and the same when it stood there before the press
    s.reach();
    s.gone();
    await settled(s.rec, "I not agree bye bye");
    act(() => s.rec().confirm(s.rec().words[0].id));
    expect(said(s.rec)).toBe("I not agree bye bye");
  });

  it("a question that was there for longer, or a movement that was not straight, is not taken for the way to the button", async () => {
    for (const [move, wait] of [["reach", 60], ["curved", 6]]) {
      const s = await withOneMissing({}, [NOT]);
      s[move]();
      s.gone(wait);
      await settled(s.rec, "I ? agree ?");
      act(() => s.rec().remove(s.rec().words[1].id));
      expect(said(s.rec), move).toBe("I agree ?");
      s.unmount();
    }
  });

  it("nor is a straight movement that stopped in the picture", async () => {
    const s = await withOneMissing({}, [NOT]);
    s.reach();
    s.stop();
    await settled(s.rec, "I ? agree ?");
    act(() => s.rec().remove(s.rec().words[1].id));
    expect(said(s.rec)).toBe("I agree ?");
  });

  it("the question about the last movement itself can be answered, also with a real press", async () => {
    for (const withPointer of [false, true]) {
      answers([sure("I"), NOT, sure("not")]);
      const s = use();
      s.sign();
      s.reach();
      s.gone();
      await settled(s.rec, "I ?");
      if (withPointer) fireEvent.pointerDown(document.body);
      act(() => s.rec().signAgain(s.rec().words[1].id));
      if (withPointer) fireEvent.click(document.body);
      expect(said(s.rec)).toBe("I ?");
      s.sign();
      await settled(s.rec, "I not");
      s.unmount();
    }
  });

  it("Undo takes one word, not two", async () => {
    answers([sure("I"), sure("agree"), NOT]);
    const s = use();
    s.sign();
    s.sign();
    s.reach();
    s.gone();
    await settled(s.rec, "I agree ?");
    act(() => s.rec().undo());
    expect(said(s.rec)).toBe("I agree");
  });

  it("a movement on the way to another button of the page is not the next sentence", async () => {
    answers([]);
    const s = use();
    const speak = document.body.appendChild(document.createElement("button"));
    s.reach();
    fireEvent.pointerDown(speak);
    s.reach(6);
    fireEvent.click(speak);
    s.gone();
    await rest();
    expect(asked()).toBe(0);
    // it left the picture first: the question goes, and an empty sentence has nothing missing
    s.reach();
    s.gone();
    await settled(s.rec, "?");
    fireEvent.pointerDown(speak);
    expect(said(s.rec)).toBe("?"); // nothing moves under the finger
    fireEvent.click(speak);
    expect(said(s.rec)).toBe("");
    answers([sure("agree")]);
    s.sign();
    await settled(s.rec, "agree");
    act(() => s.rec().send());
    await waitFor(() => expect(s.onSentence).toHaveBeenCalled());
    expect(s.onSentence.mock.calls[0][2]).not.toHaveProperty("leftOut");
    expect(s.onSentence.mock.calls[0][2]).not.toHaveProperty("hadUnrecognised");
    speak.remove();
  });

  it("a real press (pointer, then click) on our own buttons acts once", async () => {
    const s = await withOneMissing({}, [NOT]);
    const button = document.body.appendChild(document.createElement("button"));
    button.addEventListener("click", () => s.rec().signAgain(s.rec().words[1].id));
    s.reach();
    s.gone();
    await settled(s.rec, "I ? agree ?");
    fireEvent.pointerDown(button);
    fireEvent.click(button);
    expect(said(s.rec)).toBe("I ? agree");
    expect(s.rec().againId).toBe(s.rec().words[1].id);
    button.remove();
  });

  it("the same when its answer never comes", async () => {
    const s = await withOneMissing();
    let fail;
    server.rpc.mockImplementationOnce(() => new Promise((_, no) => { fail = no; }));
    s.reach();
    s.gone();
    act(() => s.rec().choose(s.rec().words[1].id, "not"));
    await act(async () => fail(new Error("timeout")));
    await settled(s.rec, "I not agree");
    expect(s.rec().error).toBe("timeout");
  });

  it("Clear: what the hand was doing is gone too", async () => {
    const s = await withOneMissing();
    s.reach();
    act(() => s.rec().clear());
    expect(s.rec().waiting).toBe(true);
    s.reach(6);
    s.gone();
    await rest();
    expect(said(s.rec)).toBe("");
    expect(asked()).toBe(3);
  });

  it("Undo while the last movement is still being looked at", async () => {
    const s = await withOneMissing();
    let answer;
    server.rpc.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    s.reach();
    s.gone();
    act(() => s.rec().undo());
    await act(async () => answer({ predictions: NOT }));
    await settled(s.rec, "I ?");
  });

  it("a sign made again that ends out of the picture is not taken for the way to the next button", () => {
    let s = initialSentence;
    const go = (action) => { s = sentenceReducer(s, { generation: 0, ...action }); };
    go({ type: "requested", requestId: 1 });
    go({ type: "predicted", requestId: 1, predictions: NOT, keepUnknown: true });
    go({ type: "again", id: s.words[0].id });
    go({ type: "requested", requestId: 2 });
    go({ type: "reach", requestId: 2, except: null });
    go({ type: "predicted", requestId: 2, predictions: NOT, keepUnknown: true });
    expect(s.words.map((w) => w.status)).toEqual(["unknown"]);
    expect(s.dropped).toBe(0);
  });

  it("the keys that press a button count, other keys do not", async () => {
    for (const [key, words] of [["a", "agree"], ["Enter", ""], [" ", ""]]) {
      answers([sure("agree")]);
      const s = use();
      s.reach();
      fireEvent.keyDown(document.body, { key });
      s.still();
      await rest();
      await settled(s.rec, words);
      s.unmount();
    }
  });

  it("a finger that scrolled earlier is not the press on a button now", async () => {
    const clock = vi.spyOn(performance, "now");
    try {
      clock.mockReturnValue(1000);
      const s = await withOneMissing();
      fireEvent.pointerDown(document.body);
      clock.mockReturnValue(9000);
      s.reach();
      act(() => s.rec().signAgain(s.rec().words[1].id));
      expect(s.rec().waiting).toBe(true);
    } finally {
      clock.mockRestore();
    }
  });

  it("the camera that starts again waits for nothing", async () => {
    const s = await withOneMissing();
    s.reach();
    act(() => s.rec().signAgain(s.rec().words[1].id));
    act(() => s.rec().reset());
    expect(s.rec().waiting).toBe(false);
    answers([sure("agree")]);
    s.sign();
    await settled(s.rec, "agree");
  });

  it("without the flag nothing of this happens", async () => {
    answers([sure("I"), sure("agree")]);
    const s = use({ keepUnknown: false });
    s.sign();
    await settled(s.rec, "I");
    s.reach();
    fireEvent.pointerDown(document.body);
    act(() => s.rec().confirm(s.rec().words[0].id));
    s.still();
    await settled(s.rec, "I agree");
    expect(s.rec().waiting).toBe(false);
    // Send in the middle of a movement: what follows is read, as it always was
    s.reach();
    act(() => s.rec().send());
    await waitFor(() => expect(s.onSentence).toHaveBeenCalled());
    const before = asked();
    s.reach(10);
    s.still();
    expect(asked()).toBe(before + 1);
  });

  it("the segmenter after a press: nothing from before is left, and leaving the picture ends the waiting", () => {
    const seg = createSegmenter();
    let at = 0;
    const push = (list) => list.flatMap((f) => seg.push(f, (at += STEP)));
    const line = (n, from = 0.2) => Array.from({ length: n }, (_, i) => hand(from + i * 0.03));
    const stop = (f, n = 8) => Array.from({ length: n }, () => f);
    push(line(10));
    expect(seg.hold()).toBe(true);
    expect(seg.flush()).toEqual([]);
    expect(push(stop(NO_HANDS)).map((e) => e.type)).toEqual(["ready", "handsGone"]);
    // the next sign holds its own pictures only
    const sign = push([...line(10), ...stop(hand(0.47))]).find((e) => e.type === "segment");
    expect(sign.frames[0].data).toEqual(hand(0.2));
    expect(sign.frames).toHaveLength(16);
    // and the hand that comes to rest is still the same as leaving
    push(line(10));
    seg.hold();
    expect(push(stop(hand(0.47))).map((e) => e.type)).toEqual(["ready"]);
  });

  it("the segmenter says when a movement ended by leaving, and whether it was straight", () => {
    const run = (frames) => {
      const seg = createSegmenter();
      let at = 0;
      return frames.flatMap((f) => seg.push(f, (at += STEP))).filter((e) => e.type === "segment").map(({ away, straight }) => ({ away, straight }));
    };
    const line = Array.from({ length: 12 }, (_, i) => hand(0.3 + i * 0.03));
    const down = Array.from({ length: 14 }, (_, i) => hand(0.4, 0.5 + i * 0.03));
    const bent = [...Array.from({ length: 8 }, (_, i) => hand(0.3 + i * 0.03)), ...Array.from({ length: 8 }, (_, i) => hand(0.51 - i * 0.03))];
    const stop = (f) => Array.from({ length: 8 }, () => f);
    expect(run([...line, ...stop(NO_HANDS)])).toEqual([{ away: true, straight: true }]);
    expect(run([...line, ...stop(line.at(-1))])).toEqual([{ away: false, straight: true }]);
    expect(run([...down, ...stop(down.at(-1))])).toEqual([{ away: true, straight: true }]); // lowered to the edge
    expect(run([...bent, ...stop(NO_HANDS)])).toEqual([{ away: true, straight: false }]);
  });
});

describe("W1: where a movement began", () => {
  const line = Array.from({ length: 12 }, (_, i) => hand(0.3 + i * 0.03));
  const rest8 = Array.from({ length: 8 }, () => line.at(-1));
  const low = Array.from({ length: 8 }, () => hand(0.63, 0.95));
  const up = Array.from({ length: 14 }, (_, i) => hand(0.63, 0.95 - i * 0.03));
  const entered = (...parts) => {
    const seg = createSegmenter();
    let at = 0;
    return parts.flat().flatMap((f) => seg.push(f, (at += STEP))).filter((e) => e.type === "segment").map((e) => e.entered);
  };
  const back = [...line].reverse();
  it("outside the picture, or low at its edge, until the hand has been still inside it", () => {
    expect(entered(line, rest8)).toEqual([true]);
    expect(entered(line, rest8, back, Array.from({ length: 8 }, () => line[0]))).toEqual([true, false]);
    expect(entered(line, rest8, Array(8).fill(NO_HANDS), line, rest8)).toEqual([true, true]);
    expect(entered(rest8, back, Array.from({ length: 8 }, () => line[0]))).toEqual([false]);
    expect(entered(rest8, low, up, Array.from({ length: 8 }, () => up.at(-1)))).toEqual([true]);
    expect(entered(rest8, Array(2).fill(NO_HANDS), back, Array.from({ length: 8 }, () => line[0]))).toEqual([false]); // the hand was lost for a moment
  });
});

describe("W1: Send", () => {
  const sendAfter = async (move, list, withPointer = false) => {
    answers([sure("I"), sure("agree"), ...list], sure("bye"));
    const s = use({ toEnglish: vi.fn(async () => "I agree with you.") });
    s.sign();
    s.sign();
    await settled(s.rec, "I agree");
    s[move]();
    if (withPointer) {
      fireEvent.pointerDown(document.body);
      s.reach(3); // from the finger going down to the click
    }
    act(() => s.rec().send());
    s.reach(8);
    s.gone();
    await waitFor(() => expect(s.onSentence).toHaveBeenCalled());
    await rest();
    expect(said(s.rec)).toBe(""); // the rest of the movement does not begin the next sentence
    return { call: s.onSentence.mock.calls[0], toEnglish: s.toEnglish };
  };

  it.each([false, true])("the hand on its way to Send puts no word in; that something was not read is said (a real press: %s)", async (withPointer) => {
    const { call, toEnglish } = await sendAfter("reach", [], withPointer);
    expect(asked()).toBe(2);
    expect(call[1]).toEqual(["I", "agree"]);
    expect(call[2]).toMatchObject({ leftOut: 1 });
    expect(clearEnough(call[2])).toBe(false);
    expect(toEnglish).not.toHaveBeenCalled();
  });

  it("a sign still being made is included as before, but the sentence is not spoken by itself", async () => {
    const { call } = await sendAfter("curved", [sure("today")]);
    expect(call[1]).toEqual(["I", "agree", "today"]);
    expect(call[2]).not.toHaveProperty("leftOut");
    expect(clearEnough(call[2])).toBe(false);
  });

  it("not recognised, it does not hold the sentence back for ever: it is left out, and said so", async () => {
    const { call } = await sendAfter("curved", [NOT]);
    expect(call[1]).toEqual(["I", "agree"]);
    expect(call[2]).toMatchObject({ leftOut: 1 });
  });

  it("a movement that is all there is, is asked about", async () => {
    answers([sure("agree")]);
    const s = use();
    s.reach();
    act(() => s.rec().send());
    await waitFor(() => expect(s.onSentence).toHaveBeenCalled());
    expect(s.onSentence.mock.calls[0][1]).toEqual(["agree"]);
  });

  it("with the hands at rest nothing changes: a clear sentence is clear", async () => {
    answers([sure("I"), sure("agree")]);
    const s = use();
    s.sign();
    s.sign();
    await settled(s.rec, "I agree");
    act(() => s.rec().send());
    await waitFor(() => expect(s.onSentence).toHaveBeenCalled());
    expect(clearEnough(s.onSentence.mock.calls[0][2])).toBe(true);
  });

  it("a last movement whose answer nobody has seen is not spoken by itself", async () => {
    answers([sure("agree")]);
    const s = use();
    s.sign();
    await settled(s.rec, "agree");
    let answer;
    server.rpc.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    s.reach();
    s.gone();
    act(() => s.rec().send());
    await act(async () => answer({ predictions: sure("bye") }));
    await waitFor(() => expect(s.onSentence).toHaveBeenCalled());
    expect(s.onSentence.mock.calls[0][1]).toEqual(["agree", "bye"]);
    expect(clearEnough(s.onSentence.mock.calls[0][2])).toBe(false);
  });
});

describe("W2: the first sign made after Sign it again owns the place", () => {
  const start = () => {
    let s = initialSentence;
    const ask = (requestId) => { s = sentenceReducer(s, { type: "requested", generation: 0, requestId }); };
    const got = (requestId, predictions) => { s = sentenceReducer(s, { type: "predicted", generation: 0, requestId, predictions, keepUnknown: true }); };
    [1, 2, 3].forEach(ask);
    got(1, sure("I"));
    got(2, NOT);
    got(3, sure("agree"));
    s = sentenceReducer(s, { type: "again", id: s.words[1].id });
    return { ask, got, state: () => s, words: () => s.words.map((w) => w.word || "?").join(" ") };
  };

  it("also when the answers come in the other order", () => {
    for (const order of [[4, 5], [5, 4]]) {
      const s = start();
      s.ask(4);
      s.ask(5);
      order.forEach((id) => s.got(id, sure(id === 4 ? "not" : "please")));
      expect(s.words(), order.join()).toBe("I not agree please");
      expect(s.state().again).toBeNull();
    }
  });

  it("when that first one is not recognised, the place stays and the second is not put in it", () => {
    const s = start();
    s.ask(4);
    s.ask(5);
    s.got(5, sure("please"));
    s.got(4, NOT);
    expect(s.words()).toBe("I ? agree please");
  });
});

describe("W3: Not sure", () => {
  const drafted = (meta) => {
    const fn = () => {};
    const { unmount } = renderWithProviders(<SignDraftTray onSpeak={fn} onEdit={fn} onReject={fn} onClose={fn} />, {
      preloadedState: { flags: flagsState({ sign_input: true, sign_screen: true }) },
    });
    act(() => seen.panel.onSentence("I agree", ["I", "agree"], meta));
    const shown = Boolean(screen.queryByText("Not sure; check before speaking"));
    unmount();
    return shown;
  };
  it("goes by the least clear sign, and by the threshold of the model", () => {
    expect(drafted({ confidence: 0.73, minConfidence: 0.4 })).toBe(true);
    expect(drafted({ confidence: 0.7, minConfidence: 0.7, firm: 0.85 })).toBe(true);
    expect(drafted({ confidence: 0.9, minConfidence: 0.86, firm: 0.85 })).toBe(false);
    expect(drafted({ confidence: 0.9, minConfidence: 0.9 })).toBe(false);
  });
  it("says the same as automatic speech does for every value, and nothing when nothing is known", () => {
    for (const meta of [{ confidence: 0.64 }, { confidence: 0.65 }, { minConfidence: 0.7, firm: 0.85 }, { minConfidence: 0.7, firm: 0.5 }]) {
      expect(unsureOf(meta), JSON.stringify(meta)).toBe(!clearEnough(meta));
    }
    expect(unsureOf({})).toBe(false);
    expect(unsureOf(null)).toBe(false);
  });
});

describe("W4: Send allows the signs that were seen to be missing, not a number of them", () => {
  it("the first is answered, the next comes back unknown: the sentence waits", async () => {
    answers([sure("I"), NOT]);
    const s = use();
    s.sign();
    s.sign();
    await settled(s.rec, "I ?");
    let answer;
    server.rpc.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    s.sign();
    act(() => s.rec().send());
    act(() => s.rec().choose(s.rec().words[1].id, "not"));
    await act(async () => answer({ predictions: NOT }));
    await settled(s.rec, "I not ?");
    expect(s.onSentence).not.toHaveBeenCalled();
  });
});

describe("W5: a draft that goes elsewhere takes with it that a sign is left out", () => {
  const tray = (props) => {
    const fn = () => {};
    const view = renderWithProviders(<SignDraftTray onSpeak={fn} onEdit={fn} onReject={fn} onClose={fn} {...props} />, {
      preloadedState: { flags: flagsState({ sign_input: true, sign_screen: true }) },
    });
    act(() => seen.panel.onSentence("I agree", ["I", "agree"], { minConfidence: 0.9, confidence: 0.9, leftOut: 1 }));
    return view;
  };
  it("by Edit, and when signing is closed", () => {
    const onEdit = vi.fn();
    const onKeepDraft = vi.fn();
    tray({ onEdit });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ text: "I agree", leftOut: 1 }));
    document.body.innerHTML = "";
    const { unmount } = tray({ onKeepDraft });
    unmount();
    expect(onKeepDraft).toHaveBeenCalledWith(expect.objectContaining({ text: "I agree", leftOut: 1 }));
  });

  const store = { current: null };
  function Box({ keep = false, prefill = null }) {
    store.current = useDraftStore(keep ? { keepFor: "c1", owner: "u1" } : {});
    return <ComposeTray onSpeak={vi.fn()} onReject={vi.fn()} suggestions={null} prefill={prefill} draftStore={store.current} />;
  }
  const HELD = { text: "I agree", modality: "sign", leftOut: 1 };

  it("the kept words say so, also in the box, until they are gone", () => {
    renderWithProviders(<Box />);
    act(() => store.current.hold(HELD));
    expect(screen.getAllByText(LEFT_OUT)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Put it in the box" }));
    expect(screen.getAllByText(LEFT_OUT)).toHaveLength(1);
    act(() => store.current.replace("Something else"));
    expect(screen.queryByText(LEFT_OUT)).toBeNull();
    act(() => store.current.putBack());
    expect(screen.getAllByText(LEFT_OUT)).toHaveLength(1);
    act(() => store.current.type(""));
    expect(screen.queryByText(LEFT_OUT)).toBeNull(); // nothing is in the box
    act(() => store.current.type("I agree"));
    expect(screen.getAllByText(LEFT_OUT)).toHaveLength(1);
    act(() => store.current.spoken());
    act(() => store.current.type("Thank you"));
    expect(screen.queryByText(LEFT_OUT)).toBeNull();
  });

  it("words typed before the kept ones were read: those are offered with it", () => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ c: "c1", o: "u1", text: "I agree", held: "", at: Date.now(), gap: true }));
    const { rerender } = renderHook(({ keepFor }) => { store.current = useDraftStore({ keepFor, owner: "u1" }); }, { initialProps: { keepFor: null } });
    act(() => store.current.type("Hello"));
    rerender({ keepFor: "c1" });
    expect(store.current).toMatchObject({ text: "Hello", gap: false, previous: { text: "I agree", gap: true } });
    act(() => store.current.putBack());
    expect(store.current).toMatchObject({ text: "I agree", gap: true });
  });

  it("nothing is said when nothing is missing", () => {
    renderWithProviders(<Box />);
    act(() => store.current.hold({ text: "I agree", modality: "sign" }));
    fireEvent.click(screen.getByRole("button", { name: "Put it in the box" }));
    expect(screen.queryByText(LEFT_OUT)).toBeNull();
  });

  it("moved by Edit into a typing box without the draft store", () => {
    renderWithProviders(<ComposeTray onSpeak={vi.fn()} onReject={vi.fn()} suggestions={null} prefill={{ text: "I agree", nonce: 1, draft: HELD }} />);
    expect(screen.getByText(LEFT_OUT)).toBeInTheDocument();
  });

  it("is still said after a reload, for the kept draft and for the box", () => {
    for (const put of [(s) => s.hold(HELD), (s) => s.replace("I agree", HELD)]) {
      sessionStorage.clear();
      const first = renderWithProviders(<Box keep />);
      act(() => put(store.current));
      expect(JSON.parse(sessionStorage.getItem(DRAFT_KEY))).toMatchObject({ c: "c1" });
      first.unmount();
      const again = renderWithProviders(<Box keep />);
      expect(screen.getAllByText(LEFT_OUT)).toHaveLength(1);
      act(() => store.current.clear());
      expect(screen.queryByText(LEFT_OUT)).toBeNull();
      again.unmount();
    }
  });
});

describe("while the hand comes back from the button", () => {
  it("the page asks for still hands first, then for the sign", () => {
    const fn = () => {};
    const words = [{ id: 2, word: null, confidence: 0, status: "unknown", alternatives: [] }];
    const ui = (waiting, cameIn = false) => <UnknownSign words={words} againId={2} waiting={waiting} cameIn={cameIn} cameraOn onChoose={fn} onAgain={fn} onRemove={fn} />;
    const { rerender } = render(ui(true));
    expect(screen.getByText("Hold your hands still for a moment, then sign it.")).toBeInTheDocument();
    expect(screen.queryByText("Sign it now. It goes in the same place.")).toBeNull();
    rerender(ui(false));
    expect(screen.getByText("Sign it now. It goes in the same place.")).toBeInTheDocument();
    rerender(ui(false, true));
    expect(screen.getByText(/^I only saw your hand come into the picture\./)).toBeInTheDocument();
    expect(screen.queryByText("Sign it now. It goes in the same place.")).toBeNull();
  });
});
