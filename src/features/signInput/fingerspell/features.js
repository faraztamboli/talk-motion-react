/**
 * Feature spec fs1 for the fingerspelling model. A line-for-line port of
 * talkmotion server/sign_models/fingerspelling/features.py; fs1_parity.json (generated there)
 * keeps the two identical. Change one, change both, and bump SPEC.
 *
 * Input: web frames ({ leftHandLandmarks?, rightHandLandmarks?, poseLandmarks? }, in the legacy
 * mirrored convention) and aspect = video height / width. Output: { features: Float32Array of
 * kept frames x FEATURES, frames: number, kept: frame indices }.
 *
 * The signing hand (found in more frames; ties go right) is mirrored to look like a right hand,
 * short gaps are filled, frames without it are dropped, and each frame becomes its hand shape
 * relative to the wrist in palm units (60) plus the wrist position relative to the shoulders (2)
 * and a shoulders-found flag (1).
 */

export const SPEC = "fs1";
export const FEATURES = 63;
export const MAX_GAP = 4;
export const MAX_FRAMES = 384;
const CLIP = 10;
const FINGER_BASES = [5, 9, 13, 17];
const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;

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

function shoulderPoints(pose) {
  const l = pose?.[LEFT_SHOULDER];
  const r = pose?.[RIGHT_SHOULDER];
  if (!l || !r || ![l.x, l.y, r.x, r.y].every(Number.isFinite)) return null;
  return [
    [l.x, l.y],
    [r.x, r.y],
  ];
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

export function sequenceFeatures(frames, aspect) {
  const left = frames.map((f) => handPoints(f?.leftHandLandmarks));
  const right = frames.map((f) => handPoints(f?.rightHandLandmarks));
  const leftCount = left.filter(Boolean).length;
  const rightCount = right.filter(Boolean).length;
  const mirror = leftCount > rightCount;
  const hands = fillGaps(mirror ? left : right);

  const kept = [];
  hands.forEach((h, i) => h && kept.push(i));
  const out = new Float32Array(kept.length * FEATURES);
  const sx = mirror ? -1 : 1;

  kept.forEach((frameIndex, row) => {
    const p = hands[frameIndex].map(([x, y, z]) => [x * sx, y * aspect, z]);
    const wrist = p[0];
    let palm = 0;
    for (const j of FINGER_BASES) palm += Math.hypot(p[j][0] - wrist[0], p[j][1] - wrist[1]);
    palm = Math.max(palm / FINGER_BASES.length, 1e-6);

    const base = row * FEATURES;
    for (let j = 1; j < 21; j++) {
      for (let c = 0; c < 3; c++) {
        out[base + (j - 1) * 3 + c] = clip((p[j][c] - wrist[c]) / palm);
      }
    }

    const s = shoulderPoints(frames[frameIndex]?.poseLandmarks);
    if (s) {
      const sl = [s[0][0] * sx, s[0][1] * aspect];
      const sr = [s[1][0] * sx, s[1][1] * aspect];
      const mid = [(sl[0] + sr[0]) / 2, (sl[1] + sr[1]) / 2];
      const width = Math.max(Math.hypot(sl[0] - sr[0], sl[1] - sr[1]), 1e-6);
      out[base + 60] = clip((wrist[0] - mid[0]) / width);
      out[base + 61] = clip((wrist[1] - mid[1]) / width);
      out[base + 62] = 1;
    }
  });
  return { features: out, frames: kept.length, kept };
}

function clip(v) {
  return v > CLIP ? CLIP : v < -CLIP ? -CLIP : v;
}

/** Linear resampling along time to `length` frames (same rule as data.resample in Python). */
export function resample(features, frames, length) {
  if (frames === length || frames === 0) return features;
  const out = new Float32Array(length * FEATURES);
  for (let i = 0; i < length; i++) {
    const pos = length === 1 ? 0 : (i * (frames - 1)) / (length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(lo + 1, frames - 1);
    const w = pos - lo;
    for (let c = 0; c < FEATURES; c++) {
      out[i * FEATURES + c] = features[lo * FEATURES + c] * (1 - w) + features[hi * FEATURES + c] * w;
    }
  }
  return out;
}
