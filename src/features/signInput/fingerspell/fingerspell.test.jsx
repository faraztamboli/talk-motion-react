import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import useFingerspellRecognizer, { END_FRAMES } from "./useFingerspellRecognizer";
import { clearModelCacheForTests, loadModel, ORT_WASM_BASE } from "./onnxModel";
import { FEATURES } from "./features";
import { CharNgram } from "./lm";

const LABELS = ["<blank>", " ", "a", "b", "h", "i"];

/** A fake model that reads `text` from any input: one frame per letter, blanks between. */
function fakeModel(text, { id = "fingerspelling-fs1-a" } = {}) {
  const runs = [];
  return {
    runs,
    entry: { id, labels: LABELS, output: { blank: 0 } },
    async run(features, frames) {
      runs.push(frames);
      const ids = [...text].flatMap((c) => [LABELS.indexOf(c), 0]);
      const lp = new Float32Array(ids.length * LABELS.length).fill(-9);
      ids.forEach((k, t) => (lp[t * LABELS.length + k] = -0.05));
      return { logProbs: lp, frames: ids.length };
    },
  };
}

const hand = () => Array.from({ length: 21 }, (_, j) => ({ x: 0.4 + j * 0.01, y: 0.5 + (j % 5) * 0.01, z: 0 }));
const withHand = { rightHandLandmarks: hand() };
const noHand = {};

async function setup(model) {
  const onWord = vi.fn();
  const load = vi.fn(() => Promise.resolve(model));
  const entry = { id: model.entry.id };
  const hook = renderHook(() => useFingerspellRecognizer({ model: entry, onWord, load }));
  await waitFor(() => expect(hook.result.current.status).toBe("ready"));
  const feed = (frame, n) => {
    for (let i = 0; i < n; i++) act(() => hook.result.current.onFrame(frame, { aspect: 0.5625 }));
  };
  return { hook, onWord, feed };
}

describe("useFingerspellRecognizer", () => {
  it("reads a word when the hand is lowered", async () => {
    const model = fakeModel("hi");
    const { hook, onWord, feed } = await setup(model);
    feed(withHand, 10);
    expect(hook.result.current.signing).toBe(true);
    feed(noHand, END_FRAMES);
    await waitFor(() => expect(onWord).toHaveBeenCalledTimes(1));
    expect(onWord.mock.calls[0][0]).toMatchObject({ text: "hi", modelVersion: "fingerspelling-fs1-a" });
    expect(onWord.mock.calls[0][0].confidence).toBeGreaterThan(0.9);
    expect(hook.result.current.signing).toBe(false);
  });

  it("shows letters while the signer is still spelling", async () => {
    const { hook, feed } = await setup(fakeModel("ab"));
    feed(withHand, 8);
    await waitFor(() => expect(hook.result.current.live).toBe("ab"));
  });

  it("ignores a hand that only flickers into view", async () => {
    const { onWord, feed } = await setup(fakeModel("a"));
    feed(withHand, 3);
    feed(noHand, END_FRAMES);
    await new Promise((r) => setTimeout(r, 10));
    expect(onWord).not.toHaveBeenCalled();
  });

  it("drops a word that was cleared while it was being read", async () => {
    const { hook, onWord, feed } = await setup(fakeModel("hi"));
    feed(withHand, 10);
    let pending;
    act(() => {
      pending = hook.result.current.finish();
      hook.result.current.reset();
    });
    await pending;
    expect(onWord).not.toHaveBeenCalled();
  });

  it("reports a model that fails to load", async () => {
    const load = vi.fn(() => Promise.reject(new Error("model file does not match its checksum")));
    const { result } = renderHook(() => useFingerspellRecognizer({ model: { id: "x" }, load }));
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.error).toMatch(/checksum/);
  });
});

