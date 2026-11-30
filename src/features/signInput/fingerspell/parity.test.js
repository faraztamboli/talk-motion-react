/**
 * The browser must compute exactly what the model was trained on. fs1_parity.json is generated
 * by the training code (server/sign_models/fingerspelling/make_parity_fixture.py).
 */
import { describe, expect, it } from "vitest";
import fixture from "./fs1_parity.json";
import { FEATURES, SPEC, resample, sequenceFeatures } from "./features";
import { beamDecode, greedyDecode } from "./ctc";
import { CharNgram } from "./lm";

const LABELS = ["<blank>", ..." !#$%&'()*+,-./0123456789:;=?@[_abcdefghijklmnopqrstuvwxyz~"];

describe("fs1 parity with the training code", () => {
  it("is the same spec", () => {
    expect(fixture.spec).toBe(SPEC);
  });

  it("keeps the same frames and computes the same features", () => {
    const { features, frames, kept } = sequenceFeatures(fixture.frames, fixture.aspect);
    expect(kept).toEqual(fixture.kept);
    expect(frames).toBe(fixture.features.length);
    let worst = 0;
    fixture.features.forEach((row, t) => {
      row.forEach((value, c) => {
        worst = Math.max(worst, Math.abs(features[t * FEATURES + c] - value));
      });
    });
    expect(worst).toBeLessThan(1e-5);
  });

  it("decodes CTC output the same way", () => {
    const rows = fixture.ctc.log_probs;
    const flat = Float32Array.from(rows.flat());
    const out = greedyDecode(flat, rows.length, LABELS);
    expect(out.text).toBe(fixture.ctc.text);
    out.confidences.forEach((c, i) => expect(c).toBeCloseTo(fixture.ctc.confidences[i], 4));
    expect(out.confidence).toBeCloseTo(fixture.ctc.confidence, 4);
  });

  it("beam-searches the same words, with and without the language model", () => {
    const { settings, lm: lmJson, cases } = fixture.beam;
    const lm = new CharNgram(lmJson);
    expect(cases.length).toBeGreaterThan(3);
    for (const c of cases) {
      const flat = Float64Array.from(c.log_probs.flat());
      expect(beamDecode(flat, c.log_probs.length, LABELS, settings, null)).toBe(c.no_lm);
      expect(beamDecode(flat, c.log_probs.length, LABELS, settings, lm)).toBe(c.with_lm);
    }
    expect(cases.map((c) => c.with_lm)).toContain("hello");
  });

  it("scores characters like the training code's language model", () => {
    const lm = new CharNgram(fixture.beam.lm);
    let total = 0;
    for (const ch of LABELS.slice(1)) total += lm.prob("hel", ch);
    expect(total).toBeCloseTo(1, 9);
    expect(lm.prob("hel", "l")).toBeGreaterThan(lm.prob("hel", "q"));
  });
});

describe("fs1 edge cases", () => {
  it("returns no frames when no hand is found", () => {
    const out = sequenceFeatures([{}, { poseLandmarks: [] }], 0.5625);
    expect(out.frames).toBe(0);
    expect(out.features).toHaveLength(0);
  });

  it("resamples linearly", () => {
    const x = new Float32Array(3 * FEATURES);
    for (let t = 0; t < 3; t++) x[t * FEATURES] = t * 2;
    const y = resample(x, 3, 5);
    expect([0, 1, 2, 3, 4].map((t) => y[t * FEATURES])).toEqual([0, 1, 2, 3, 4]);
    expect(resample(x, 3, 3)).toBe(x);
  });

  it("decodes nothing from all blanks", () => {
    const lp = new Float32Array(4 * LABELS.length).fill(-20);
    for (let t = 0; t < 4; t++) lp[t * LABELS.length] = 0;
    expect(greedyDecode(lp, 4, LABELS)).toEqual({ text: "", confidences: [], confidence: null });
  });
});
