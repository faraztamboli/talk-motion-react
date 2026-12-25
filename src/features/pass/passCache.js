/**
 * The person's Communication Pass kept on this device (Deaf-first WP10), so it can be shown when
 * the connection is gone. It is personal: it is read only for a device that holds a session, it
 * is ignored when it belongs to another account than the one signed in, and it is removed when
 * the person signs out or somebody else signs in (features/account/deviceOwner.js).
 *
 * This module imports nothing from the page, so the sign-out code can name the key.
 */
export const PASS_CACHE_KEY = "tm_pass_cache";

function storage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

/** Keep the card as the server just gave or took it. `clean` is passText.cleanCard. */
export function writePassCache({ user = null, card, updatedAt = null }, store = storage()) {
  try {
    store?.setItem(PASS_CACHE_KEY, JSON.stringify({ v: 1, user: user || null, card, updatedAt: updatedAt || null }));
  } catch {
    // storage full or unavailable: the card still shows while online
  }
}

/** The kept card for this account ({ card, updatedAt }), or null. */
export function readPassCache({ user = null } = {}, store = storage()) {
  try {
    const raw = JSON.parse(store?.getItem(PASS_CACHE_KEY) || "null");
    if (!raw || raw.v !== 1 || !raw.card || typeof raw.card !== "object") return null;
    // Whose it is must match whenever both are known.
    if (user && raw.user && raw.user !== user) return null;
    return { card: raw.card, updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null };
  } catch {
    return null;
  }
}

export function clearPassCache(store = storage()) {
  try {
    store?.removeItem(PASS_CACHE_KEY);
  } catch {
    // nothing was kept
  }
}