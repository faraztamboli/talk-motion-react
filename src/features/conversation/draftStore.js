/**
 * The one place a reply is kept while it is being written (Deaf-first WP7, TM-INV-011).
 *
 * Before, the typed text lived inside the typing box and a sign draft inside the signing panel,
 * so whatever closed either of them dropped the words. With the `workspace` flag the conversation
 * holds this store and the parts read and write it:
 *
 *   text, origin   what is in the typing box, and the suggestion or sign draft it started from
 *   previous       what the box held before something replaced or cleared it, for one "put it back"
 *   held           a sign draft that was on the screen when the person left signing; it is shown
 *                  as words and waits there. It is never spoken by itself.
 *
 * Kept in memory only, for this conversation on this page. Nothing is written to the device:
 * keeping a draft across a reload is WP15's job, with its own privacy rules.
 */
import { useCallback, useMemo, useState } from "react";

const EMPTY = { text: "", origin: null, previous: null, held: null, prefillNonce: null };

export function useDraftStore() {
  const [state, setState] = useState(EMPTY);

  /** Typing: the text changes, where it came from stays. */
  const type = useCallback((text) => setState((s) => ({ ...s, text })), []);

  /**
   * Something other than typing puts words in the box (a suggestion, a sign draft, "ask for an
   * interpreter"), or empties it (Escape). What the person had typed is kept for "put it back".
   */
  const replace = useCallback(
    (text, origin = null, prefillNonce = undefined) =>
      setState((s) => ({
        ...s,
        text,
        origin,
        // a prefill is applied once, even if the typing box goes away and comes back
        prefillNonce: prefillNonce === undefined ? s.prefillNonce : prefillNonce,
        previous: s.text.trim() && s.text !== text ? { text: s.text, origin: s.origin } : s.previous,
      })),
    []
  );

  /** The reply was spoken: nothing is left to put back. */
  const spoken = useCallback(() => setState((s) => ({ ...s, text: "", origin: null, previous: null })), []);

  const putBack = useCallback(
    () => setState((s) => (s.previous ? { ...s, text: s.previous.text, origin: s.previous.origin, previous: null } : s)),
    []
  );
  const forgetPrevious = useCallback(() => setState((s) => ({ ...s, previous: null })), []);

  const hold = useCallback((draft) => setState((s) => ({ ...s, held: draft || null })), []);

  const clear = useCallback(() => setState(EMPTY), []);

  return useMemo(
    () => ({ ...state, type, replace, spoken, putBack, forgetPrevious, hold, clear }),
    [state, type, replace, spoken, putBack, forgetPrevious, hold, clear]
  );
}

/** Is anything waiting in the store? Used to say "your draft is kept" while reading captions. */
export function hasDraft(store) {
  return Boolean(store && (store.text.trim() || store.held));
}
