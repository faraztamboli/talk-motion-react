/**
 * A diagnostic recording of what the fingerspelling model was given and what it read, so a
 * misreading can be replayed offline against the training pipeline
 * (a replay script run against server/sign_models).
 *
 * Only hand points, the shoulders, elbows and wrists are kept (no video, no face), in the same
 * convention the recognizer sees, plus each word read. The file is saved on the person's own
 * device; nothing is uploaded.
 */

export const RECORDING_FORMAT = "tm-fingerspell-recording/1";
/** About five minutes at 30 fps; older frames are dropped first. */
export const MAX_RECORDED_FRAMES = 9000;
const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
/** Elbows and wrists (13-16): whether an arm is raised decides when a word ends. */
const ARM_POINTS = [13, 14, 15, 16];

const point = (p) => (p ? [p.x, p.y, p.z ?? 0] : null);
const armPoint = (p) => (p ? [p.x, p.y, p.z ?? 0, p.visibility ?? null] : null);
const hand = (list) => (Array.isArray(list) && list.length >= 21 ? list.slice(0, 21).map(point) : null);

export function createRecorder({ maxFrames = MAX_RECORDED_FRAMES, now = () => performance.now() } = {}) {
  let frames = [];
  let words = [];
  let dropped = 0;
  let started = null;

  return {
    addFrame(frame, meta = {}) {
      const t = now();
      if (started === null) started = t;
      const pose = frame?.poseLandmarks;
      frames.push({
        t: Math.round(t - started),
        aspect: meta.aspect ?? null,
        left: hand(frame?.leftHandLandmarks),
        right: hand(frame?.rightHandLandmarks),
        shoulders: pose ? [point(pose[LEFT_SHOULDER]), point(pose[RIGHT_SHOULDER])] : null,
        arms: pose ? ARM_POINTS.map((j) => armPoint(pose[j])) : null,
      });
      if (frames.length > maxFrames) {
        const extra = frames.length - maxFrames;
        frames = frames.slice(extra);
        dropped += extra;
        words = words.filter((w) => w.endFrame >= dropped);
      }
    },
    /** A word the recognizer finished, ending at the latest recorded frame. */
    addWord(word) {
      words.push({ ...word, endFrame: dropped + frames.length - 1, t: started === null ? 0 : Math.round(now() - started) });
    },
    get frameCount() {
      return frames.length;
    },
    get seconds() {
      return frames.length ? Math.round(frames[frames.length - 1].t / 1000) : 0;
    },
    clear() {
      frames = [];
      words = [];
      dropped = 0;
      started = null;
    },
    toJSON(info = {}) {
      return { format: RECORDING_FORMAT, createdAt: new Date().toISOString(), ...info, firstFrame: dropped, frames, words };
    },
  };
}

/** Save a JSON object as a file on this device. */
export function downloadJson(filename, data, { document: doc = globalThis.document, URL: url = globalThis.URL } = {}) {
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const href = url.createObjectURL(blob);
  const a = doc.createElement("a");
  a.href = href;
  a.download = filename;
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => url.revokeObjectURL(href), 1000);
}
