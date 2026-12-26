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
 *   undelivered    words the person chose to say that the server has not answered for yet
 *                  (hooks/speechOutbox.js); kept so that a reload in that moment loses nothing
 *   restored       true while the box holds words brought back after a reload (below), until the
 *                  person has said they saw that, or has spoken or emptied the box
 *
 * Kept in memory for this conversation on this page. With the flag `offline_mode` (Deaf-first
 * WP15) the box's words and a held sign draft's words are also written to this browser tab's
 * session storage, so a reload, or a phone that drops the page in the background, does not lose
 * them:
 *
 *   - one conversation's draft per tab; opening another conversation in the tab removes it;
 *   - session storage, so closing the tab removes it and no other tab or person's account on the
 *     device reads it; removed when the server has the reply (not when Speak is pressed), when the conversation ends, and when
 *     someone signs out or another account signs in (features/account/deviceOwner.js);
 *   - not brought back when it is older than DRAFT_MAX_AGE_MS;
 *   - brought back into the box as words to read, marked as such. Nothing is sent or spoken by
 *     bringing it back: that takes the person's own tap, as for anything typed;
 *   - only the words: where they came from (a suggestion, a sign draft and its ids) is not kept,
 *     so after a reload they count as typed. "What you typed before" is not kept either.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export const DRAFT_KEY = "tm_conv_draft";
export const DRAFT_MAX_AGE_MS = 60 * 60 * 1000;
const MAX_CHARS = 4000;

const EMPTY = { text: "", origin: null, previous: null, held: null, prefillNonce: null, restored: false, undelivered: [] };

function sessionStore() {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

const words = (value) => (typeof value === "string" ? value.slice(0, MAX_CHARS) : "");
const MAX_UNDELIVERED = 20;
/** [{ id, text }], whatever was found: anything else in it is left out. */
const onTheirWay = (value) =>
  (Array.isArray(value) ? value : [])
    .map((x) => ({ id: typeof x?.id === "string" ? x.id.slice(0, 64) : "", text: words(x?.text) }))
    .filter((x) => x.id && x.text.trim())
    .slice(-MAX_UNDELIVERED);

/** The draft kept for this conversation in this tab, or null. Anything else found is removed. */
export function readKeptDraft(conversationId, { storage = sessionStore(), now = Date.now } = {}) {
  if (!storage || !conversationId) return null;
  try {
    const raw = storage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw);
    const age = now() - Number(kept?.at);
    const text = words(kept?.text);
    const held = words(kept?.held);
    const mine = kept && kept.c === String(conversationId) && age >= 0 && age <= DRAFT_MAX_AGE_MS;
    const undelivered = onTheirWay(kept?.undelivered);
    if (!mine || (!text.trim() && !held.trim() && !undelivered.length)) {
      storage.removeItem(DRAFT_KEY);
      return null;
    }
    return { text, held: held.trim() ? held : "", undelivered };
  } catch {
    try {
      storage.removeItem(DRAFT_KEY);
    } catch {
      // storage unavailable: nothing was kept
    }
    return null;
  }
}

function writeKeptDraft(conversationId, state, { storage = sessionStore(), now = Date.now } = {}) {
  if (!storage || !conversationId) return;
  try {
    const text = words(state.text);
    const held = words(state.held?.text);
    const undelivered = onTheirWay(state.undelivered);
    if (!text.trim() && !held.trim() && !undelivered.length) storage.removeItem(DRAFT_KEY);
    else {
      const record = { c: String(conversationId), at: now(), text, held, ...(undelivered.length ? { undelivered } : {}) };
      storage.setItem(DRAFT_KEY, JSON.stringify(record));
    }
  } catch {
    // storage full or blocked: the draft stays in memory, as without the flag
  }
}

/** Remove whatever draft this tab keeps (sign-out, another account, the end of a conversation). */
export function clearKeptDraft(storage = sessionStore()) {
  try {
    storage?.removeItem(DRAFT_KEY);
  } catch {
    // storage unavailable: nothing was kept
  }
}

/**
 * @param {object} [options]
 * @param {string|null} [options.keepFor]  the conversation's id when its draft is to survive a
 *   reload (flag offline_mode), else null. It can become known after the first render (a guest's
 *   device learns it from the server's hello): the kept draft is brought back at that moment.
 * @param {(kept: {text: string, held: string, undelivered: {id: string, text: string}[]}) => void} [options.onRestored]
 */
