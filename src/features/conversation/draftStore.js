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
 *   restored       true while the box holds words brought back after a reload (below), until the
 *                  person has said they saw that, or has spoken or emptied the box
 *
 * Kept in memory for this conversation on this page. With the flag `offline_mode` (Deaf-first
 * WP15) the box's words and a held sign draft's words are also written to this browser tab's
 * session storage, so a reload, or a phone that drops the page in the background, does not lose
 * them. The rules (whose, which conversations, for how long) are in keptWords.js; here:
 *
 *   - one conversation's draft per tab; opening another conversation in the tab removes it;
 *   - session storage, so closing the tab removes it and no other tab or person's account on the
 *     device reads it; removed when the box is empty, when the conversation ends, and when
 *     someone signs out or another account signs in (features/account/deviceOwner.js). Words
 *     that were chosen to be said and are not known to have been are kept by undeliveredStore.js;
 *   - its hour runs from when the person last changed the words, not from the last reload;
 *   - brought back into the box as words to read, marked as such. Nothing is sent or spoken by
 *     bringing it back: that takes the person's own tap, as for anything typed;
 *   - only the words, and whether a sign that was not recognised is left out of them (`gap`: they may
 *     say the opposite of what was signed, REVIEW-R81 W5). Where they came from (a suggestion, a
 *     sign draft and its ids) is not kept, so after a reload they count as typed. "What you typed before" is not kept either.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MAX_AGE_MS, belongs, isFresh, isStrangers, sessionStore } from "./keptWords";
import { clearUndelivered } from "./undeliveredStore";

export const DRAFT_KEY = "tm_conv_draft";
export const DRAFT_MAX_AGE_MS = MAX_AGE_MS;
const MAX_CHARS = 4000;

const EMPTY = { text: "", origin: null, gap: false, previous: null, held: null, prefillNonce: null, restored: false };

const gapOf = (draft) => draft?.leftOut > 0;

const words = (value) => (typeof value === "string" ? value.slice(0, MAX_CHARS) : "");

/** The draft kept for this person in this conversation, or null. Anything else found is removed. */
export function readKeptDraft(conversationId, { owner = null, storage = sessionStore(), now = Date.now } = {}) {
  if (!storage || !conversationId || !owner) return null;
  try {
    const raw = storage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw);
    const text = words(kept?.text);
    const held = words(kept?.held);
    const mine = belongs(kept, { conversationId, owner }) && isFresh(kept.at, now());
    if (!mine || (!text.trim() && !held.trim())) {
      storage.removeItem(DRAFT_KEY);
      return null;
    }
    return {
      text,
      held: held.trim() ? held : "",
      at: kept.at,
      ...(kept.gap === true ? { gap: true } : {}),
      ...(kept.heldGap === true ? { heldGap: true } : {}),
    };
  } catch {
    try {
      storage.removeItem(DRAFT_KEY);
    } catch {
      // storage unavailable: nothing was kept
    }
    return null;
  }
}

/**
 * `last`: what was kept before, { text, held, at }. The same words keep their time, and are not kept
 * again once it is over. Returns what is kept now. `add: false`: only remove (keptWords.js).
 */
function writeKeptDraft(conversationId, state, last, { owner, add = true, storage = sessionStore(), now = Date.now } = {}) {
  const text = words(state.text);
  const held = words(state.held?.text);
  const empty = !text.trim() && !held.trim();
  const same = last && last.text === text && last.held === held;
  const next = {
    text,
    held,
    at: same ? last.at : now(),
    ...(state.gap ? { gap: true } : {}),
    ...(gapOf(state.held) ? { heldGap: true } : {}),
  };
  if (!storage || !conversationId || !owner || (!add && !empty)) return last;
  try {
    if (empty || !isFresh(next.at, now())) storage.removeItem(DRAFT_KEY);
    else storage.setItem(DRAFT_KEY, JSON.stringify({ c: String(conversationId), o: owner, ...next }));
  } catch {
    // storage full or blocked: the draft stays in memory, as without the flag
  }
  return next;
}

/** Remove a draft that is too old, not readable, or another account's (`account`: who is signed in). */
export function sweepKeptDraft({ account = null, storage = sessionStore(), now = Date.now } = {}) {
  try {
    const raw = storage?.getItem(DRAFT_KEY);
    if (raw === null || raw === undefined) return;
    let kept = null;
    try {
      kept = JSON.parse(raw);
    } catch {
      // not readable: removed below
    }
    if (!kept?.o || isStrangers(kept, account) || !isFresh(kept.at, now())) storage.removeItem(DRAFT_KEY);
  } catch {
    // storage unavailable: nothing was kept
  }
}

