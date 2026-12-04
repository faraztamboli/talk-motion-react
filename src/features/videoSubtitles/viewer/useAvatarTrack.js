import { useEffect, useMemo, useRef, useState } from "react";
import useAvatarQueue from "../../translator/useAvatarQueue";
import { movesForGloss } from "./avatarPoseBook";
import { DEFAULT_SIGN_SET, applySignSet, isExperimentalSet, prepareSignSet } from "../../translator/avatar/signSets";
import { hasRpc, rpc, sessionToken } from "../../../api/rpc";
import {
  AVATAR_MODEL_ID,
  READY_AHEAD,
  RESUME_BACKLOG_MS,
  SEEK_JUMP_MS,
  WAIT_BACKLOG_MS,
  WAIT_LEAD_MS,
  catchUpSpeed,
  lastStartedCue,
  prefetchOrder,
  shouldWaitForAvatar,
} from "./avatarTrack";

const CONCURRENCY = 2;
const RESUME_CHECK_MS = 150;
// After the page pauses the video for the avatar, a "playing" report within this time is the
// pause still arriving; later, it's the viewer pressing play themselves.
const OVERRIDE_AFTER_MS = 1000;

const keyOf = (gloss) => gloss.join(" ");

/**
 * The avatar's movements for one caption's gloss, from the pose file the page downloads once
 * (avatarPoseBook.js); asks the server only if that file can't be loaded.
 */
export async function loadMovesDefault(gloss, signSet = DEFAULT_SIGN_SET) {
  const items = await movesForGloss(gloss, { askServer: fetchMoves });
  if (!isExperimentalSet(signSet)) return items;
  await prepareSignSet(signSet, gloss);
  return applySignSet(items, signSet);
}

/**
 * Asking the server for the movements of one caption's gloss; [] when there are none. getAvatarPoses serves
 * any signed-in viewer; older servers only have getConceptPoses, which needs a model the viewer
 * may use. Throws when the server refuses, so the page can say so.
 */
export async function fetchMoves(gloss) {
  if (!gloss?.length) return [];
  let res;
  if (hasRpc("getAvatarPoses")) res = await rpc("getAvatarPoses", [sessionToken(), gloss]);
  else if (hasRpc("getConceptPoses")) res = await rpc("getConceptPoses", [sessionToken(), AVATAR_MODEL_ID, gloss]);
  else throw new Error("This server can't show the avatar yet.");
  return Array.isArray(res?.items) ? res.items : [];
}

/**
 * Signs a video's captions with the avatar, in step with the video.
 *
 * As soon as the track is known, the movements for every caption are fetched in the background,
 * the ones from the current position first, so they are in hand before each caption starts.
 * When a caption starts, its signs are queued; when the signs take longer than the narrator, the
 * avatar speeds up (up to MAX_CATCH_UP_SPEED). With keepUp, the video also waits just before the
 * next caption while the avatar is still busy, or while that caption's movements are still
 * loading, and plays on by itself. Pressing play overrides the wait. Without keepUp the avatar
 * skips to the newest caption instead.
 *
 * waiting: null, "loading" or "catching-up" while the page holds the video for the avatar.
 */
