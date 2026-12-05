/**
 * Feature spec is1 for the isolated-sign model. A line-for-line port of
 * talkmotion server/sign_models/isolated/features.py; is1_parity.json (generated there) keeps the
 * two identical. Change one, change both, and bump SPEC.
 *
 * Input: web frames ({ leftHandLandmarks?, rightHandLandmarks?, poseLandmarks? }) and
 * aspect = video height / width. Output: { features: Float32Array of kept frames x FEATURES,
 * frames, kept }.
 *
 * The dominant hand (found in more frames; ties go right) decides the mirroring, so it always looks
 * like a right hand. Each hand gives its shape in palm units (60), its wrist relative to the
 * shoulders (2), wrist, thumb tip and index tip relative to the nose (6) and a found flag (1); the
 * body gives the two elbows ordered by x and the middle of the mouth relative to the shoulders (6)
 * and a shoulders-found flag (1).
 */

export const SPEC = "is1";
export const HAND_FEATURES = 69;
export const BODY_FEATURES = 7;
export const FEATURES = 2 * HAND_FEATURES + BODY_FEATURES;
export const MAX_GAP = 4;
export const MAX_FRAMES = 128;
const CLIP = 10;
const FINGER_BASES = [5, 9, 13, 17];
const TIPS = [0, 4, 8];
const NOSE = 0;
const MOUTH_L = 9;
const MOUTH_R = 10;
const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
const LEFT_ELBOW = 13;
const RIGHT_ELBOW = 14;

function handPoints(list) {
  if (!list || list.length < 21) return null;
  const pts = new Array(21);
  for (let j = 0; j < 21; j++) {
    const lm = list[j];
    if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return null;
    pts[j] = [lm.x, lm.y, Number.isFinite(lm.z) ? lm.z : 0];
  }
  return pts;
}

/** Fill runs of at most maxGap missing frames between two found frames (mutates hands). */
export function fillGaps(hands, maxGap = MAX_GAP) {
  const idx = [];
  hands.forEach((h, i) => h && idx.push(i));
  for (let n = 0; n + 1 < idx.length; n++) {
    const a = idx[n];
    const b = idx[n + 1];
    const gap = b - a - 1;
    if (gap > 0 && gap <= maxGap) {
      for (let k = 1; k <= gap; k++) {
        const w = k / (gap + 1);
        hands[a + k] = hands[a].map((p, j) => p.map((v, c) => v * (1 - w) + hands[b][j][c] * w));
      }
    }
  }
  return hands;
}

const clip = (v) => (v > CLIP ? CLIP : v < -CLIP ? -CLIP : v);

/** A pose point placed like the hands ([x * sx, y * aspect]), or null when missing. */
function posePoint(pose, i, sx, aspect) {
  const p = pose?.[i];
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  return [p.x * sx, p.y * aspect];
}

function writeHand(out, base, hand, body) {
  const wrist = hand[0];
  let palm = 0;
  for (const j of FINGER_BASES) palm += Math.hypot(hand[j][0] - wrist[0], hand[j][1] - wrist[1]);
  palm = Math.max(palm / FINGER_BASES.length, 1e-6);
  for (let j = 1; j < 21; j++) {
    for (let c = 0; c < 3; c++) out[base + (j - 1) * 3 + c] = clip((hand[j][c] - wrist[c]) / palm);
  }
  if (body.hasPose) {
    out[base + 60] = clip((wrist[0] - body.mid[0]) / body.width);
    out[base + 61] = clip((wrist[1] - body.mid[1]) / body.width);
    if (body.nose) {
      TIPS.forEach((tip, k) => {
        out[base + 62 + 2 * k] = clip((hand[tip][0] - body.nose[0]) / body.width);
        out[base + 63 + 2 * k] = clip((hand[tip][1] - body.nose[1]) / body.width);
      });
    }
  }
  out[base + 68] = 1;
}

export function sequenceFeatures(frames, aspect) {
  const left = fillGaps(frames.map((f) => handPoints(f?.leftHandLandmarks)));
  const right = fillGaps(frames.map((f) => handPoints(f?.rightHandLandmarks)));
  // dominance is decided before gaps are filled, as in Python
  const leftCount = frames.filter((f) => handPoints(f?.leftHandLandmarks)).length;
  const rightCount = frames.filter((f) => handPoints(f?.rightHandLandmarks)).length;
  const mirror = leftCount > rightCount;
  const dom = mirror ? left : right;
  const other = mirror ? right : left;
  const sx = mirror ? -1 : 1;
  const place = (hand) => hand && hand.map(([x, y, z]) => [x * sx, y * aspect, z]);

  const kept = [];
  frames.forEach((_, i) => (dom[i] || other[i]) && kept.push(i));
  const out = new Float32Array(kept.length * FEATURES);

  kept.forEach((frameIndex, row) => {
    const pose = frames[frameIndex]?.poseLandmarks;
    const ls = posePoint(pose, LEFT_SHOULDER, sx, aspect);
    const rs = posePoint(pose, RIGHT_SHOULDER, sx, aspect);
    const hasPose = Boolean(ls && rs);
    const body = { hasPose, mid: [0, 0], width: 1, nose: null };
    if (hasPose) {
      body.mid = [(ls[0] + rs[0]) / 2, (ls[1] + rs[1]) / 2];
      body.width = Math.max(Math.hypot(ls[0] - rs[0], ls[1] - rs[1]), 1e-6);
      body.nose = posePoint(pose, NOSE, sx, aspect);
    }
    const base = row * FEATURES;
    if (dom[frameIndex]) writeHand(out, base, place(dom[frameIndex]), body);
    if (other[frameIndex]) writeHand(out, base + HAND_FEATURES, place(other[frameIndex]), body);

    const b = base + 2 * HAND_FEATURES;
    if (hasPose) {
      const e13 = posePoint(pose, LEFT_ELBOW, sx, aspect);
      const e14 = posePoint(pose, RIGHT_ELBOW, sx, aspect);
      const x13 = e13 ? e13[0] : -Infinity;
      const x14 = e14 ? e14[0] : -Infinity;
      const elbows = x14 > x13 ? [e14, e13] : [e13, e14]; // larger x first; a tie keeps 13 first
      elbows.forEach((e, k) => {
        if (!e) return;
        out[b + 2 * k] = clip((e[0] - body.mid[0]) / body.width);
        out[b + 2 * k + 1] = clip((e[1] - body.mid[1]) / body.width);
      });
      const ml = posePoint(pose, MOUTH_L, sx, aspect);
      const mr = posePoint(pose, MOUTH_R, sx, aspect);
      if (ml && mr) {
        out[b + 4] = clip(((ml[0] + mr[0]) / 2 - body.mid[0]) / body.width);
        out[b + 5] = clip(((ml[1] + mr[1]) / 2 - body.mid[1]) / body.width);
      }
      out[b + 6] = 1;
    }
  });
  return { features: out, frames: kept.length, kept };
}

/** Linear resampling along time to `length` rows of `dim` values (same rule as Python's resample). */
export function resampleRows(features, frames, length, dim = FEATURES) {
  if (frames === length || frames === 0) return features;
  const out = new Float32Array(length * dim);
  for (let i = 0; i < length; i++) {
    const pos = length === 1 ? 0 : (i * (frames - 1)) / (length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(lo + 1, frames - 1);
    const w = pos - lo;
    for (let c = 0; c < dim; c++) out[i * dim + c] = features[lo * dim + c] * (1 - w) + features[hi * dim + c] * w;
  }
  return out;
}
