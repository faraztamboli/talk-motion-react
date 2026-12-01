/**
 * Avatar signing track: the avatar signs a video's captions in step with it.
 *
 * The server glosses each caption once (getRecordingAvatarTrack); the page fetches the avatar's
 * movements for those glosses ahead of time (getConceptPoses), then signs each caption as the
 * video reaches it. When the signs take longer than the narrator, the avatar first speeds up a
 * little, then the video waits for it (if the viewer wants that).
 */

/** Avatar poses come from Starter Signs, which shares the poses of "Most common words used". */
export const AVATAR_MODEL_ID = "109";
/** The avatar never signs faster than this to catch up. */
export const MAX_CATCH_UP_SPEED = 1.25;
/** Pause the video when the next caption is this close and the avatar still has this much to sign. */
export const WAIT_LEAD_MS = 300;
export const WAIT_BACKLOG_MS = 500;
/** Play again once the avatar has less than this left. */
export const RESUME_BACKLOG_MS = 250;
/** A jump in the video's time bigger than this is a seek. */
export const SEEK_JUMP_MS = 2500;
/** Captions whose movements must be in hand before the avatar starts (about the first minute). */
export const READY_AHEAD = 12;

export const isEnglish = (language) => String(language || "").toLowerCase().split("-")[0] === "en";

/** getRecordingAvatarTrack reply -> { available, supported, cues: [{ startMs, endMs, text, gloss }], ready, total, pending, failed }. */
export function normalizeAvatarTrack(res) {
  const cues = (Array.isArray(res?.cues) ? res.cues : [])
    .map((c) => ({
      startMs: Number(c?.start_ms),
      endMs: Number(c?.end_ms),
      text: String(c?.text || ""),
      gloss: Array.isArray(c?.gloss) ? c.gloss.filter((w) => typeof w === "string" && w.trim()) : null,
    }))
    .filter((c) => Number.isFinite(c.startMs) && Number.isFinite(c.endMs))
    .sort((a, b) => a.startMs - b.startMs);
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    available: res?.available !== false,
    supported: res?.supported !== false,
    cues,
    total: num(res?.total) || cues.length,
    ready: num(res?.ready),
    pending: num(res?.pending),
    failed: num(res?.failed),
  };
}

/** Whether a track has anything the avatar can sign, now or once it's prepared. */
export const avatarTrackUsable = (track) =>
  Boolean(track?.available && track?.supported && track.cues?.some((c) => c.gloss === null || c.gloss.length > 0));

/** Index of the last caption that has started by `ms`; -1 before the first. */
export function lastStartedCue(cues, ms) {
  let lo = 0;
  let hi = (cues?.length || 0) - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].startMs <= ms) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** How fast the avatar signs so `backlogMs` of signs (at normal speed) fit before the next caption. */
export function catchUpSpeed(backlogMs, budgetMs, max = MAX_CATCH_UP_SPEED) {
  if (!(backlogMs > 0)) return 1;
  if (!(budgetMs > 0)) return max;
  return Math.min(max, Math.max(1, backlogMs / budgetMs));
}

/** Pause the video for the avatar: the next caption is about to start and the avatar is still busy. */
export const shouldWaitForAvatar = ({ msToNextCue, backlogMs }) =>
  msToNextCue >= 0 && msToNextCue <= WAIT_LEAD_MS && backlogMs > WAIT_BACKLOG_MS;

/**
 * The order to fetch caption movements in: from the caption at `fromIndex` to the end, then the
 * ones before it (for seeking back).
 */
export function prefetchOrder(cues, fromIndex) {
  const n = cues?.length || 0;
  if (!n) return [];
  const start = Math.max(0, Math.min(n - 1, fromIndex));
  const order = [];
  for (let i = start; i < n; i++) order.push(i);
  for (let i = 0; i < start; i++) order.push(i);
  return order;
}

/** Signing sources a viewer can pick, and which one plays first. */
export function signingSources({ hasSigner, hasAvatar, saved }) {
  const options = [...(hasSigner ? ["signer"] : []), ...(hasAvatar ? ["avatar"] : [])];
  if (!options.length) return { options: [], initial: "off" };
  options.push("off");
  const initial = options.includes(saved) ? saved : options[0];
  return { options, initial };
}
