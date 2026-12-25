/**
 * The phrase board kept on this device (Deaf-first WP9), so it can be read when the connection is
 * gone. Two copies, never mixed:
 *
 * - the built-in phrases, the same for everyone (tm_phrases_builtin);
 * - a signed-in person's board, with the phrases they wrote (tm_phrases_cache). This one is
 *   personal: it is read only for a device that holds a session, and it is removed when the
 *   person signs out or somebody else signs in (features/account/deviceOwner.js).
 *
 * Only what the board shows is kept: id, set, words, label, own, favourite.
 */
export const PHRASES_CACHE_KEY = "tm_phrases_cache";
export const BUILTIN_PHRASES_CACHE_KEY = "tm_phrases_builtin";
const MAX_ITEMS = 400;
const MAX_TEXT = 400;

function storage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

const short = (value, limit) => (typeof value === "string" ? value.slice(0, limit) : "");

function clean(items) {
  if (!Array.isArray(items)) return null;
  const out = [];
  for (const p of items) {
    if (!p || typeof p !== "object" || typeof p.id !== "string" || typeof p.text !== "string" || !p.text) continue;
    out.push({
      id: short(p.id, 64),
      phrase_set: short(p.phrase_set, 64) || "mine",
      text: short(p.text, MAX_TEXT),
      own: p.own === true,
      label: short(p.label, 64) || null,
      favourite: p.favourite === true,
    });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

const keyFor = (signedIn) => (signedIn ? PHRASES_CACHE_KEY : BUILTIN_PHRASES_CACHE_KEY);

/** Keep the board as it was just loaded. A signed-out board never holds anybody's own phrases. */
export function writePhraseCache({ signedIn }, items, store = storage()) {
  const list = clean(signedIn ? items : (items || []).filter((p) => p && p.own !== true));
  if (!list) return;
  try {
    store?.setItem(keyFor(signedIn), JSON.stringify({ v: 1, items: list }));
  } catch {
    // storage full or unavailable: the board still works while online
  }
}

/** The board kept on this device, or null when there is none. */
export function readPhraseCache({ signedIn }, store = storage()) {
  try {
    const raw = JSON.parse(store?.getItem(keyFor(signedIn)) || "null");
    const list = raw && raw.v === 1 ? clean(raw.items) : null;
    if (!list || list.length === 0) return null;
    return signedIn ? list : list.filter((p) => !p.own);
  } catch {
    return null;
  }
}
