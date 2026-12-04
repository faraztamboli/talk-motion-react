/** Pure helpers for the "Signs to record" board. */
import { RECORDED_ASPECT } from "../translator/avatarFrames";

/** Quick reasons for "Keep it spelled", in plain words. */
export const SKIP_REASONS = [
  { value: "A name (person, place, show)", label: "It's a name" },
  { value: "Fingerspelled in ASL too", label: "ASL spells it too" },
  { value: "Not a real word here", label: "Not a real word here" },
];

/** "1 min 36 s", "45 s", "2 h 5 min". */
export function formatSpelling(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  if (h) return m ? `${h} h ${m} min` : `${h} h`;
  return rest ? `${m} min ${rest} s` : `${m} min`;
}

const WORD_RE = /[A-Za-z0-9']+/g;
const stem = (w) => (w.length > 3 ? w.slice(0, Math.max(3, w.length - 1)) : w).toLowerCase();

/**
 * A short piece of a caption around where the word (or phrase) is said, for context:
 * { before, match, after } with "…" where it was cut. The caption may say "Earthworms" for the
 * gloss "earthworm", so words match by their start. No match: the start of the caption.
 */
export function excerpt(text, words, radius = 60) {
  const source = String(text || "").replace(/\s+/g, " ").trim();
  const stems = (words || []).map(stem).filter(Boolean);
  const tokens = [...source.matchAll(WORD_RE)];
  let at = -1;
  for (let i = 0; stems.length && i + stems.length <= tokens.length; i += 1) {
    if (stems.every((s, k) => tokens[i + k][0].toLowerCase().startsWith(s))) {
      at = i;
      break;
    }
  }
  if (at < 0) {
    const cut = source.length > radius * 2 ? `${source.slice(0, radius * 2).trimEnd()}…` : source;
    return { before: cut, match: "", after: "" };
  }
  const start = tokens[at].index;
  const last = tokens[at + stems.length - 1];
  const end = last.index + last[0].length;
  let from = Math.max(0, start - radius);
  let to = Math.min(source.length, end + radius);
  // cut at word boundaries
  if (from > 0) from = source.indexOf(" ", from) + 1 || from;
  if (to < source.length) {
    const space = source.lastIndexOf(" ", to);
    if (space > end) to = space;
  }
  return {
    before: (from > 0 ? "…" : "") + source.slice(from, start),
    match: source.slice(start, end),
    after: source.slice(end, to) + (to < source.length ? "…" : ""),
  };
}

/** Which tab a row belongs to. */
export function rowTab(row) {
  if (row.status === "done") return "done";
  if (row.status === "skipped") return "skipped";
  if (row.status === "claimed" && row.mine) return "mine";
  return "todo";
}

/** Rows of a tab, optionally narrowed by a search ("earth" finds earthworm and earth). */
export function filterRows(rows, tab, query = "") {
  const q = String(query || "").trim().toLowerCase().replace(/\s+/g, " ");
  return (rows || []).filter((r) => {
    const t = rowTab(r);
    const inTab = tab === "todo" ? t === "todo" || t === "mine" : t === tab;
    return inTab && (!q || r.label.includes(q));
  });
}

export function tabCounts(rows) {
  const counts = { todo: 0, mine: 0, done: 0, skipped: 0 };
  for (const r of rows || []) {
    const t = rowTab(r);
    counts[t] += 1;
    if (t === "mine") counts.todo += 1;
  }
  return counts;
}

/** The next word to record after `key`: the highest ranked one nobody else has. */
export function nextToRecord(rows, key) {
  return (rows || []).find((r) => r.key !== key && (r.status === "todo" || (r.status === "claimed" && r.mine))) || null;
}

const point3 = (lm) => [Number(lm?.x) || 0, Number(lm?.y) || 0, Number(lm?.z) || 0];
const block = (list, count) => Array.from({ length: count }, (_, i) => (list && list[i] ? point3(list[i]) : [0, 0, 0]));

/**
 * A recorded take ([{t, data: {leftHandLandmarks, rightHandLandmarks, poseLandmarks}}], the
 * legacy mirrored layout the server stores) -> an avatar item, exactly as the server will serve it
 * once saved, so the expert sees the avatar's version before saving.
 */
export function takeToAvatarItem(frames, label) {
  const list = frames || [];
  const span = list.length > 1 ? list[list.length - 1].t - list[0].t : 0;
  const fps = span > 0 ? Math.max(5, Math.min(30, Math.round(((list.length - 1) * 1000) / span))) : 15;
  return {
    word: label,
    label,
    concept: label,
    fps,
    mirrored: true,
    fingerspelled: false,
    frames: list.map(({ data }) => ({
      lh: block(data?.leftHandLandmarks, 21),
      rh: block(data?.rightHandLandmarks, 21),
      pose: block(data?.poseLandmarks, 33),
    })),
  };
}

/**
 * A take tracked in a picture of any shape -> the layout of recorded samples, which the avatar reads
 * as a 4:3 picture (avatarFrames RECORDED_ASPECT). Tracked x is a share of the picture's width, so a
 * 16:9 webcam or a portrait phone video would otherwise sign too wide or too narrow.
 * aspect: the picture's width / height.
 */
export function toRecordedLayout(frames, aspect) {
  const k = Number(aspect) > 0 ? aspect / RECORDED_ASPECT : 1;
  if (!frames?.length || Math.abs(k - 1) < 0.01) return frames || [];
  const fix = (list) =>
    Array.isArray(list) ? list.map((p) => (p ? { ...p, x: 0.5 - (0.5 - p.x) * k, z: (p.z || 0) * k } : p)) : list;
  return frames.map((f) => {
    const d = f.data || {};
    const data = { ...d };
    for (const key of ["leftHandLandmarks", "rightHandLandmarks", "poseLandmarks", "faceLandmarks"]) {
      if (d[key]) data[key] = fix(d[key]);
    }
    return { ...f, data };
  });
}

/** Initials for someone without a photo. */
export function initials(name) {
  const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
