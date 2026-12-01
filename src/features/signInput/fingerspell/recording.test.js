import { describe, expect, it, vi } from "vitest";
import { createRecorder, downloadJson, RECORDING_FORMAT } from "./recording";

const pt = (x) => ({ x, y: x / 2, z: -x / 10, visibility: 0.9 });
const handList = (x) => Array.from({ length: 21 }, (_, j) => pt(x + j / 100));
const pose = Array.from({ length: 33 }, (_, j) => pt(j / 100));

function frame(x, extra = {}) {
  return { rightHandLandmarks: handList(x), poseLandmarks: pose, faceLandmarks: handList(0.5), ...extra };
}

describe("fingerspelling recording", () => {
  it("keeps hands and shoulders only, never the face", () => {
    let t = 1000;
    const rec = createRecorder({ now: () => (t += 33) });
    rec.addFrame(frame(0.2), { aspect: 0.5625 });
    rec.addFrame({ leftHandLandmarks: handList(0.3) }, { aspect: 0.5625 });
    const json = rec.toJSON({ model: { id: "m" } });
    expect(json.format).toBe(RECORDING_FORMAT);
    expect(json.model.id).toBe("m");
    const [a, b] = json.frames;
    expect(a).toEqual({
      t: 0,
      aspect: 0.5625,
      left: null,
      right: handList(0.2).map((p) => [p.x, p.y, p.z]),
      shoulders: [[0.11, 0.055, -0.011], [0.12, 0.06, -0.012]],
      arms: [13, 14, 15, 16].map((j) => pt(j / 100)).map((p) => [p.x, p.y, p.z, 0.9]),
    });
    expect(b.left).toHaveLength(21);
    expect(b.right).toBeNull();
    expect(b.shoulders).toBeNull();
    expect(b.arms).toBeNull();
    expect(JSON.stringify(json)).not.toContain("face");
  });

  it("drops the oldest frames past the cap and keeps word positions absolute", () => {
    let t = 0;
    const rec = createRecorder({ maxFrames: 3, now: () => (t += 10) });
    rec.addFrame(frame(0.1));
    rec.addFrame(frame(0.1));
    rec.addWord({ text: "old", greedyText: "old" });
    rec.addFrame(frame(0.1));
    rec.addFrame(frame(0.1));
    rec.addFrame(frame(0.1));
    rec.addWord({ text: "new", greedyText: "nw" });
    const json = rec.toJSON();
    expect(rec.frameCount).toBe(3);
    expect(json.firstFrame).toBe(2);
    expect(json.words.map((w) => [w.text, w.endFrame])).toEqual([["new", 4]]);
    rec.clear();
    expect(rec.frameCount).toBe(0);
    expect(rec.toJSON().words).toEqual([]);
  });

  it("saves the file on this device", () => {
    const click = vi.fn();
    const a = { click, remove: vi.fn() };
    const doc = { createElement: () => a, body: { appendChild: vi.fn() } };
    const url = { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() };
    downloadJson("f.json", { a: 1 }, { document: doc, URL: url });
    expect(a.download).toBe("f.json");
    expect(a.href).toBe("blob:x");
    expect(click).toHaveBeenCalled();
  });
});
