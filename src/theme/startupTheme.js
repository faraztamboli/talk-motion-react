/**
 * The theme painted before the app starts (review finding P1-2, dark -> light -> dark flash).
 *
 * The inline script in index.html applies <html data-theme> before the first paint from
 * tm_theme_resolved. That record now says which account it belongs to:
 *
 *   tm_theme_resolved = {"t": "dark" | "high-contrast", "u": "<account id>" | null}
 *
 * and the script uses it only when "u" is the account of the session stored on this device (the
 * "sub" of the refresh token), or null when nobody is signed in. So one person's dark or
 * high-contrast theme is never painted for another account that signs in on the same device.
 *
 * index.html cannot import this file (it runs before any module). startupTheme.test.js runs the
 * inline script itself against the same cases, so the two cannot drift apart.
 */

export const RESOLVED_KEY = "tm_theme_resolved";
export const REFRESH_TOKEN_KEY = "tm_refresh_token"; // same key as src/api/http.js
const PAINTED = ["dark", "high-contrast"];

function storage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

/** The account id ("sub") inside a JWT, or null. The signature is not checked: this only picks colours. */
export function accountFromToken(token) {
  if (typeof token !== "string") return null;
  try {
    let part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    while (part.length % 4) part += "=";
    const sub = JSON.parse(globalThis.atob(part)).sub;
    return typeof sub === "string" && sub ? sub : null;
  } catch {
    return null;
  }
}

/** The account whose session is stored on this device, or null. */
export function storedAccount(store = storage()) {
  try {
    return accountFromToken(store?.getItem(REFRESH_TOKEN_KEY));
  } catch {
    return null;
  }
}

/** What the first paint uses: the saved theme if it belongs to the stored session, else light. */
export function startupTheme(store = storage()) {
  try {
    const saved = JSON.parse(store?.getItem(RESOLVED_KEY) || "null");
    if (saved && PAINTED.includes(saved.t) && (saved.u || null) === storedAccount(store)) return saved.t;
  } catch {
    // an old or damaged record: paint light
  }
  return "light";
}

/** Remember the theme in use for the next first paint, for this account (null: signed out). */
export function rememberStartupTheme(theme, account, store = storage()) {
  try {
    if (!store) return;
    if (PAINTED.includes(theme)) store.setItem(RESOLVED_KEY, JSON.stringify({ t: theme, u: account || null }));
    else store.removeItem(RESOLVED_KEY);
  } catch {
    // remembered for this visit only
  }
}
