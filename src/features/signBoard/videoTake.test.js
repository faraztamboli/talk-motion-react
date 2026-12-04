import { describe, expect, it, vi } from "vitest";
import { FPS, takeFromVideo } from "./videoTake";

/** A paused video that can be sought; "seeked" follows each seek (unless it never loads). */
function fakeVideo({ stuck = false } = {}) {
  const listeners = {};
  let time = 5;
  const v = {
    readyState: 4,
    pause: vi.fn(),
    play: vi.fn(),
    addEventListener: (name, fn) => (listeners[name] = fn),
    removeEventListener: (name) => delete listeners[name],
  };
  Object.defineProperty(v, "currentTime", {
    get: () => time,
    set: (value) => {
      time = value;
      if (!stuck) setTimeout(() => listeners.seeked?.(), 0);
    },
  });
  return v;
}

const hand = Array.from({ length: 21 }, () => ({ x: 0.4, y: 0.5, z: 0 }));
const engine = (detect) => async () => ({ landmarker: { detectForVideo: detect } });

describe("takeFromVideo", () => {
  it("tracks every frame of the marked part, stepping through it, in video time", async () => {
    const v = fakeVideo();
    const seen = [];
    const detect = vi.fn((video) => {
      seen.push(video.currentTime);
      return { rightHandLandmarks: [hand] };
    });
    const progress = [];
    const frames = await takeFromVideo(v, 1.0, 1.5, { engineLoader: engine(detect), onProgress: (p) => progress.push(p) });
    expect(frames).toHaveLength(Math.round(0.5 * FPS) + 1);
    expect(frames[0].t).toBe(1000);
    expect(frames.at(-1).t).toBe(1500);
    expect(seen[1] - seen[0]).toBeCloseTo(1 / FPS, 5);
    expect(frames.every((f, i) => i === 0 || f.t > frames[i - 1].t)).toBe(true);
    expect(frames[0].data.leftHandLandmarks).toHaveLength(21); // legacy mirrored layout: the right hand is labelled left
    expect(progress.at(-1)).toBe(1);
    expect(v.pause).toHaveBeenCalled();
    expect(v.play).not.toHaveBeenCalled();
  });

  it("refuses parts too short or too long", async () => {
    await expect(takeFromVideo(fakeVideo(), 1, 1.1, { engineLoader: engine(() => ({})) })).rejects.toMatchObject({ code: "short" });
    await expect(takeFromVideo(fakeVideo(), 1, 9, { engineLoader: engine(() => ({})) })).rejects.toMatchObject({ code: "long" });
  });

  it("says when the browser won't let the page read the video", async () => {
    const detect = () => {
      throw new DOMException("The video element contains cross-origin data", "SecurityError");
    };
    await expect(takeFromVideo(fakeVideo(), 0, 1, { engineLoader: engine(detect) })).rejects.toMatchObject({ code: "blocked" });
  });

  it("says when hand tracking can't start, and when the video stops loading", async () => {
    const broken = async () => {
      throw new Error("no wasm");
    };
    await expect(takeFromVideo(fakeVideo(), 0, 1, { engineLoader: broken })).rejects.toMatchObject({ code: "engine" });
    vi.useFakeTimers();
    try {
      const pending = takeFromVideo(fakeVideo({ stuck: true }), 0, 1, { engineLoader: engine(() => ({})) });
      const check = expect(pending).rejects.toMatchObject({ code: "stalled" });
      await vi.advanceTimersByTimeAsync(16000);
      await check;
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops when asked", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(takeFromVideo(fakeVideo(), 0, 1, { engineLoader: engine(() => ({})), signal: controller.signal })).rejects.toMatchObject({ code: "aborted" });
  });
});
