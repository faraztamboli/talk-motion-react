/**
 * Remembers, for this browser tab only, that Conversation Mode refused the password typed again
 * (REVIEW-R4 W-3c). The answer used to travel only in the router state, which a reload loses, so
 * the page asked for the password again; typing it again gave the same refusal.
 *
 * Kept in sessionStorage (gone when the tab closes) and tied to the classic sign-in it was given
 * for: another account, a new sign-in or signing out on this device never sees it. Only a
 * fingerprint of that sign-in is stored, not the sign-in itself, and no name, username or password.
 */
const KEY = "tm_api_refused";
export const REFUSAL_REASONS = ["no_account", "disabled"];

/** Why the API said no: 403 is "Account disabled"; 401 is no account with that password. */
export function apiRefusalReason(answer) {
  if (answer?.ok) return null;
  const status = answer?.error?.status;
  if (status === 403) return "disabled";
  if (status === 401) return "no_account";
  return null;
}

/** A short fingerprint (FNV-1a), enough to tell one sign-in from another on this tab. */
function fingerprint(session) {
  let h = 0x811c9dc5;
  for (let i = 0; i < session.length; i += 1) {
    h ^= session.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export function rememberApiRefusal(session, reason) {
  if (!session || !REFUSAL_REASONS.includes(reason)) return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ s: fingerprint(String(session)), reason }));
  } catch {
    // storage unavailable: the answer still shows until a reload, as before
  }
}

export function forgetApiRefusal() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

/** The refusal remembered for this classic sign-in, or null. */
export function recalledApiRefusal(session) {
  if (!session) return null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
    if (saved?.s === fingerprint(String(session)) && REFUSAL_REASONS.includes(saved.reason)) return saved.reason;
  } catch {
    // ignore
  }
  return null;
}
