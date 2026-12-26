/**
 * Words a person chose to say that are not known to have been said or heard, kept for a reload
 * (REVIEW-R70, W1; flag `offline_mode`). A phone may drop a page in the background by itself, and
 * then the words would be gone with nothing on the screen to say so. The rules are in keptWords.js;
 * what is particular to these:
 *
 *   - only while they are undelivered (hooks/speechOutbox.js): in the ordinary case that is the
 *     moment until the server answers, and then they are removed;
 *   - in this browser tab's session storage: closing the tab removes them. Also removed when the
 *     conversation ends, when another one is opened in the tab, and when someone signs out or
 *     another account signs in (clearKeptDraft in draftStore.js);
 *   - at most MAX_UNDELIVERED of them, each for an hour from when it was first kept;
 *   - only the words and the id of the message, with whose they are. After a reload the server is
 *     asked what became of them, which says nothing aloud; they are said only if the person
 *     chooses that.
 */
import { MAX_AGE_MS, belongs, isFresh, isStrangers, sessionStore } from "./keptWords";

export const UNDELIVERED_KEY = "tm_conv_undelivered";
export const UNDELIVERED_MAX_AGE_MS = MAX_AGE_MS;
const MAX_UNDELIVERED = 20;
const MAX_CHARS = 4000;

function record(storage) {
  try {
    const found = JSON.parse(storage.getItem(UNDELIVERED_KEY) || "null");
    return found && typeof found === "object" && Array.isArray(found.items) ? found : null;
  } catch {
    return null;
  }
}

/** The usable part of what a record holds: [{ id, text, at }]. */
const usable = (items, now) =>
  items
    .filter((x) => typeof x?.id === "string" && x.id && typeof x.text === "string" && x.text.trim())
    .map((x) => ({ id: x.id.slice(0, 64), text: x.text.slice(0, MAX_CHARS), at: x.at }))
    .filter((x) => isFresh(x.at, now))
    .slice(-MAX_UNDELIVERED);

/**
 * What this tab keeps for one person in one conversation. The keeper remembers when each message
 * was first kept, also after its record is gone: words that stay on the screen for longer than
 * the limit are not kept a second time with a new hour.
 */
export function createUndeliveredKeeper({ conversationId, owner, storage = sessionStore(), now = Date.now }) {
  const mine = { conversationId, owner };
  const since = new Map();

  const items = () => {
    const found = record(storage);
    return belongs(found, mine) ? usable(found.items, now()) : [];
  };

  return {
    /** [{ id, text }]. Anything else that is found is removed. */
    read() {
      if (!storage) return [];
      try {
        const kept = items();
        if (!kept.length) storage.removeItem(UNDELIVERED_KEY);
        kept.forEach((x) => since.set(x.id, x.at));
        return kept.map(({ id, text }) => ({ id, text }));
      } catch {
        return [];
      }
    },

    /**
     * `list`: the words as they are now, [{ id, text }]; none removes the record. `add: false`:
     * it is not known yet whether this conversation may leave a record, so what has been dealt
     * with is removed and nothing is added.
     */
    write(list, { add = true } = {}) {
      if (!storage || !owner || !conversationId) return;
      try {
        const at = now();
        const there = new Set(items().map((x) => x.id));
        const next = usable(
          list
            .filter((x) => x.id && (add || there.has(x.id)))
            .map((x) => {
              if (!since.has(x.id)) since.set(x.id, at);
              return { id: x.id, text: x.text, at: since.get(x.id) };
            }),
          at
        );
        if (next.length) storage.setItem(UNDELIVERED_KEY, JSON.stringify({ c: String(conversationId), o: owner, items: next }));
        else storage.removeItem(UNDELIVERED_KEY);
      } catch {
        // storage full or blocked: they are on the screen, as long as the page is
      }
    },
  };
}

/** Remove what is too old, not readable, or another account's (`account`: who is signed in). */
export function sweepUndelivered({ account = null, storage = sessionStore(), now = Date.now } = {}) {
  try {
    if (!storage || storage.getItem(UNDELIVERED_KEY) === null) return;
    const found = record(storage);
    const left = found && found.o && !isStrangers(found, account) ? usable(found.items, now()) : [];
    if (!left.length) storage.removeItem(UNDELIVERED_KEY);
    else if (left.length !== found.items.length) storage.setItem(UNDELIVERED_KEY, JSON.stringify({ c: found.c, o: found.o, items: left }));
  } catch {
    // storage unavailable: nothing was kept
  }
}

export function clearUndelivered(storage = sessionStore()) {
  try {
    storage?.removeItem(UNDELIVERED_KEY);
  } catch {
    // storage unavailable: nothing was kept
  }
}