export default function useAvatarTrack({ cues, enabled, time, playing, playerRef, keepUp, signSet = DEFAULT_SIGN_SET, loadMoves = loadMovesDefault }) {
  const [speed, setSpeed] = useState(1);
  const speedRef = useRef(1);
  speedRef.current = speed;
  const avatar = useAvatarQueue({ speed });
  const movesRef = useRef(new Map()); // gloss key -> movements
  const [, setLoaded] = useState(0); // re-renders as movements arrive
  const [waiting, setWaiting] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const waitingRef = useRef({ reason: null, since: 0 });
  const lastCueRef = useRef(-1);
  const lastMsRef = useRef(null);
  const cuesRef = useRef(cues);
  cuesRef.current = cues;

  const glossKeys = useMemo(() => {
    const unique = new Map();
    cues.forEach((c) => c.gloss?.length && unique.set(keyOf(c.gloss), c.gloss));
    return unique;
  }, [cues]);
  const signature = useMemo(() => [...glossKeys.keys()].join("|"), [glossKeys]);

  const movesOf = (cue) => (cue?.gloss?.length ? movesRef.current.get(keyOf(cue.gloss)) : []);
  const movesReady = (cue) => movesOf(cue) !== undefined;

  const setWait = (reason) => {
    waitingRef.current = { reason, since: reason ? performance.now() : 0 };
    setWaiting(reason);
  };

  // Another sign set: the movements are fetched again for it.
  const setRef = useRef(signSet);
  if (setRef.current !== signSet) {
    setRef.current = signSet;
    movesRef.current = new Map();
  }

  // Fetch movements ahead of time, from the current caption on.
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    const list = cuesRef.current;
    const from = Math.max(0, lastStartedCue(list, lastMsRef.current ?? 0));
    const todo = [];
    const seen = new Set();
    prefetchOrder(list, from).forEach((i) => {
      const gloss = list[i].gloss;
      if (!gloss?.length) return;
      const key = keyOf(gloss);
      if (seen.has(key) || movesRef.current.has(key)) return;
      seen.add(key);
      todo.push(gloss);
    });
    let next = 0;
    const worker = async () => {
      while (!cancelled && next < todo.length) {
        const gloss = todo[next++];
        let items = [];
        try {
          items = await loadMoves(gloss, signSet);
        } catch (err) {
          items = []; // signed as nothing rather than holding the video, but say so
          if (!cancelled) setLoadError(err?.message || "The avatar's signs couldn't be loaded.");
        }
        if (cancelled) return;
        movesRef.current.set(keyOf(gloss), items);
        setLoaded((n) => n + 1);
      }
    };
    for (let i = 0; i < CONCURRENCY; i++) worker();
    return () => {
      cancelled = true;
    };
  }, [enabled, signature, loadMoves, signSet]);

  // Follow the video: queue each caption's signs as it starts; hold the video if asked to.
  useEffect(() => {
    if (!enabled) return;
    const list = cuesRef.current;
    const ms = time * 1000;
    const prev = lastMsRef.current;
    lastMsRef.current = ms;
    const index = lastStartedCue(list, ms);
    if (prev === null || ms < prev - 50 || ms - prev > SEEK_JUMP_MS) {
      if (prev !== null) avatar.stop();
      // Landing inside a caption signs it from its start; landing between captions waits for the next.
      lastCueRef.current = index >= 0 && ms < list[index].endMs ? index - 1 : index;
    }
    const wait = waitingRef.current;
    if (playing && wait.reason && performance.now() - wait.since > OVERRIDE_AFTER_MS) setWait(null);
    if (!playing) return;

    if (index > lastCueRef.current) {
      // Without keepUp, a caption that starts while the avatar is well behind replaces the backlog.
      const from = keepUp ? lastCueRef.current + 1 : index;
      if (!keepUp && avatar.backlogMs() > WAIT_BACKLOG_MS) avatar.stop();
      for (let i = Math.max(0, from); i <= index; i++) {
        const moves = movesOf(list[i]);
        if (moves?.length) avatar.enqueue(moves);
      }
      lastCueRef.current = index;
      const next = list[index + 1];
      const atNormalSpeed = avatar.backlogMs() * speedRef.current;
      setSpeed(catchUpSpeed(atNormalSpeed, next ? next.startMs - ms : Infinity));
    }

    const next = list[lastCueRef.current + 1];
    if (keepUp && next && !waitingRef.current.reason) {
      const msToNextCue = next.startMs - ms;
      const loading = msToNextCue >= 0 && msToNextCue <= WAIT_LEAD_MS && !movesReady(next);
      if (loading || shouldWaitForAvatar({ msToNextCue, backlogMs: avatar.backlogMs() })) {
        setWait(loading ? "loading" : "catching-up");
        playerRef?.current?.pause?.();
      }
    }
  }, [time, playing, enabled, keepUp]);

  // While the video waits, play on as soon as the avatar is free and the next movements are in.
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setInterval(() => {
      const next = cuesRef.current[lastCueRef.current + 1];
      if (movesReady(next) && avatar.backlogMs() < RESUME_BACKLOG_MS) {
        setWait(null);
        playerRef?.current?.play?.();
      }
    }, RESUME_CHECK_MS);
    return () => clearInterval(timer);
  }, [waiting]);

  // Turning the avatar off stops it, and lets a held video play on.
  useEffect(() => {
    if (enabled) return;
    avatar.stop();
    if (waitingRef.current.reason) {
      setWait(null);
      playerRef?.current?.play?.();
    }
    lastMsRef.current = null;
  }, [enabled]);

  const from = Math.max(0, lastStartedCue(cues, time * 1000));
  const aheadReady = cues.slice(from, from + READY_AHEAD).every((c) => !c.gloss?.length || movesRef.current.has(keyOf(c.gloss)));

  const loaded = [...glossKeys.keys()].filter((k) => movesRef.current.has(k)).length;

  return { avatar, waiting, speed, loaded, toLoad: glossKeys.size, aheadReady, loadError };
}