describe("loadModel", () => {
  afterEach(() => clearModelCacheForTests());

  const bytes = new Uint8Array([1, 2, 3]).buffer;
  // jsdom's ArrayBuffer isn't Node WebCrypto's, so the test hashes with node:crypto.
  const digest = async (buf) => createHash("sha256").update(Buffer.from(buf)).digest("hex");
  const sha = "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81"; // sha256 of 01 02 03

  function fakeOrt() {
    const session = { run: vi.fn(async (inputs) => ({ log_probs: { data: new Float32Array(inputs.features.dims[1] * 3) } })) };
    class Tensor {
      constructor(type, data, dims) {
        Object.assign(this, { type, data, dims });
      }
    }
    return { env: { wasm: {} }, Tensor, InferenceSession: { create: vi.fn(async () => session) }, session };
  }

  it("checks the file, points the runtime at its pinned binaries, and caps the frames", async () => {
    const ort = fakeOrt();
    const fetchImpl = vi.fn(async () => ({ ok: true, arrayBuffer: async () => bytes }));
    const entry = { url: "/m.onnx", sha256: sha, input: { name: "features", max_frames: 4 }, output: { name: "log_probs" } };
    const model = await loadModel(entry, { importOrt: async () => ort, fetchImpl, digest });
    expect(ort.env.wasm.wasmPaths).toBe(ORT_WASM_BASE);
    expect(ORT_WASM_BASE).toContain("onnxruntime-web@1.31.1");
    const out = await model.run(new Float32Array(10 * FEATURES), 10);
    expect(out.frames).toBe(4);
    expect(ort.session.run.mock.calls[0][0].features.dims).toEqual([1, 4, FEATURES]);
  });

  it("refuses a file that does not match its checksum", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, arrayBuffer: async () => bytes }));
    await expect(
      loadModel({ url: "/m.onnx", sha256: "0".repeat(64) }, { importOrt: async () => fakeOrt(), fetchImpl, digest })
    ).rejects.toThrow(/checksum/);
  });

  const lmJson = { kind: "char_ngram_wb", order: 2, start: "^", chars: " abhi", counts: { "": { h: 2, i: 2 }, "^": { h: 2 }, h: { i: 2 } } };
  const lmBytes = new TextEncoder().encode(JSON.stringify(lmJson)).buffer;
  const beamEntry = (lmSha) => ({
    url: "/m.onnx",
    sha256: sha,
    output: { name: "log_probs", decoder: "ctc_beam_lm", beam: { beam: 8, alpha: 1, beta: 0, prune: -8, top_k: 6, lm: { url: "/lm.json", sha256: lmSha } } },
  });
  const files = vi.fn(async (url) => ({ ok: true, arrayBuffer: async () => (url === "/lm.json" ? lmBytes : bytes) }));

  it("loads the language model for beam search, checked against its checksum", async () => {
    const lmSha = await digest(lmBytes);
    const model = await loadModel(beamEntry(lmSha), { importOrt: async () => fakeOrt(), fetchImpl: files, digest });
    expect(model.lm).toBeInstanceOf(CharNgram);
    expect(model.beam.alpha).toBe(1);
    expect(files).toHaveBeenCalledWith("/lm.json");
  });

  it("still works, letter by letter, when the language model can't be used", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const model = await loadModel(beamEntry("0".repeat(64)), { importOrt: async () => fakeOrt(), fetchImpl: files, digest });
    expect(model.lm).toBeNull();
    expect(model.beam).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("beam search on finished words", () => {
  it("shows greedy letters live, then lets the language model correct the finished word", async () => {
    // Frame 3 slightly prefers "b", but the language model has only ever seen "i" after "h".
    const model = fakeModel("hb");
    model.run = async () => {
      const rows = [["h", -0.05], [null], [["b", -0.6], ["i", -0.9]], [null]];
      const lp = new Float32Array(rows.length * LABELS.length).fill(-9);
      rows.forEach((row, t) => {
        if (row[0] === null) lp[t * LABELS.length] = -0.05;
        else if (typeof row[0] === "string") lp[t * LABELS.length + LABELS.indexOf(row[0])] = row[1];
        else row.forEach(([c, v]) => (lp[t * LABELS.length + LABELS.indexOf(c)] = v));
      });
      return { logProbs: lp, frames: rows.length };
    };
    model.beam = { beam: 8, alpha: 1, beta: 0, prune: -8, top_k: 6 };
    model.lm = new CharNgram({ kind: "char_ngram_wb", order: 2, start: "^", chars: " abhi", counts: { "": { h: 2, i: 2 }, "^": { h: 2 }, h: { i: 2 } } });
    const { hook, onWord, feed } = await setup(model);
    feed(withHand, 8);
    await waitFor(() => expect(hook.result.current.live).toBe("hb"));
    feed(noHand, END_FRAMES);
    await waitFor(() => expect(onWord).toHaveBeenCalled());
    expect(onWord.mock.calls[0][0]).toMatchObject({ text: "hi", decoder: "beam_lm", greedyText: "hb" });
  });
});
