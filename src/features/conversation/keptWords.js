/**
 * The rules for words this browser tab keeps so that a reload does not lose them (Deaf-first WP15,
 * flag `offline_mode`; the owner's decision on WP15-D4, 2026-12-26). They hold for both records:
 * the reply being written (draftStore.js) and the words chosen to be said that are not known to
 * have been (undeliveredStore.js).
 *
 *   - Only with the flag. Without it nothing is written.
 *   - A record names the person and the conversation it belongs to. It is given back to that
 *     person in that conversation, and anything else that is found is removed, not shown. When it
 *     is not certain who the person is, nothing is kept.
 *   - A private conversation, and one that is not kept, leaves no record. Only the server says
 *     which kind it is, so until it has, nothing new is written.
 *   - A record has an end: MAX_AGE_MS after the words were written or first kept. Reading,
 *     reloading or writing the same words again does not move it. It is enforced when a record is
 *     read, and by a clean-up on every page (features/offline/useKeptWordsCleanup.js).
 *   - Bringing words back never sends or says them. That takes the person's own tap.
 */
import { decodeJwtPayload } from "../../api/remotepyLogin";

export const MAX_AGE_MS = 60 * 60 * 1000;

export function sessionStore() {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

export const accountOwner = (id) => (id === undefined || id === null || id === "" ? null : `account:${id}`);

/**
 * Who the words on this page belong to, or null when that is not certain.
 * @param {{guestId?: string|null, guest?: boolean, userId?: string|null, token?: string|null}} who
 *   guest: joined by code, `guestId` is their participant id; otherwise the signed-in account, as
 *   the page knows it (`userId`) and as the token names it that the connection is made with. The
 *   two differ when somebody else signed in in another tab: then it is not certain. With no token
 *   nobody is signed in on this device any more, whatever the page still shows (REVIEW-R77, W1).
 */
export function ownerOf({ guest = false, guestId = null, userId = null, token = null }) {
  if (guest) return guestId ? `guest:${guestId}` : null;
  if (!token) return null;
  const named = accountOwner(decodeJwtPayload(token)?.sub);
  const known = accountOwner(userId);
  if (named && known && named !== known) return null;
  return named || known;
}

export const isFresh = (at, now) => Number.isFinite(at) && now - at >= 0 && now - at <= MAX_AGE_MS;

/** Is this record this person's, in this conversation? */
export const belongs = (record, { conversationId, owner }) =>
  Boolean(record && owner && conversationId && record.o === owner && record.c === String(conversationId));

/** Is this record an account's, and not this account's? `account`: an owner, or "nobody"; null: not known. */
export const isStrangers = (record, account) =>
  Boolean(account) && String(record?.o || "").startsWith("account:") && record.o !== account;
