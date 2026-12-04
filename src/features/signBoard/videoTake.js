/**
 * A take from a stretch of a signer's video, made in the browser with the same hand tracking as
 * the camera recorder (MediaPipe Holistic, landmarks/engine.js), so it is saved and shown exactly
 * like a recorded take.
 *
 * The video must come from a server that lets this page read its pixels (CORS: the signer videos
 * at video.talk-motion.com allow app.talk-motion.com), and the element needs crossOrigin="anonymous".
 */
import { loadEngine } from "../landmarks/engine";
import { slimResults, toLegacyResults } from "../landmarks/landmarkMath";
import { toRecordedLayout } from "./boardLogic";

export const MIN_SECONDS = 0.3;
export const MAX_SECONDS = 6;
export const FPS = 30;
const SEEK_TIMEOUT_MS = 15000;

export class VideoTakeError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Seek and wait until that frame can be read; false when it doesn't arrive in time. */
function seek(video, time) {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - time) < 0.001 && video.readyState >= 2) return resolve(true);
    const timer = setTimeout(() => {
      video.removeEventListener("seeked", done);
      resolve(false);
    }, SEEK_TIMEOUT_MS);
    function done() {
      clearTimeout(timer);
      video.removeEventListener("seeked", done);
      resolve(true);
    }
    video.addEventListener("seeked", done);
    video.currentTime = time;
  });
}

/**
 * Track [start, end] (seconds of the video) and resolve the take: [{ t (ms of the video), data }].
 * The video is stepped frame by frame (FPS a second): each step seeks, waits for that frame and
 * tracks it, so every frame is used however slow the computer is. onProgress(0..1). `signal`
 * (AbortSignal) stops it. Rejects with VideoTakeError: "short"/"long" (the part), "engine" (tracking
 * couldn't start or failed), "blocked" (the browser won't let the page read this video), "stalled".
 */
export async function takeFromVideo(video, start, end, { onProgress, signal, engineLoader = loadEngine } = {}) {
  if (!(end - start >= MIN_SECONDS)) throw new VideoTakeError("short", "Mark a longer part: at least a third of a second.");
  if (end - start > MAX_SECONDS) throw new VideoTakeError("long", `Mark a shorter part: at most ${MAX_SECONDS} seconds.`);
  let engine;
  try {
    engine = await engineLoader();
  } catch {
    throw new VideoTakeError("engine", "Hand tracking couldn't start in this browser.");
  }
  video.pause();
  const frames = [];
  const count = Math.max(2, Math.round((end - start) * FPS) + 1);
  for (let i = 0; i < count; i += 1) {
    if (signal?.aborted) throw new VideoTakeError("aborted", "Stopped.");
    const time = Math.min(end, start + i / FPS);
    const reached = await seek(video, time);
    if (!reached) throw new VideoTakeError("stalled", "The video stopped loading. Check your connection and try again.");
    let result;
    try {
      result = engine.landmarker.detectForVideo(video, performance.now());
    } catch (err) {
      const blocked = /secur|cross-origin|tainted/i.test(`${err?.name || ""} ${err?.message || ""}`);
      throw new VideoTakeError(
        blocked ? "blocked" : "engine",
        blocked ? "This browser won't let the page read this video." : "Hand tracking failed on this video."
      );
    }
    frames.push({ t: Math.round(time * 1000), data: slimResults(toLegacyResults(result)) });
    onProgress?.((i + 1) / count);
  }
  // frame times must rise (the server files frames by time)
  const rising = frames.filter((f, i) => i === 0 || f.t > frames[i - 1].t);
  return toRecordedLayout(rising, video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : null);
}
