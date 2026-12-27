/**
 * Whose personal device data this is (R-1, shared devices).
 *
 * A few things are kept on the device for the person using it: which features they opened
 * (tm_recent) and how they last set up a conversation (tm_conv_last_setup). On a shared device
 * the next person must not see them, or have their one tap shaped by them.
 *
 * - Signing out (the menu, the account page) removes them.
 * - Signing in as someone else removes them first, even when nobody signed out (an expired
 *   session, a closed tab, a classic password sign-in on the login page). The owner is
 *   remembered per kind of sign-in (the API account id and the classic username), because one
 *   person can have both and they need not match.
 * - An API account and a classic username are one person when the API account's access token
 *   names that classic user (its `lu` claim, set by the API for linked accounts), or when the
 *   classic sign-in was made from the API session (single sign-on). Then neither sign-in removes
 *   the other's data, in whichever order they are checked after a reload (W-1: they used to
 *   remove each other's on every reload).
 * - When in doubt they are removed: the data is kept only for a sign-in that matches the
 *   recorded owner and contradicts none of it. Data with no recorded owner (kept before this
 *   rule) is removed. Classic usernames are compared without case, as RemotePy's are.
 *
 * Feature ids and setup choices, and since WP9 (flag phrase_board) the copy of the person's
 * phrase board that lets it be read without a connection (tm_phrases_cache): that one holds
 * phrases they wrote; and since WP10 (flag communication_pass) the copy of their Communication
 * Pass (tm_pass_cache), which holds what they wrote on it; and since WP12 (flag
 * situation_presets) which situation a conversation was started for (tm_conv_situations: the
 * conversation's id and the preset's id, for at most 20 conversations, removed when the
 * conversation ends on this device); and since WP15 (flag offline_mode) the account's flags as
 * the server last gave them (tm_flags_last: names with true or false, for opening Show text and
 * the phrase board with no connection). Nothing said or typed in a conversation is kept here.
 *
 * WP15 also keeps the reply being written in a conversation across a reload, in the browser
 * tab's session storage (conversation/draftStore.js), and the words chosen to be said that are
 * not known to have been (conversation/undeliveredStore.js); whose they are is written with them
 * (conversation/keptWords.js). Signing out, and another person signing in, remove both with the
 * rest.
 */
import { RECENT_KEY } from "../home/recent";
import { LAST_SETUP_KEY } from "../conversation/setup";
import { SITUATIONS_KEY } from "../conversation/presets";
import { PHRASES_CACHE_KEY } from "../speakingForMe/phraseCache";
import { PASS_CACHE_KEY } from "../pass/passCache";
import { LAST_FLAGS_KEY } from "../offline/lastFlags";
import { clearKeptDraft } from "../conversation/draftStore";
import { getAccessToken } from "../../api/http";
import { decodeJwtPayload } from "../../api/remotepyLogin";

export const OWNER_KEY = "tm_device_owner";
export const PERSONAL_DEVICE_KEYS = [RECENT_KEY, LAST_SETUP_KEY, PHRASES_CACHE_KEY, PASS_CACHE_KEY, SITUATIONS_KEY, LAST_FLAGS_KEY];
/** The copies of what the account holds (what the person wrote, and its flags), as opposed to this device's own choices. */
export const ACCOUNT_COPY_KEYS = [PHRASES_CACHE_KEY, PASS_CACHE_KEY, LAST_FLAGS_KEY];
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
  // WP15: the reply this tab keeps across a reload is a person's words too.
  clearKeptDraft();
  // Pages already open (Home's Used recently) read the list again.
  window.dispatchEvent(new Event("tm:recent"));
}

/**
 * The server ended the session (a refused or expired sign-in, not a sign-out by the person).
 * The copies of what the account holds are removed at once: nobody is signed in to read them,
 * and they would otherwise stay on the disk until the next sign-in or sign-out (R48-W2). The
 * device's own choices stay for the same person signing in again; another person signing in
 * removes them (claimDevice).
 */
export function clearAccountCopies(store = storage()) {
  try {
    ACCOUNT_COPY_KEYS.forEach((key) => store?.removeItem(key));
  } catch {
    // storage unavailable: nothing was kept
  }
}

const classicName = (name) => (typeof name === "string" && name ? name.toLowerCase() : undefined);

function readAccessToken() {
  try {
    return getAccessToken();
  } catch {
    return null;
  }
}

/**
 * Who is signing in, as far as this device can tell: the kind and id given, plus the other kind
 * when the stored API access token links the two (same account id `sub`, classic user `lu`).
 */
function identityOf(kind, id, accessToken) {
  const token = decodeJwtPayload(accessToken) || {};
  const sub = typeof token.sub === "string" && token.sub ? token.sub : undefined;
  const lu = classicName(token.lu);
  if (kind === "api") return { api: id, classic: sub === id ? lu : undefined };
  const classic = classicName(id);
  return { classic, api: lu && lu === classic ? sub : undefined };
}

/**
 * `id` of the given kind ("api" | "classic") is signing in on this device. Unless the data is
 * this person's, it is removed first. Call before the signed-in user reaches the store.
 *
 * @param {{linked?: boolean, accessToken?: string|null}} options
 *   linked: this sign-in was made from the API session of the account already recorded (single
 *   sign-on), so it is the same person;
 *   accessToken: the API access token to read the link from (default: the stored one)
 */
export function claimDevice(kind, id, store = storage(), { linked = false, accessToken = readAccessToken() } = {}) {
  if (typeof id === "number" && Number.isFinite(id)) id = String(id);
  if (!KINDS.includes(kind) || typeof id !== "string" || !id) return;
  const owner = readOwner(store);
  const who = identityOf(kind, id, accessToken);
  const recorded = (k) => (typeof owner[k] === "string" && owner[k] ? (k === "classic" ? classicName(owner[k]) : owner[k]) : undefined);
  const matches = KINDS.some((k) => who[k] !== undefined && recorded(k) === who[k]);
  const contradicts = KINDS.some((k) => who[k] !== undefined && recorded(k) !== undefined && recorded(k) !== who[k]);
  const others = KINDS.some((k) => k !== kind && recorded(k) !== undefined);
  const same = !contradicts && (matches || (linked && others));
  if (!same) clearPersonalDeviceData(store);
  const next = { ...(same ? owner : {}) };
  KINDS.forEach((k) => {
    if (who[k] !== undefined) next[k] = who[k];
  });
  try {
    store?.setItem(OWNER_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable
  }
}
