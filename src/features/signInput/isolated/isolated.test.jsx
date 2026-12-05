import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import useSharedSignModel, { everydayFirst, predictSign, topPredictions } from "./useSharedSignModel";
import useSignRecognizer from "../useSignRecognizer";
import { FEATURES } from "./features";

vi.mock("../../../api/rpc", () => ({
  rpc: vi.fn(async () => {
    throw new Error("the server must not be asked");
  }),
  hasRpc: () => false,
  sessionToken: () => "tok",
  rpcErrorMessage: (err, fallback) => fallback,
}));

const hand = (cx) => Array.from({ length: 21 }, (_, j) => ({ x: cx + j * 0.002, y: 0.5 + j * 0.003, z: 0 }));
const frame = (cx) => ({ rightHandLandmarks: hand(cx) });

const ENTRY = {
  id: "signs-is1-test",
  kind: "signs",
  version: "is1-test",
  url: "/sign-models/is1-test/model.onnx",
  sha256: "a".repeat(64),
  input: { features: FEATURES, max_frames: 128 },
  labels: ["hello", "thank you", "water"],
  thresholds: { firm: 0.6, tentative: 0.3 },
};

function fakeModel(probs) {
  const calls = [];
  return {
    calls,
    async run(features, frames) {
      calls.push({ length: features.length, frames });
      return { output: Float32Array.from(probs), logProbs: Float32Array.from(probs), frames };
    },
  };
}

describe("shared isolated-sign model", () => {
  it("names everyday signs first in hints", () => {
    expect(everydayFirst(["TV", "after", "water", "hello", "zebra", "thank you"])).toEqual(["hello", "thank you", "water", "TV", "after", "zebra"]);
    expect(everydayFirst(undefined)).toEqual([]);
  });

  it("ranks the most likely signs", () => {
    const top = topPredictions(Float32Array.from([0.1, 0.7, 0.2]), ["a", "b", "c"], 2);
    expect(top.map((p) => p.word)).toEqual(["b", "c"]);
    expect(top[0].confidence).toBeCloseTo(0.7, 5);
  });

  it("turns a segment into is1 features and predictions; no hands, no prediction", async () => {
    const model = fakeModel([0.1, 0.8, 0.1]);
    const frames = [0.4, 0.42, 0.44].map((x, i) => ({ t: i, data: frame(x) }));
    const out = await predictSign(model, frames, 1.5, ENTRY.labels);
    expect(out[0].word).toBe("thank you");
    expect(out[0].confidence).toBeCloseTo(0.8, 5);
    expect(model.calls[0]).toEqual({ length: 3 * FEATURES, frames: 3 });
    expect(await predictSign(model, [{ t: 0, data: {} }], 1.5, ENTRY.labels)).toEqual([]);
  });

  it("loads the registry entry and reports its state", async () => {
    const load = vi.fn(async () => fakeModel([0.9, 0.05, 0.05]));
    const { result } = renderHook(() => useSharedSignModel(ENTRY, load));
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(load).toHaveBeenCalledWith(ENTRY);
    expect(result.current.labels).toEqual(ENTRY.labels);
    const { result: off } = renderHook(() => useSharedSignModel(null, load));
    expect(off.current.status).toBe("off");
    const failing = renderHook(() => useSharedSignModel({ ...ENTRY, sha256: "b".repeat(64) }, async () => Promise.reject(new Error("checksum"))));
    await waitFor(() => expect(failing.result.current.status).toBe("failed"));
  });

  it("the recognizer uses the shared model, not the server, with the entry's thresholds", async () => {
    const load = async () => fakeModel([0.05, 0.9, 0.05]);
    const onSentence = vi.fn();
    const { result } = renderHook(() => {
      const shared = useSharedSignModel(ENTRY, load);
      return { shared, rec: useSignRecognizer({ modelId: null, sharedModel: shared, autoSend: false, onSentence, toEnglish: async () => null }) };
    });
    await waitFor(() => expect(result.current.shared.ready).toBe(true));
    expect(result.current.rec.recognitionMode).toBe("ready");
    expect(result.current.rec.fullFace).toBe(false);
    // a hand moving across the frame, then still: one sign
    act(() => {
      for (let i = 0; i < 20; i++) result.current.rec.onFrame(frame(0.3 + i * 0.02), { timestamp: i * 33, aspect: 1.78 });
      for (let i = 20; i < 30; i++) result.current.rec.onFrame(frame(0.7), { timestamp: i * 33, aspect: 1.78 });
    });
    await waitFor(() => expect(result.current.rec.words).toHaveLength(1));
    expect(result.current.rec.words[0]).toMatchObject({ word: "thank you", status: "firm" });
    act(() => result.current.rec.send());
    await waitFor(() => expect(onSentence).toHaveBeenCalled());
    expect(onSentence.mock.calls[0][1]).toEqual(["thank you"]);
    expect(onSentence.mock.calls[0][2].modelVersion).toBe("signs:is1-test");
  });
});
