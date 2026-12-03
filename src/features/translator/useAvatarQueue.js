import { useCallback, useEffect, useRef, useState } from "react";
import { framesForItem, lerpFrame } from "./avatarFrames";

/** After the last sign, the avatar holds its last frame this long, then relaxes. */
export const HOLD_MS = 800;

/**
 * Fingerspelling runs at a fluent signer's pace, about 3.5 letters a second: a letter's frames play
 * at LETTER_FPS, and the letters of one word blend into each other in LETTER_TRANSITION_FRAMES
 * (about 0.27 s a letter; it was 0.8 s). The rig settles a handshape in ~80 ms, well inside that.
 */
export const LETTER_FPS = 30;
export const LETTER_TRANSITION_FRAMES = 2;

/** Frames per second an item plays at (before the speed setting). */
export const itemFps = (item) => (item?.fingerspelled ? LETTER_FPS : Math.max(5, Math.min(30, Number(item?.fps) || 15)));

/**
 * Plays avatar pose items one after another, with short blends between signs.
 * Items: { label, frames, fps, mirrored } (getConceptPoses). `frame` is the frame to draw, in
 * viewer orientation; `label` is the word being signed.
 *
 * `frame` changes at the clip's frame rate (25 a second at most). A view that draws on every
 * screen refresh calls `sample(now)` instead: the frame blended between the current frame and
 * the next by the time since the current one was shown, so motion is smooth, not stepped. It is
 * null when nothing is playing and the hold after the last sign is over.
 *
 * `backlogMs()` is how long the avatar still has to sign (the rest of the current sign and the
 * queued ones) at the current speed, so a caller can keep it in step with a video.
 */
export default function useAvatarQueue({ speed = 1 } = {}) {
  const [frame, setFrame] = useState(null);
  const [label, setLabel] = useState(null);
  const [playing, setPlaying] = useState(false);
  const queueRef = useRef([]);
  const timerRef = useRef(null);
  const lastFrameRef = useRef(null);
  const playingRef = useRef(false);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  // What sample() blends: the frame shown, the one after it, when it was shown and for how long
  const clockRef = useRef({ current: null, next: null, at: 0, ms: 1, endedAt: 0 });
  // Frames of the current sign still to show, and its frame rate (for backlogMs)
  const leftRef = useRef({ frames: 0, fps: 15 });
  const lastItemRef = useRef(null); // the item played last, to blend letters of one word quickly

  const playNext = useCallback(() => {
    const item = queueRef.current.shift();
    if (!item) {
      leftRef.current = { frames: 0, fps: 15 };
      playingRef.current = false;
      clockRef.current = { ...clockRef.current, next: null, endedAt: performance.now() };
      setPlaying(false);
      setLabel(null);
      return;
    }
    playingRef.current = true;
    setPlaying(true);
    setLabel(item.label || item.word || null);
    // Once the avatar has relaxed, the next sentence starts from rest, not from the last sign
    const { endedAt } = clockRef.current;
    if (endedAt && performance.now() - endedAt > HOLD_MS) lastFrameRef.current = null;
    const prev = lastItemRef.current;
    const nextLetter = item.fingerspelled && prev?.fingerspelled && prev.word === item.word;
    lastItemRef.current = item;
    const frames = framesForItem(item, lastFrameRef.current, nextLetter ? { transitionFrames: LETTER_TRANSITION_FRAMES } : undefined);
    const fps = itemFps(item);
    let index = 0;
    const step = () => {
      if (index >= frames.length) {
        if (frames.length) lastFrameRef.current = frames[frames.length - 1];
        playNext();
        return;
      }
      const ms = 1000 / (fps * speedRef.current);
      leftRef.current = { frames: frames.length - index, fps };
      clockRef.current = { current: frames[index], next: frames[index + 1] || null, at: performance.now(), ms, endedAt: 0 };
      setFrame(frames[index]);
      index += 1;
      timerRef.current = setTimeout(step, ms);
    };
    step();
  }, []);

  const enqueue = useCallback(
    (items) => {
      const playable = (items || []).filter((i) => Array.isArray(i?.frames) && i.frames.length > 0);
      if (!playable.length) return;
      queueRef.current.push(...playable);
      if (!playingRef.current) playNext();
    },
    [playNext]
  );

  const stop = useCallback(() => {
    queueRef.current = [];
    clearTimeout(timerRef.current);
    timerRef.current = null;
    playingRef.current = false;
    lastFrameRef.current = null;
    lastItemRef.current = null;
    leftRef.current = { frames: 0, fps: 15 };
    clockRef.current = { current: null, next: null, at: 0, ms: 1, endedAt: 0 };
    setPlaying(false);
    setLabel(null);
    setFrame(null);
  }, []);

  const sample = useCallback((now = performance.now()) => {
    const c = clockRef.current;
    if (!c.current) return null;
    if (c.endedAt && now - c.endedAt > HOLD_MS) return null;
    if (!c.next) return c.current;
    const w = Math.max(0, Math.min(1, (now - c.at) / c.ms));
    return w <= 0 ? c.current : lerpFrame(c.current, c.next, w);
  }, []);

  const backlogMs = useCallback(() => {
    const speed = speedRef.current || 1;
    const current = (leftRef.current.frames * 1000) / (leftRef.current.fps * speed);
    return queueRef.current.reduce((ms, i) => ms + (i.frames.length * 1000) / (itemFps(i) * speed), current);
  }, []);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  return { frame, label, playing, enqueue, stop, sample, backlogMs };
}