/** Remove whatever words this tab keeps (sign-out, another account, the end of a conversation). */
export function clearKeptDraft(storage = sessionStore()) {
  clearUndelivered(storage);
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
 * @param {string|null} [options.owner]  whose words these are (keptWords.js); without it nothing is
 *   read or written.
 * @param {boolean} [options.mayAdd]  false until the server has said that this conversation may
 *   leave words in the tab: a kept draft is brought back, an emptied one removed, nothing added.
 * @param {(kept: {text: string, held: string}) => void} [options.onRestored]
 */
export function useDraftStore({ keepFor = null, owner = null, mayAdd = true, onRestored, storage, now } = {}) {
  const [state, setState] = useState(EMPTY);
  const io = useRef({});
  io.current = { storage, now, onRestored };
  const options = () => ({
    owner,
    ...(io.current.storage !== undefined ? { storage: io.current.storage } : {}),
    ...(io.current.now ? { now: io.current.now } : {}),
  });
  // Nothing is written before the kept draft has been asked for: the first write would replace it.
  const readFor = useRef(null);
  const justRead = useRef(false);
  const last = useRef(null); // what is kept, and since when
  const place = keepFor && owner ? `${owner} ${keepFor}` : null;

  useEffect(() => {
    if (!place || readFor.current === place) return;
    readFor.current = place;
    const kept = readKeptDraft(keepFor, options());
    last.current = kept;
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
        gap: typedMeanwhile ? s.gap : Boolean(kept.gap),
        previous: typedMeanwhile && kept.text.trim() ? { text: kept.text, origin: null, ...(kept.gap ? { gap: true } : {}) } : s.previous,
        held: s.held || (kept.held ? { text: kept.held, modality: "sign", ...(kept.heldGap ? { leftOut: 1 } : {}) } : null),
        restored: Boolean(kept.text.trim() || kept.held),
      };
    });
    io.current.onRestored?.(kept);
  }, [place]);

  useEffect(() => {
    if (!place || readFor.current !== place) return;
    if (justRead.current) {
      justRead.current = false;
      // Words typed in the moment before are written (they are what the box shows now).
      if (!state.text.trim() && !state.held?.text?.trim()) return;
    }
    last.current = writeKeptDraft(keepFor, state, last.current, { ...options(), add: mayAdd });
  }, [place, mayAdd, state.text, state.held]);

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
        gap: gapOf(origin),
        restored: false,
        // a prefill is applied once, even if the typing box goes away and comes back
        prefillNonce: prefillNonce === undefined ? s.prefillNonce : prefillNonce,
        previous: s.text.trim() && s.text !== text ? { text: s.text, origin: s.origin, ...(s.gap ? { gap: true } : {}) } : s.previous,
      })),
    []
  );

  /** The reply was spoken: nothing is left to put back. */
  const spoken = useCallback(
    () => setState((s) => ({ ...s, text: "", origin: null, gap: false, previous: null, restored: false })),
    []
  );

  const putBack = useCallback(
    () => setState((s) => (s.previous ? { ...s, text: s.previous.text, origin: s.previous.origin, gap: Boolean(s.previous.gap), previous: null } : s)),
    []
  );
  const forgetPrevious = useCallback(() => setState((s) => ({ ...s, previous: null })), []);

  const hold = useCallback((draft) => setState((s) => ({ ...s, held: draft || null })), []);

  /** The person has read that these words came back after a reload. */
  const seenRestored = useCallback(() => setState((s) => ({ ...s, restored: false })), []);

  const clear = useCallback(() => {
    setState(EMPTY);
    // Also when nothing changes in memory, and whether or not this page was keeping one: an ended
    // conversation leaves no draft on the device.
    clearKeptDraft(io.current.storage !== undefined ? io.current.storage : sessionStore());
  }, []);

  return useMemo(
    () => ({ ...state, type, replace, spoken, putBack, forgetPrevious, hold, seenRestored, clear }),
    [state, type, replace, spoken, putBack, forgetPrevious, hold, seenRestored, clear]
  );
}

/** Is anything waiting in the store? Used to say "your draft is kept" while reading captions. */
export function hasDraft(store) {
  return Boolean(store && (store.text.trim() || store.held));
}
