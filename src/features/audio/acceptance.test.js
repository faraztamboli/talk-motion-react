import { describe, expect, it } from "vitest";
import vectors from "./acceptanceVectors.json";
import { POLICY_VERSION, assessTranscript, isAccepted, isUncertain, tokens, traceGloss, uncertainWhy } from "./acceptance";

// The same synthetic cases as the API's tests/transcript_acceptance_vectors.json (identical file).
describe("transcript acceptance, browser copy (AUD-4)", () => {
  it("follows the shared policy version", () => {
    expect(vectors.policy).toBe(POLICY_VERSION);
  });

  it.each(vectors.cases.map((c) => [`${c.group}: ${JSON.stringify(c.text)}`, c]))("%s", (_name, c) => {
    const recentSpeech = (c.recent || []).map(tokens);
    expect(assessTranscript(c.text, { recentSpeech })).toEqual({ outcome: c.outcome, reasons: c.reasons });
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

  it("explains each reason in plain words", () => {
    expect(uncertainWhy(["matches_own_speech"])).toMatch(/own spoken words/);
    expect(uncertainWhy(["vocal_sound_only"])).toMatch(/sound rather than words/);
    expect(uncertainWhy(["sound_label"])).toMatch(/sound was heard/);
    expect(uncertainWhy(["low_confidence"])).toMatch(/not sure/);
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
