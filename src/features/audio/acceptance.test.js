import { describe, expect, it } from "vitest";
import vectors from "./acceptanceVectors.json";
import {
  POLICY_VERSION,
  REASONS,
  assessSafely,
  assessTranscript,
  captionOutcome,
  isAccepted,
  isUncertain,
  tokens,
  traceGloss,
  uncertainReasons,
  uncertainWhy,
} from "./acceptance";

// The same synthetic cases as the API's tests/transcript_acceptance_vectors.json (identical file).
describe("transcript acceptance, browser copy (AUD-4)", () => {
  it("follows the shared policy version", () => {
    expect(vectors.policy).toBe(POLICY_VERSION);
  });

  it.each(vectors.cases.map((c) => [`${c.group}: ${JSON.stringify(c.text)}`, c]))("%s", (_name, c) => {
    const recentSpeech = (c.recent || []).map(tokens);
    expect(assessTranscript(c.text, { recentSpeech, ...(c.limits || {}) })).toEqual({ outcome: c.outcome, reasons: c.reasons });
  });

  it("rejects everything while the channel is off", () => {
    expect(assessTranscript("Hello there", { channelActive: false })).toEqual({ outcome: "rejected", reasons: ["channel_inactive"] });
  });

  it("reads a caption's acceptance from the API", () => {
    expect(isAccepted({ text: "hi" })).toBe(true); // flag off: no acceptance at all
    expect(isAccepted({ acceptance: { outcome: "accepted" } })).toBe(true);
    expect(isAccepted({ acceptance: { outcome: "uncertain" } })).toBe(false);
    expect(isUncertain({ acceptance: { outcome: "uncertain" } })).toBe(true);
  });

  it("with audio_intent on, speech without an outcome is never accepted (fail closed)", () => {
    const required = { required: true };
    const bare = { source: "speech", text: "Where is the lift?" };
    expect(isAccepted(bare, required)).toBe(false);
    expect(isUncertain(bare, required)).toBe(true);
    expect(uncertainReasons(bare)).toEqual(["check_unavailable"]);
    expect(captionOutcome({ ...bare, acceptance: { outcome: "maybe" } }, required)).toBe("uncertain");
    expect(captionOutcome({ ...bare, acceptance: {} }, required)).toBe("uncertain");
    expect(isAccepted({ ...bare, acceptance: { outcome: "accepted" } }, required)).toBe(true);
    // Typed text is what someone chose to write: not speech-assessed.
    expect(isAccepted({ source: "typed", text: "Hello" }, required)).toBe(true);
    // Flag off: unchanged.
    expect(isAccepted(bare)).toBe(true);
  });

  it("withholds when the check itself fails", () => {
    expect(assessSafely({ toString: () => { throw new Error("broken"); } })).toEqual({ outcome: "uncertain", reasons: ["check_failed"] });
    expect(assessSafely("Yes.")).toEqual({ outcome: "accepted", reasons: [] });
  });

  it("a missing or unusable score never passes a set limit", () => {
    for (const missing of [undefined, null, Number.NaN, Number.POSITIVE_INFINITY, "0.9", true]) {
      expect(assessTranscript("Yes.", { min_confidence: 0.5, confidence: missing })).toEqual({ outcome: "uncertain", reasons: ["confidence_missing"] });
    }
  });

  it("every reason describes the audio or the text, never the person (AUDIO-INV-06)", () => {
    const produced = new Set(vectors.cases.flatMap((c) => c.reasons));
    produced.forEach((r) => expect(REASONS).toContain(r));
    const words = REASONS.join(" ");
    ["deaf", "hearing", "hoh", "disab", "impair", "intent", "accent"].forEach((w) => expect(words).not.toContain(w));
  });

  it("explains each reason in plain words", () => {
    expect(uncertainWhy(["matches_own_speech"])).toMatch(/own spoken words/);
    expect(uncertainWhy(["vocal_sound_only"])).toMatch(/sound rather than words/);
    expect(uncertainWhy(["sound_label"])).toMatch(/sound was heard/);
    expect(uncertainWhy(["low_confidence"])).toMatch(/not sure/);
    expect(uncertainWhy(["check_failed"])).toMatch(/could not run/);
    expect(uncertainWhy(["check_unavailable"])).toMatch(/could not run/);
    expect(uncertainWhy(["confidence_missing"])).toMatch(/did not say how sure/);
  });
});

describe("the gloss uses only words that were heard (AUDIO-INV-08)", () => {
  it("keeps a gloss made only of heard words, reordered or shortened", () => {
    expect(traceGloss(["PHARMACY", "WHERE"], "Where is the pharmacy?")).toEqual({ gloss: ["PHARMACY", "WHERE"], rewritten: true });
    expect(traceGloss(["ME", "GO", "STORE"], "I am going to the store").rewritten).toBe(true);
    expect(traceGloss(["fs-DANA"], "my name is Dana").rewritten).toBe(true);
  });

  it("signs the heard words instead when the model added a word", () => {
    expect(traceGloss(["ME", "ALLERGIC", "PENICILLIN"], "I need water")).toEqual({ gloss: ["i", "need", "water"], rewritten: false });
    expect(traceGloss(["THANK-YOU"], "hmm")).toEqual({ gloss: ["hmm"], rewritten: false });
  });

  it("uses the heard words when there is no gloss", () => {
    expect(traceGloss([], "Yes.")).toEqual({ gloss: ["yes"], rewritten: false });
    expect(traceGloss(null, "Yes.")).toEqual({ gloss: ["yes"], rewritten: false });
  });
});
