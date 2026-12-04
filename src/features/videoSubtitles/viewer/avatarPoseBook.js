/**
 * The avatar's movements, looked up in the browser.
 *
 * RemotePy sends replies at only ~60 KB/s, so asking it for the movements of every caption of a video
 * took minutes. Instead the page downloads them once, as one file (public/avatar/poses-v1.json.gz,
 * about 4 MB, kept by the browser), and looks words up itself, the way the server's getConceptPoses
 * does: a word's own movement, else its letters fingerspelled. The file is made from the server's
 * own lookup by server/talkmotion/export_avatar_poses.py; rebuild it when many signs are added.
 * A sign added after the file was made still shows: getAvatarPoseIndex lists what the server has,
 * and the few concepts the file lacks are fetched from the server (getAvatarPoses).
 *
 * Item shape (same as getConceptPoses): { word, label, concept, frames, fps, mirrored, fingerspelled }.
 */
import { hasRpc, rpc, sessionToken } from "../../../api/rpc";

export const POSE_FILE_URL = "/avatar/poses-v1.json.gz";
const CONCEPT_NOT_ALLOWED = /[^a-z0-9 '_-]/g;

/** The server's sanitize_concept: lowercase, only letters, digits, space, ' _ -, spaces collapsed. */
export function sanitizeConcept(word) {
  return String(word ?? "")
    .toLowerCase()
    .trim()
    .replace(CONCEPT_NOT_ALLOWED, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 128);
}

/** File-style name of a concept in the pose file: "good morning" -> "good_morning". */
export const conceptKey = (concept) => concept.replace(/ /g, "_");

const isGzip = (bytes) => bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

/** Bytes of a .json.gz file -> parsed JSON. Reads gzip, or plain JSON when the server already decoded it. */
export async function readGzipJson(buffer, gunzip = browserGunzip) {
  const bytes = new Uint8Array(buffer);
  const text = isGzip(bytes) ? await gunzip(bytes) : new TextDecoder().decode(bytes);
  return JSON.parse(text);
}

/** Bytes of the pose file -> the pose book. */
export async function parsePoseFile(buffer, gunzip = browserGunzip) {
  const book = await readGzipJson(buffer, gunzip);
  if (!book || typeof book.poses !== "object") throw new Error("The avatar's pose file is not valid.");
  return book;
}

async function browserGunzip(bytes) {
  if (typeof DecompressionStream === "undefined") throw new Error("This browser can't unpack the avatar's signs.");
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

let bookPromise = null;

/** The pose book, downloaded once per page; null when it can't be loaded (the caller falls back). */
export function loadPoseBook({ fetchImpl = (...a) => fetch(...a), gunzip } = {}) {
  if (!bookPromise) {
    bookPromise = (async () => {
      const res = await fetchImpl(POSE_FILE_URL, { cache: "force-cache" });
      if (!res.ok) throw new Error(`The avatar's signs couldn't be downloaded (${res.status}).`);
      return { ...(await parsePoseFile(await res.arrayBuffer(), gunzip)), extras: {} };
    })().catch(() => {
      bookPromise = null; // try again next time
      return null;
    });
  }
  return bookPromise;
}

export function resetPoseBookForTests() {
  bookPromise = null;
  indexPromise = null;
}

const poseOf = (book, key) => book.poses[key] || book.extras?.[key] || null;

const item = (word, label, key, pose, fingerspelled) => ({
  word,
  label,
  concept: key,
  frames: pose.frames,
  fps: pose.fps || 15,
  mirrored: Boolean(pose.mirrored),
  fingerspelled,
});

/** Most words a phrase sign may have ("solar system", "thank you very much"). */
export const MAX_PHRASE_WORDS = 3;

/** The phrases of a gloss, longest first at each place: [{ at, size, key, words }]. */
function phrasesAt(words, at) {
  const out = [];
  for (let size = MAX_PHRASE_WORDS; size >= 2; size -= 1) {
    if (at + size > words.length) continue;
    const part = words.slice(at, at + size);
    const concepts = part.map(sanitizeConcept);
    if (concepts.every(Boolean)) out.push({ at, size, key: conceptKey(concepts.join(" ")), words: part });
  }
  return out;
}

/**
 * Movements for a gloss, as the server's getConceptPoses would give them: { items, missing }.
 * Two or three words in a row that the avatar has as one sign ("solar system") are signed as one.
 * A word without a movement of its own is fingerspelled from the letters (keys "x", "_x_", "_x");
 * a word with any letter missing is listed as missing (the letters found are still signed).
 */
export function movesFromBook(book, gloss) {
  const items = [];
  const missing = [];
  const words = (gloss || []).filter((w) => typeof w === "string" && w.trim());
  for (let i = 0; i < words.length; i += 1) {
    const phrase = phrasesAt(words, i).find((p) => poseOf(book, p.key));
    if (phrase) {
      const label = phrase.words.join(" ");
      items.push(item(label, label, phrase.key, poseOf(book, phrase.key), false));
      i += phrase.size - 1;
      continue;
    }
    const word = words[i];
    const concept = sanitizeConcept(word);
    if (!concept) {
      missing.push(word);
      continue;
    }
    const pose = poseOf(book, conceptKey(concept));
    if (pose) {
      items.push(item(word, word, conceptKey(concept), pose, false));
      continue;
    }
    const letters = [...concept].filter((c) => /[a-z0-9]/.test(c));
    if (!letters.length) {
      missing.push(word);
      continue;
    }
    let complete = true;
    for (const letter of letters) {
      const key = [letter, `_${letter}_`, `_${letter}`].find((k) => poseOf(book, k));
      if (!key) {
        complete = false;
        continue;
      }
      items.push(item(word, `${letter} (${word})`, key, poseOf(book, key), true));
    }
    if (!complete) missing.push(word);
  }
  return { items, missing };
}

let indexPromise = null;

/** The concepts the server has now (getAvatarPoseIndex), once per page; [] when it can't say. */
function serverConcepts() {
  if (!indexPromise) {
    indexPromise = (async () => {
      if (!hasRpc("getAvatarPoseIndex")) return new Set();
      const res = await rpc("getAvatarPoseIndex", [sessionToken()], { raw: true });
      return new Set(Array.isArray(res?.concepts) ? res.concepts : []);
    })().catch(() => new Set());
  }
  return indexPromise;
}

const fetchingNew = new Map();

/**
 * Signs the server has that the downloaded file lacks (added since it was made) are fetched from the
 * server, one word each, and kept with the book. Quiet when there are none.
 */
export async function fetchNewSigns(book, gloss) {
  const wanted = [];
  const want = (key, word) => {
    if (key && !poseOf(book, key) && !fetchingNew.has(key) && !wanted.some((w) => w.key === key)) wanted.push({ key, word });
  };
  const words = (gloss || []).filter((w) => typeof w === "string" && w.trim());
  words.forEach((word, i) => {
    want(conceptKey(sanitizeConcept(word)), word);
    for (const p of phrasesAt(words, i)) want(p.key, p.words.join(" "));
  });
  if (!wanted.length) return;
  const known = await serverConcepts();
  await Promise.all(
    wanted
      .filter((w) => known.has(w.key))
      .map((w) => {
        const job = (async () => {
          try {
            const res = await rpc("getAvatarPoses", [sessionToken(), [w.word]]);
            const found = (res?.items || []).find((i) => !i.fingerspelled && conceptKey(sanitizeConcept(i.concept)) === w.key);
            if (found) book.extras[w.key] = { fps: found.fps, mirrored: found.mirrored, frames: found.frames };
          } catch {
            // the word is signed by its letters instead
          } finally {
            fetchingNew.delete(w.key);
          }
        })();
        fetchingNew.set(w.key, job);
        return job;
      })
  );
  await Promise.all(wanted.map((w) => fetchingNew.get(w.key)).filter(Boolean));
}

/**
 * The avatar's movements for one caption's gloss: [] for nothing to sign. Uses the downloaded pose
 * file; if it can't be loaded, falls back to asking the server (slow, but it works).
 */
export async function movesForGloss(gloss, { loadBook = loadPoseBook, askServer } = {}) {
  if (!gloss?.length) return [];
  const book = await loadBook();
  if (book) {
    await fetchNewSigns(book, gloss);
    return movesFromBook(book, gloss).items;
  }
  if (!askServer) throw new Error("The avatar's signs couldn't be loaded.");
  return askServer(gloss);
}
