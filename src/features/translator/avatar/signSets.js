/**
 * Sign sets: where the avatar's movements come from.
 *
 * "talkmotion" is the default: TalkMotion's own signs (the pose file every page loads). The others
 * are experimental and opt-in, because no Deaf signer has checked them yet:
 *  - "motion-capture": Sign Language Mocap Archive by Studio Galt (CC0), ~1,800 signs and the
 *    fingerspelling alphabet, converted from motion capture.
 *  - "phone": PopSign ASL v1.0 (Georgia Tech and DPAN, CC BY 4.0), 250 everyday signs by Deaf signers,
 *    tracked from phone videos.
 * An experimental set is a folder in public/avatar/sets/<id>/: index.json lists its signs and each sign
 * is <key>.json.gz, fetched only when a caption needs it. The chosen set replaces a word with its own
 * version where it has one, and its own letters when a word is fingerspelled; everything else stays
 * as TalkMotion signs it.
 */
import { useCallback, useState } from "react";
import { readPref, writePref } from "../prefs";
import { conceptKey, readGzipJson, sanitizeConcept } from "../../videoSubtitles/viewer/avatarPoseBook";

export const DEFAULT_SIGN_SET = "talkmotion";

export const SIGN_SETS = [
  { id: "talkmotion", experimental: false },
  { id: "motion-capture", experimental: true, path: "/avatar/sets/motion-capture/" },
  { id: "phone", experimental: true, path: "/avatar/sets/phone/" },
];

const setById = (id) => SIGN_SETS.find((s) => s.id === id) || null;
export const isExperimentalSet = (id) => Boolean(setById(id)?.experimental);

/** The viewer's chosen sign set, remembered on this device. */
export function useSignSet() {
  const [signSet, setState] = useState(() => {
    const saved = readPref("signSet", DEFAULT_SIGN_SET);
    return setById(saved) ? saved : DEFAULT_SIGN_SET;
  });
  const setSignSet = useCallback((id) => {
    const next = setById(id) ? id : DEFAULT_SIGN_SET;
    setState(next);
    writePref("signSet", next);
  }, []);
  return [signSet, setSignSet];
}

const indexes = new Map(); // set id -> Promise<Set<string>>
const signs = new Map(); // `${set}|${key}` -> pose, or null when it couldn't be loaded
const loading = new Map(); // `${set}|${key}` -> Promise, while it downloads

/** The keys a set has; an empty set when its index can't be loaded (everything then stays default). */
export function loadSetIndex(setId, { fetchImpl = (...a) => fetch(...a) } = {}) {
  const set = setById(setId);
  if (!set?.path) return Promise.resolve(new Set());
  if (!indexes.has(setId)) {
    indexes.set(
      setId,
      (async () => {
        const res = await fetchImpl(`${set.path}index.json`, { cache: "force-cache" });
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        return new Set(Array.isArray(data?.signs) ? data.signs : []);
      })().catch(() => {
        indexes.delete(setId); // try again next time
        return new Set();
      })
    );
  }
  return indexes.get(setId);
}

/** A sign of a set, once loaded (undefined until then, null if it failed). */
export const setSign = (setId, key) => signs.get(`${setId}|${key}`);

/** The keys a gloss may need from a set: each word, and every letter or digit it could be spelled with. */
export function neededKeys(gloss, { letters = true } = {}) {
  const keys = new Set();
  for (const word of gloss || []) {
    const concept = sanitizeConcept(word);
    if (!concept) continue;
    keys.add(conceptKey(concept));
    if (letters) for (const c of concept) if (/[a-z0-9]/.test(c)) keys.add(c);
  }
  return [...keys];
}

/**
 * Load the signs of `setId` that a gloss can use, a few at a time. A sign another caption is already
 * downloading is waited for, not fetched twice.
 */
export async function prepareSignSet(setId, gloss, { fetchImpl = (...a) => fetch(...a), gunzip, letters = true } = {}) {
  const set = setById(setId);
  if (!set?.experimental) return;
  const index = await loadSetIndex(setId, { fetchImpl });
  const ids = neededKeys(gloss, { letters })
    .filter((k) => index.has(k))
    .map((k) => [k, `${setId}|${k}`]);
  const elsewhere = ids.filter(([, id]) => loading.has(id)).map(([, id]) => loading.get(id));
  const todo = ids.filter(([, id]) => !signs.has(id) && !loading.has(id));
  const load = async (key, id) => {
    try {
      const res = await fetchImpl(`${set.path}${encodeURIComponent(key)}.json.gz`, { cache: "force-cache" });
      if (!res.ok) throw new Error(String(res.status));
      const pose = await readGzipJson(await res.arrayBuffer(), gunzip);
      if (!Array.isArray(pose?.frames) || !pose.frames.length) throw new Error("empty sign");
      signs.set(id, { fps: pose.fps || 15, mirrored: Boolean(pose.mirrored), frames: pose.frames });
    } catch {
      signs.set(id, null);
    }
  };
  // Each sign is marked as loading at once, so a caption prepared meanwhile waits for it.
  const gates = todo.map(([, id]) => {
    let open;
    const gate = new Promise((resolve) => (open = resolve));
    loading.set(id, gate);
    return [id, open];
  });
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const i = next++;
      const [key, id] = todo[i];
      await load(key, id);
      loading.delete(id);
      gates[i][1]();
    }
  };
  await Promise.all([...Array.from({ length: Math.min(6, todo.length) }, worker), ...elsewhere]);
}

/**
 * The avatar's items with a set's signs swapped in: a word the set has becomes the set's sign; in a
 * fingerspelled word, each letter the set has uses the set's letter. Items gain `source`.
 */
export function applySignSet(items, setId, lookup = (key) => setSign(setId, key)) {
  if (!items?.length || !isExperimentalSet(setId)) return items || [];
  const out = [];
  let i = 0;
  while (i < items.length) {
    const first = items[i];
    // A word's own sign is one item; a fingerspelled word is a run of letter items.
    let j = i + 1;
    if (first.fingerspelled) while (j < items.length && items[j].fingerspelled && items[j].word === first.word) j += 1;
    const group = items.slice(i, j);
    i = j;
    const key = conceptKey(sanitizeConcept(first.word || ""));
    const whole = key ? lookup(key) : null;
    if (whole?.frames?.length) {
      out.push({ word: first.word, label: first.word, concept: key, frames: whole.frames, fps: whole.fps, mirrored: whole.mirrored, fingerspelled: false, source: setId });
      continue;
    }
    for (const item of group) {
      const letter = item.fingerspelled ? String(item.concept || "").replace(/_/g, "") : "";
      const pose = letter ? lookup(letter) : null;
      out.push(pose?.frames?.length ? { ...item, frames: pose.frames, fps: pose.fps, mirrored: pose.mirrored, source: setId } : item);
    }
  }
  return out;
}

export function resetSignSetsForTests() {
  indexes.clear();
  signs.clear();
  loading.clear();
}
