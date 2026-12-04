import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const queue = vi.hoisted(() => ({ enqueued: [], stopped: 0, backlog: 0 }));
vi.mock("../../translator/useAvatarQueue", () => ({
  default: () => ({
    frame: null,
    label: null,
    playing: false,
    sample: () => null,
    enqueue: (items) => queue.enqueued.push(items.map((i) => i.word).join(" ")),
    stop: () => {
      queue.stopped += 1;
    },
    backlogMs: () => queue.backlog,
  }),
}));

import {
  MAX_CATCH_UP_SPEED,
  avatarTrackUsable,
  catchUpSpeed,
  isEnglish,
  lastStartedCue,
  normalizeAvatarTrack,
  prefetchOrder,
  shouldWaitForAvatar,
  signingSources,
} from "./avatarTrack";
import useAvatarTrack from "./useAvatarTrack";

const CUES = [
  { startMs: 0, endMs: 2000, text: "Hi", gloss: ["hi"] },
  { startMs: 2000, endMs: 4000, text: "A food chain", gloss: ["food", "chain"] },
  { startMs: 4000, endMs: 5000, text: "[Music]", gloss: [] },
  { startMs: 5000, endMs: 7000, text: "hi", gloss: ["hi"] },
];

describe("avatar track helpers", () => {
  it("normalizes the server's track, keeping 'not glossed yet' apart from 'nothing to sign'", () => {
    const track = normalizeAvatarTrack({
      ok: true,
      available: true,
      supported: true,
      cues: [
        { start_ms: 2000, end_ms: 3000, text: "B", gloss: null },
        { start_ms: 0, end_ms: 1000, text: "[Music]", gloss: [] },
        { start_ms: 1000, end_ms: 2000, text: "Hi", gloss: ["hi", " "] },
        { start_ms: "x", end_ms: 1 },
      ],
      total: 3,
      ready: 2,
      pending: 1,
      failed: 0,
    });
    expect(track.cues.map((c) => [c.startMs, c.gloss])).toEqual([[0, []], [1000, ["hi"]], [2000, null]]);
    expect(track).toMatchObject({ available: true, supported: true, total: 3, ready: 2, pending: 1, failed: 0 });
    expect(avatarTrackUsable(track)).toBe(true);
    expect(avatarTrackUsable(normalizeAvatarTrack({ cues: [{ start_ms: 0, end_ms: 1, gloss: [] }] }))).toBe(false);
    expect(avatarTrackUsable({ ...track, supported: false })).toBe(false);
    expect(avatarTrackUsable(null)).toBe(false);
    expect(isEnglish("en-US") && isEnglish("EN") && !isEnglish("es")).toBe(true);
  });

  it("finds the caption under way, speeds up within limits, and knows when to wait", () => {
    expect([-1, 0, 0, 1, 3].map((_, i) => lastStartedCue(CUES, [-5, 0, 1999, 2000, 9000][i]))).toEqual([-1, 0, 0, 1, 3]);
    expect(catchUpSpeed(0, 1000)).toBe(1);
    expect(catchUpSpeed(1100, 1000)).toBeCloseTo(1.1);
    expect(catchUpSpeed(5000, 1000)).toBe(MAX_CATCH_UP_SPEED);
    expect(catchUpSpeed(500, 0)).toBe(MAX_CATCH_UP_SPEED);
    expect(shouldWaitForAvatar({ msToNextCue: 200, backlogMs: 900 })).toBe(true);
    expect(shouldWaitForAvatar({ msToNextCue: 200, backlogMs: 100 })).toBe(false);
    expect(shouldWaitForAvatar({ msToNextCue: 2000, backlogMs: 900 })).toBe(false);
    expect(prefetchOrder(CUES, 2)).toEqual([2, 3, 0, 1]);
  });

  it("offers the signer first, the avatar, and off, remembering the viewer's choice", () => {
    expect(signingSources({ hasSigner: true, hasAvatar: true, saved: null })).toEqual({ options: ["signer", "avatar", "off"], initial: "signer" });
    expect(signingSources({ hasSigner: true, hasAvatar: true, saved: "avatar" }).initial).toBe("avatar");
    expect(signingSources({ hasSigner: false, hasAvatar: true, saved: "signer" })).toEqual({ options: ["avatar", "off"], initial: "avatar" });
    expect(signingSources({ hasSigner: false, hasAvatar: true, saved: "off" }).initial).toBe("off");
    expect(signingSources({ hasSigner: false, hasAvatar: false, saved: "avatar" })).toEqual({ options: [], initial: "off" });
  });
});