export function useDraftStore({ keepFor = null, onRestored, storage, now } = {}) {
  const [state, setState] = useState(EMPTY);
  const io = useRef({});
  io.current = { storage, now, onRestored };
  const options = () => ({
    ...(io.current.storage !== undefined ? { storage: io.current.storage } : {}),
    ...(io.current.now ? { now: io.current.now } : {}),
  });
  // Nothing is written before the kept draft has been asked for: the first write would replace it.
  const readFor = useRef(null);
  const justRead = useRef(false);

  useEffect(() => {
    if (!keepFor || readFor.current === keepFor) return;
    readFor.current = keepFor;
    const kept = readKeptDraft(keepFor, options());
    if (!kept) return;
    // This render still holds the box as it was before the kept draft was read. If that is empty,
    // the write below must not run with it: it would take the kept copy off the device for a
    // moment, and a page dropped in that moment would have lost the words.
    justRead.current = true;
    setState((s) => {
      const typedMeanwhile = s.text.trim();
      return {
        ...s,
        // Words typed in the moment before the kept draft was read stay in the box; the kept
        // ones are then offered as "what you typed before", so neither is lost.
        text: typedMeanwhile ? s.text : kept.text,
        origin: typedMeanwhile ? s.origin : null,
        previous: typedMeanwhile && kept.text.trim() ? { text: kept.text, origin: null } : s.previous,
        held: s.held || (kept.held ? { text: kept.held, modality: "sign" } : null),
        // Words on their way are not a draft: whoever follows them (onRestored) shows them.
        undelivered: [...kept.undelivered.filter((k) => !s.undelivered.some((u) => u.id === k.id)), ...s.undelivered],
        restored: Boolean(kept.text.trim() || kept.held),
      };
    });
    io.current.onRestored?.(kept);
  }, [keepFor]);

  useEffect(() => {
    if (!keepFor || readFor.current !== keepFor) return;
    if (justRead.current) {
      justRead.current = false;
      // Words typed in the moment before are written (they are what the box shows now).
      if (!state.text.trim() && !state.held?.text?.trim() && !state.undelivered.length) return;
    }
    writeKeptDraft(keepFor, state, options());
  }, [keepFor, state.text, state.held, state.undelivered]);

  /** Typing: the text changes, where it came from stays. */
  const type = useCallback(
    (text) => setState((s) => ({ ...s, text, restored: s.restored && Boolean(text.trim() || s.held) })),
    []
  );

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
        restored: false,
        // a prefill is applied once, even if the typing box goes away and comes back
        prefillNonce: prefillNonce === undefined ? s.prefillNonce : prefillNonce,
        previous: s.text.trim() && s.text !== text ? { text: s.text, origin: s.origin } : s.previous,
      })),
    []
  );

  /** The reply was spoken: nothing is left to put back. */
  const spoken = useCallback(
    () => setState((s) => ({ ...s, text: "", origin: null, previous: null, restored: false })),
    []
  );

  const putBack = useCallback(
    () => setState((s) => (s.previous ? { ...s, text: s.previous.text, origin: s.previous.origin, previous: null } : s)),
    []
  );
  const forgetPrevious = useCallback(() => setState((s) => ({ ...s, previous: null })), []);

  const hold = useCallback((draft) => setState((s) => ({ ...s, held: draft || null })), []);

  /** The words the server has not answered for, as they are now: [{ id, text }]. */
  const setUndelivered = useCallback(
    (list) =>
      setState((s) => {
        const next = onTheirWay(list);
        const same = next.length === s.undelivered.length && next.every((x, i) => x.id === s.undelivered[i].id && x.text === s.undelivered[i].text);
        return same ? s : { ...s, undelivered: next };
      }),
    []
  );

  /** The person has read that these words came back after a reload. */
  const seenRestored = useCallback(() => setState((s) => ({ ...s, restored: false })), []);

  const clear = useCallback(() => {
    setState(EMPTY);
    // Also when nothing changes in memory, and whether or not this page was keeping one: an ended
    // conversation leaves no draft on the device.
    clearKeptDraft(io.current.storage !== undefined ? io.current.storage : sessionStore());
  }, []);

  return useMemo(
    () => ({ ...state, type, replace, spoken, putBack, forgetPrevious, hold, setUndelivered, seenRestored, clear }),
    [state, type, replace, spoken, putBack, forgetPrevious, hold, setUndelivered, seenRestored, clear]
  );
}

/** Is anything waiting in the store? Used to say "your draft is kept" while reading captions. */
export function hasDraft(store) {
  return Boolean(store && (store.text.trim() || store.held));
}
