/**
 * Words a person chose to say that are not known to have been said or heard, kept for a reload
 * (REVIEW-R70, W1). No flag: a phone may drop a page in the background by itself, and then the
 * words would be gone with nothing on the screen to say so.
 *
 *   - only while they are undelivered (hooks/speechOutbox.js): in the ordinary case that is the
 *     moment until the server answers, and then they are removed;
 *   - in this browser tab's session storage: closing the tab removes them, and no other tab reads
 *     them. Also removed when the conversation ends, when another one is opened in the tab, and
 *     when someone signs out or another account signs in (clearKeptDraft in draftStore.js);
 *   - for one conversation, at most MAX_UNDELIVERED of them, for UNDELIVERED_MAX_AGE_MS from when
 *     they were first kept, however often the page is reloaded;
 *   - only the words and the id of the message. After a reload the server is asked what became of
 *     them; they are never said by bringing them back.
 */
export const UNDELIVERED_KEY = "tm_conv_undelivered";
export const UNDELIVERED_MAX_AGE_MS = 60 * 60 * 1000;
const MAX_UNDELIVERED = 20;
const MAX_CHARS = 4000;

function sessionStore() {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

/** [{ id, text, at }] of this conversation that are not too old, whatever was found. */
function parse(raw, conversationId, now) {
  let kept = null;
  try {
    kept = JSON.parse(raw || "null");
  } catch {
    return [];
  }
  if (!kept || kept.c !== String(conversationId) || !Array.isArray(kept.items)) return [];
  return kept.items
    .filter((x) => typeof x?.id === "string" && x.id && typeof x.text === "string" && x.text.trim())
    .map((x) => ({ id: x.id.slice(0, 64), text: x.text.slice(0, MAX_CHARS), at: Number(x.at) }))
    .filter((x) => now - x.at >= 0 && now - x.at <= UNDELIVERED_MAX_AGE_MS)
    .slice(-MAX_UNDELIVERED);
}

/** What this tab keeps for the conversation: [{ id, text }]. Anything else found is removed. */
export function readUndelivered(conversationId, { storage = sessionStore(), now = Date.now } = {}) {
  try {
    const items = parse(storage?.getItem(UNDELIVERED_KEY), conversationId, now());
    if (!items.length) storage?.removeItem(UNDELIVERED_KEY);
    return items.map(({ id, text }) => ({ id, text }));
  } catch {
    return [];
  }
}

/** `list`: the words as they are now, [{ id, text }]; none removes the record. */
export function writeUndelivered(conversationId, list, { storage = sessionStore(), now = Date.now } = {}) {
  if (!storage || !conversationId) return;
  try {
    const at = now();
    const before = new Map(parse(storage.getItem(UNDELIVERED_KEY), conversationId, at).map((x) => [x.id, x.at]));
    const items = list
      .filter((x) => x.id && x.text?.trim())
      .slice(-MAX_UNDELIVERED)
      .map((x) => ({ id: x.id, text: x.text.slice(0, MAX_CHARS), at: before.get(x.id) ?? at }));
    if (items.length) storage.setItem(UNDELIVERED_KEY, JSON.stringify({ c: String(conversationId), items }));
    else storage.removeItem(UNDELIVERED_KEY);
  } catch {
    // storage full or blocked: they are on the screen, as long as the page is
  }
}

export function clearUndelivered(storage = sessionStore()) {
  try {
    storage?.removeItem(UNDELIVERED_KEY);
  } catch {
    // storage unavailable: nothing was kept
  }
}