describe("useAvatarTrack", () => {
  const moves = (gloss) => gloss.map((w) => ({ word: w, frames: [{}], fps: 15 }));
  let loadMoves;
  let player;

  const start = (props = {}) =>
    renderHook((p) => useAvatarTrack(p), {
      initialProps: { cues: CUES, enabled: true, time: 0, playing: false, playerRef: player, keepUp: true, loadMoves, ...props },
    });

  beforeEach(() => {
    queue.enqueued = [];
    queue.stopped = 0;
    queue.backlog = 0;
    loadMoves = vi.fn(async (gloss) => moves(gloss));
    player = { current: { pause: vi.fn(), play: vi.fn() } };
  });

  afterEach(() => vi.useRealTimers());

  it("fetches every sentence's movements once, before playing", async () => {
    const { result } = start();
    await act(async () => {});
    expect(loadMoves.mock.calls.map((c) => c[0].join(" "))).toEqual(["hi", "food chain"]); // "hi" twice, [Music] never
    expect(result.current).toMatchObject({ loaded: 2, toLoad: 2, aheadReady: true, waiting: null });
  });

  it("signs each caption as it starts and speeds up when it falls behind", async () => {
    const { result, rerender } = start();
    await act(async () => {});
    const props = { cues: CUES, enabled: true, playerRef: player, keepUp: true, loadMoves };
    rerender({ ...props, time: 0, playing: true });
    expect(queue.enqueued).toEqual(["hi"]);
    queue.backlog = 3000; // 3 s still to sign, 2 s until the next caption
    rerender({ ...props, time: 2.0, playing: true });
    expect(queue.enqueued).toEqual(["hi", "food chain"]);
    expect(result.current.speed).toBe(MAX_CATCH_UP_SPEED);
    queue.backlog = 0;
    rerender({ ...props, time: 5.0, playing: true });
    expect(queue.enqueued).toEqual(["hi", "food chain", "hi"]); // [Music] has nothing to sign
    expect(result.current.speed).toBe(1);
  });

  it("holds the video just before the next caption while the avatar is busy, then plays on", async () => {
    vi.useFakeTimers();
    const { result, rerender } = start();
    await act(async () => {});
    const props = { cues: CUES, enabled: true, playerRef: player, keepUp: true, loadMoves };
    rerender({ ...props, time: 0, playing: true });
    queue.backlog = 1500;
    rerender({ ...props, time: 1.8, playing: true });
    expect(player.current.pause).toHaveBeenCalledTimes(1);
    expect(result.current.waiting).toBe("catching-up");
    rerender({ ...props, time: 1.8, playing: false });
    queue.backlog = 100;
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(player.current.play).toHaveBeenCalledTimes(1);
    expect(result.current.waiting).toBeNull();
  });

  it("without keep-up, never pauses the video and drops a long backlog for the newest caption", async () => {
    const { rerender } = start({ keepUp: false });
    await act(async () => {});
    const props = { cues: CUES, enabled: true, playerRef: player, keepUp: false, loadMoves };
    rerender({ ...props, time: 0, playing: true });
    rerender({ ...props, time: 1.0, playing: true });
    queue.backlog = 1500;
    rerender({ ...props, time: 1.8, playing: true });
    rerender({ ...props, time: 2.0, playing: true });
    expect(player.current.pause).not.toHaveBeenCalled();
    expect(queue.stopped).toBe(1);
    expect(queue.enqueued).toEqual(["hi", "food chain"]);
  });

  it("starts again from the right caption after a seek, and stops when turned off", async () => {
    const { rerender } = start();
    await act(async () => {});
    const props = { cues: CUES, enabled: true, playerRef: player, keepUp: true, loadMoves };
    rerender({ ...props, time: 0, playing: true });
    rerender({ ...props, time: 5.5, playing: true }); // seek into the last caption
    expect(queue.stopped).toBe(1);
    expect(queue.enqueued).toEqual(["hi", "hi"]);
    rerender({ ...props, time: 5.6, playing: true, enabled: false });
    expect(queue.stopped).toBe(2);
  });

  it("reports when the server refuses the avatar's signs, and still lets the video play", async () => {
    loadMoves = vi.fn(async () => {
      throw new Error("Sorry, you can't use this model!");
    });
    const { result } = start({ loadMoves });
    await act(async () => {});
    expect(result.current.loadError).toMatch(/can't use this model/);
    expect(result.current.aheadReady).toBe(true); // nothing to wait for
  });

  it("fetches the movements again, from the chosen sign set, when the viewer changes it", async () => {
    const { rerender } = start();
    await act(async () => {});
    expect(loadMoves.mock.calls.map((c) => c[1])).toEqual(["talkmotion", "talkmotion"]);
    rerender({ cues: CUES, enabled: true, time: 0, playing: false, playerRef: player, keepUp: true, loadMoves, signSet: "phone" });
    await act(async () => {});
    expect(loadMoves.mock.calls.slice(2).map((c) => [c[0].join(" "), c[1]])).toEqual([["hi", "phone"], ["food chain", "phone"]]);
  });

  it("does nothing while the avatar isn't chosen", async () => {
    const { rerender } = start({ enabled: false });
    await act(async () => {});
    rerender({ cues: CUES, enabled: false, time: 0, playing: true, playerRef: player, keepUp: true, loadMoves });
    expect(loadMoves).not.toHaveBeenCalled();
    expect(queue.enqueued).toEqual([]);
  });
});
