/**
 * Whose personal device data this is (R-1, shared devices).
 *
 * A few things are kept on the device for the person using it: which features they opened
 * (tm_recent) and how they last set up a conversation (tm_conv_last_setup). On a shared device
 * the next person must not see them, or have their one tap shaped by them.
 *
 * - Signing out (the menu, the account page) removes them.
 * - Signing in as someone else removes them first, even when nobody signed out (an expired
 *   session, a closed tab). The owner is remembered per kind of sign-in (the API account id and
 *   the classic username), because one person can have both and they need not match.
 * - When in doubt they are removed: the data is kept only for the same identity signing in
 *   again, or for the classic sign-in made from the API session itself (single sign-on, the same
 *   person by construction). Data with no recorded owner (kept before this rule) is removed.
 *
 * Only feature ids and setup choices were ever kept here, never anything said or typed.
 */
import { RECENT_KEY } from "../home/recent";
import { LAST_SETUP_KEY } from "../conversation/setup";

export const OWNER_KEY = "tm_device_owner";
export const PERSONAL_DEVICE_KEYS = [RECENT_KEY, LAST_SETUP_KEY];
const KINDS = ["api", "classic"];

function storage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function readOwner(store) {
  try {
    const raw = JSON.parse(store?.getItem(OWNER_KEY) || "null");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

/** Remove this device's personal data and who it belonged to. */
export function clearPersonalDeviceData(store = storage()) {
  try {
    PERSONAL_DEVICE_KEYS.forEach((key) => store?.removeItem(key));
    store?.removeItem(OWNER_KEY);
  } catch {
    // storage unavailable: nothing was kept
  }
  // Pages already open (Home's Used recently) read the list again.
  window.dispatchEvent(new Event("tm:recent"));
}

/**
 * `id` of the given kind ("api" | "classic") is signing in on this device. Unless the data is
 * this person's, it is removed first. Call before the signed-in user reaches the store.
 *
 * @param {{linked?: boolean}} options  linked: this sign-in was made from the API session of the
 *   account already recorded (single sign-on), so it is the same person
 */
export function claimDevice(kind, id, store = storage(), { linked = false } = {}) {
  if (!KINDS.includes(kind) || typeof id !== "string" || !id) return;
  const owner = readOwner(store);
  const mine = typeof owner[kind] === "string" ? owner[kind] : undefined;
  const others = KINDS.some((k) => k !== kind && typeof owner[k] === "string");
  const same = mine === id || (mine === undefined && linked && others);
  if (!same) clearPersonalDeviceData(store);
  try {
    store?.setItem(OWNER_KEY, JSON.stringify({ ...(same ? owner : {}), [kind]: id }));
  } catch {
    // storage unavailable
  }
}
