/**
 * The account's flags as the server last gave them, kept on the device (Deaf-first WP15).
 *
 * Why: which pages exist for a person is decided by their flags, and the flags come from the
 * server (/me). With no connection they could not be asked, every flag fell back to "off", and
 * Show text, the phrase board and the Communication Pass were "page not found" exactly when they
 * were needed.
 *
 * Rules:
 *   - kept only for a person whose flag offline_mode is on; for anyone else nothing is kept and
 *     whatever was kept is removed;
 *   - used only when the server could not be reached at all (a network error, not an answer:
 *     an answer always wins, also a refusal), only for the account whose session is on this
 *     device, and only when not older than LAST_FLAGS_MAX_AGE_MS;
 *   - removed at sign-out, when the session is refused or expires, and when another account
 *     signs in (features/account/deviceOwner.js);
 *   - flags only say what the screen offers. The server checks every request itself, and with no
 *     connection there is no server to ask anything of.
 *
 * What is kept: the account's id and the names of the flags with true or false. Nothing else.
 */
import { FLAG_NAMES } from "../../config/flags";

export const LAST_FLAGS_KEY = "tm_flags_last";
export const LAST_FLAGS_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function localStore() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function clean(flags) {
  const out = {};
  if (!flags || typeof flags !== "object") return out;
  FLAG_NAMES.forEach((name) => {
    if (typeof flags[name] === "boolean") out[name] = flags[name];
  });
  return out;
}

export function forgetLastFlags(storage = localStore()) {
  try {
    storage?.removeItem(LAST_FLAGS_KEY);
  } catch {
    // storage unavailable: nothing was kept
  }
}

/** The server answered: keep its flags for a person with offline_mode, else keep nothing. */
export function rememberLastFlags(accountId, flags, { storage = localStore(), now = Date.now } = {}) {
  const kept = clean(flags);
  if (!accountId || kept.offline_mode !== true) {
    forgetLastFlags(storage);
    return false;
  }
  try {
    storage?.setItem(LAST_FLAGS_KEY, JSON.stringify({ u: String(accountId), at: now(), flags: kept }));
    return true;
  } catch {
    return false;
  }
}

/** The kept flags for this account, or null. Anything else found is removed. */
export function readLastFlags(accountId, { storage = localStore(), now = Date.now } = {}) {
  try {
    const raw = storage?.getItem(LAST_FLAGS_KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw);
    const age = now() - Number(kept?.at);
    const flags = clean(kept?.flags);
    const usable = Boolean(accountId) && kept?.u === String(accountId) && age >= 0 && age <= LAST_FLAGS_MAX_AGE_MS && flags.offline_mode === true;
    if (!usable) {
      forgetLastFlags(storage);
      return null;
    }
    return flags;
  } catch {
    forgetLastFlags(storage);
    return null;
  }
}
