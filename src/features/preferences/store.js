import { useCallback, useSyncExternalStore } from "react";
import { apiFetch, getAccessToken, hasStoredSession } from "../../api/http";
import { storedAccount } from "../../theme/startupTheme";
import {
  PREFS_KEY,
  getPath,
  normalize,
  readJson,
  readLocal,
  sameValue,
  withChange,
  withChanges,
  writeJson,
  writeLocal,
} from "./prefs";

/**
 * The preferences in use (Deaf-first WP3), shared by every screen, and how they reach the account.
 *
 * Two copies, never mixed:
 * - This device's (tm_prefs): used signed out, in classic-only sessions and by guests.
 * - The signed-in account's (tm_prefs_account): what the server last confirmed (`base`, with its
 *   time `stamp`) plus changes not yet confirmed (`pending`, one entry per setting). It belongs to
 *   one account. Another account signing in on this device replaces it unseen, and signing out
 *   removes it unless it holds changes that never reached the server (kept for that account's
 *   next sign-in only).
 *
 * Rules that make the result predictable:
 * 1. A change shows at once and is kept on this device first; the server gets it shortly after
 *    (PATCH with only the changed settings, one request at a time).
 * 2. What a screen shows is the server's copy with this device's unconfirmed changes on top. A
 *    server answer only replaces the server's copy when it is newer (updated_at), and a pending
 *    change only goes when the server confirmed that same value. So a slow answer can never bring
 *    back a setting the person has changed since.
 * 3. First sign-in for an account with nothing saved: this device's choices become the account's
 *    first copy (PUT If-None-Match: *), so nothing on screen jumps. If another device saved first,
 *    the account's copy is used instead.
 * 4. Nothing waits on the network. Without the server (outage, offline, the flag off for this
 *    account) the last known copy stays in use, changes wait on this device, and they are sent
 *    when the device is back online or on the next retry.
 */

export const ACCOUNT_KEY = "tm_prefs_account";
export const SAVE_DELAY_MS = 800;
export const RETRY_DELAYS_MS = [5_000, 15_000, 60_000, 300_000];
const URL = "/me/preferences";

const storage = () => {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
};

const fresh = () => ({
  device: null, // this device's document
  account: null, // { user, base, stamp, saved, pending }
  user: undefined, // undefined: not known yet; null: no API account; string: the account's id
  preview: null, // the settings page's choices before Save, shown everywhere meanwhile
  enabled: false, // the `preferences` flag: nothing is sent to the server without it
  status: "device", // device | saving | saved | offline | unavailable | rejected
});

let s = fresh();
let version = 0;
let memo = { version: -1 };
let flushTimer = null;
let retryTimer = null;
let retryIndex = 0;
let inFlight = null;
let flushAgain = false;
let readSeq = 0;
const listeners = new Set();
let windowListeners = false;

function emit() {
  version += 1;
  listeners.forEach((fn) => fn());
}

function setStatus(status) {
  if (s.status !== status) {
    s.status = status;
    emit();
  }
}

function device() {
  if (!s.device) s.device = readLocal(storage());
  return s.device;
}

function loadAccount() {
  const raw = readJson(storage(), ACCOUNT_KEY);
  if (!raw || typeof raw !== "object" || typeof raw.user !== "string") return null;
  return {
    user: raw.user,
    base: raw.base ? normalize(raw.base) : null,
    stamp: typeof raw.stamp === "string" ? raw.stamp : null,
    saved: raw.saved === true,
    pending: raw.pending && typeof raw.pending === "object" && !Array.isArray(raw.pending) ? raw.pending : {},
  };
}

function storeAccount() {
  writeJson(storage(), ACCOUNT_KEY, s.account);
}

const pendingCount = (acct) => (acct ? Object.keys(acct.pending).length : 0);

/**
 * The account copy in use: the signed-in account's; or, while a stored sign-in is still being
 * checked (or the API is unreachable), the copy kept for that stored sign-in, and only if it is
 * that account's (the "sub" of the stored refresh token). A copy another account left on this
 * device is never shown or written then: before this check, B's sign-in being checked showed A's
 * settings, and a change B saved went into A's unsent changes and reached A's account at A's next
 * sign-in (independent review of #78, 2026-12-16).
 */
function activeAccount() {
  if (typeof s.user === "string") return s.account?.user === s.user ? s.account : null;
  if (s.user === undefined && hasStoredSession()) {
    const who = storedAccount();
    const kept = s.account || loadAccount();
    if (!who || !kept || kept.user !== who) return null;
    s.account = kept;
    return kept;
  }
  return null;
}

/** Microseconds since 1970 from the server's ISO time, for ordering answers. */
export function stamp(iso) {
  if (!iso) return -1;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return -1;
  const fraction = /\.(\d+)/.exec(iso);
  const micro = fraction ? Number(`${fraction[1]}000000`.slice(3, 6)) : 0;
  return ms * 1000 + micro;
}

function compute() {
  const acct = activeAccount();
  const saved = acct ? withChanges(acct.base || device(), acct.pending) : device();
  return { version, saved, current: s.preview || saved };
}

function snapshot() {
  if (memo.version !== version) memo = compute();
  return memo;
}

/** The preferences in use, the settings page's preview included. */
export function getPreferences() {
  return snapshot().current;
}

/** The preferences in use without any preview: what is kept. */
export function getSavedPreferences() {
  return snapshot().saved;
}

let statusMemo = { version: -1 };
/** { state, pending, account }: for the settings page's "Saved" line. */
export function getPreferencesStatus() {
  if (statusMemo.version !== version) {
    const acct = activeAccount();
    statusMemo = {
      version,
      state: acct && typeof s.user === "string" && s.enabled ? s.status : "device",
      pending: pendingCount(acct),
      account: Boolean(acct),
    };
  }
  return statusMemo;
}

// ---------------------------------------------------------------------------------- changes

/** Change several settings at once: { "accessibility.theme": "dark", ... }. */
export function setPreferences(changes) {
  const entries = Object.entries(changes || {});
  if (!entries.length) return;
  const acct = activeAccount();
  if (acct) {
    let doc = withChanges(acct.base || device(), acct.pending);
    for (const [path, value] of entries) {
      doc = withChange(doc, path, value);
      // A section replaces older changes inside it.
      for (const p of Object.keys(acct.pending)) if (p.startsWith(`${path}.`)) delete acct.pending[p];
      acct.pending[path] = getPath(doc, path); // the value as the document keeps it (checked)
    }
    storeAccount();
    // "unavailable": the account does not have preferences on the server; keep them here.
    if (typeof s.user === "string" && s.enabled && s.status !== "unavailable") {
      s.status = "saving";
      scheduleFlush();
    }
  } else {
    s.device = withChanges(device(), changes);
    writeLocal(s.device, storage());
  }
  emit();
}

/** Change one setting: "accessibility.theme", "communication.auto_speak_signs", ... */
export function setPreference(path, value) {
  setPreferences({ [path]: value });
}

/** The settings page's choices, shown everywhere until saved or discarded (null). */
export function setPreview(doc) {
  s.preview = doc ? normalize(doc) : null;
  emit();
}

// ---------------------------------------------------------------------------------- server

function applyServer(body) {
  const acct = s.account;
  if (!acct || !body?.saved) return false;
  if (acct.base && stamp(body.updated_at) < stamp(acct.stamp)) return false; // older than what we have
  acct.base = normalize(body.preferences);
  acct.stamp = body.updated_at || null;
  acct.saved = true;
  return true;
}

function confirm(sent) {
  const acct = s.account;
  for (const [path, value] of Object.entries(sent)) {
    if (path in acct.pending && sameValue(acct.pending[path], value)) delete acct.pending[path];
  }
}

function scheduleFlush(delay = SAVE_DELAY_MS) {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flush();
  }, delay);
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  const delay = RETRY_DELAYS_MS[Math.min(retryIndex, RETRY_DELAYS_MS.length - 1)];
  retryIndex += 1;
  retryTimer = setTimeout(() => {
    flush();
  }, delay);
}

/** After a failed request. Returns false. */
function failed(err) {
  const code = err?.status ?? 0;
  if (code === 404) {
    // The account does not have the flag: this device keeps the choices, nothing is retried.
    setStatus("unavailable");
  } else if (code === 422 || code === 413) {
    // The server refused the document or the change: usually this page is newer than the API
    // (a field it does not know yet, R-3). Nothing was saved, so it is never called saved. The
    // choices stay on this device and are sent again with the next change, so a newer server
    // takes them. Values are checked on this page before sending, so a refusal means versions
    // differ, not a bad value. No automatic retry.
    setStatus("rejected");
  } else if (code === 401 || code === 403) {
    // Sign-in has ended; the sign-in flow takes over and the next sign-in syncs again.
    setStatus("offline");
  } else {
    setStatus("offline");
    scheduleRetry();
  }
  return false;
}

const ready = () => s.enabled && typeof s.user === "string" && Boolean(getAccessToken());

/** Send changes waiting on this device. Resolves true when nothing is left to send. */
export async function flush() {
  clearTimeout(flushTimer);
  const acct = activeAccount();
  if (!ready() || !acct) return false;
  if (!acct.saved) return (await syncAccount()) !== "offline";
  if (inFlight) {
    flushAgain = true;
    return inFlight;
  }
  const sent = { ...acct.pending };
  if (!Object.keys(sent).length) {
    setStatus("saved");
    return true;
  }
  const user = acct.user;
  setStatus("saving");
  const flight = (async () => {
    try {
      const body = await apiFetch(URL, { method: "PATCH", body: { changes: sent } });
      if (s.account?.user !== user || s.user !== user) return false; // signed out or switched meanwhile
      applyServer(body);
      confirm(sent);
      storeAccount();
      retryIndex = 0;
      clearTimeout(retryTimer);
      setStatus(pendingCount(s.account) ? "saving" : "saved");
      emit();
      return true;
    } catch (err) {
      if (s.account?.user !== user) return false;
      return failed(err);
    }
  })();
  inFlight = flight;
  const ok = await flight;
  if (inFlight === flight) inFlight = null; // another account's request may have started since
  if ((ok || flushAgain) && pendingCount(s.account) && s.user === user) {
    flushAgain = false;
    return flush();
  }
  flushAgain = false;
  return ok;
}

/**
 * Read the account's copy and reconcile it with this device (see the rules at the top).
 * Resolves "server" | "uploaded" | "offline" | "device" | "stale".
 */
export async function syncAccount(attempt = 0) {
  const acct = activeAccount();
  if (!ready() || !acct) return "device";
  const user = acct.user;
  const seq = ++readSeq;
  setStatus("saving");
  let body;
  try {
    body = await apiFetch(URL);
  } catch (err) {
    if (s.account?.user === user) failed(err);
    return "offline";
  }
  if (s.account?.user !== user || s.user !== user || seq !== readSeq) return "stale";
  if (body?.saved) {
    applyServer(body);
    storeAccount();
    emit();
    if (pendingCount(s.account)) await flush();
    else setStatus("saved");
    return "server";
  }
  // Nothing saved for this account yet: this device's choices, with any change made meanwhile,
  // become the first copy, unless another device saves first.
  const sent = { ...s.account.pending };
  const first = withChanges(device(), sent);
  try {
    const created = await apiFetch(URL, { method: "PUT", body: first, headers: { "If-None-Match": "*" } });
    if (s.account?.user !== user || s.user !== user) return "stale";
    applyServer(created);
    confirm(sent);
    storeAccount();
    retryIndex = 0;
    emit();
    if (pendingCount(s.account)) await flush();
    else setStatus("saved");
    return "uploaded";
  } catch (err) {
    if (s.account?.user !== user) return "stale";
    if (err?.status === 412 && attempt < 1) return syncAccount(attempt + 1); // another device saved first
    failed(err);
    return "offline";
  }
}

// ---------------------------------------------------------------------------------- who is signed in

/**
 * The API account now signed in (its id), or null when nobody is (signed out, classic-only,
 * guest). Called by PreferencesSync whenever sign-in changes.
 */
export function setAccountUser(user) {
  if (user === s.user) return;
  clearTimeout(flushTimer);
  clearTimeout(retryTimer);
  retryIndex = 0;
  // A request still running belongs to the account before; its answer is dropped (user check).
  inFlight = null;
  flushAgain = false;
  if (typeof user === "string" && user) {
    if (!s.account || s.account.user !== user) {
      const kept = loadAccount();
      s.account = kept && kept.user === user ? kept : { user, base: null, stamp: null, saved: false, pending: {} };
      storeAccount(); // replaces another account's copy: it is never shown to this one
    }
    s.user = user;
    s.preview = null;
    emit();
    if (s.enabled) syncAccount();
    return;
  }
  // Signed out: back to this device's copy. Keep the account's copy only if it holds changes the
  // server never got, for that account's next sign-in. (Signing out reloads the page, so the copy
  // may only be in storage.)
  const kept = s.account || loadAccount();
  if (kept && !pendingCount(kept)) writeJson(storage(), ACCOUNT_KEY, null);
  s.account = null;
  s.user = null;
  s.preview = null;
  s.status = "device";
  emit();
}

/** The `preferences` flag. Turning it on starts syncing for a signed-in account. */
export function setPreferencesEnabled(enabled) {
  const next = Boolean(enabled);
  if (next === s.enabled) return;
  s.enabled = next;
  emit();
  if (next && typeof s.user === "string") syncAccount();
}

// ---------------------------------------------------------------------------------- React

function onStorage(e) {
  if (e.key === PREFS_KEY) {
    s.device = null; // another tab changed this device's copy
    emit();
  } else if (e.key === ACCOUNT_KEY && s.account) {
    const kept = loadAccount();
    if (kept && kept.user === s.account.user) {
      s.account = kept;
      emit();
    }
  }
}

function onOnline() {
  retryIndex = 0;
  if (pendingCount(activeAccount())) flush();
}

// Listened to from the start, so a tab with no settings screen open still sends waiting changes
// when the connection is back and follows changes made in another tab.
if (!windowListeners && globalThis.window) {
  windowListeners = true;
  globalThis.window.addEventListener("storage", onStorage);
  globalThis.window.addEventListener("online", onOnline);
}

function subscribe(onChange) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/** The preferences document in use and a setter. Re-renders when any screen or tab changes it. */
export default function usePreferences() {
  const prefs = useSyncExternalStore(subscribe, getPreferences, getPreferences);
  const set = useCallback((path, value) => setPreference(path, value), []);
  return [prefs, set];
}

export function useSavedPreferences() {
  return useSyncExternalStore(subscribe, getSavedPreferences, getSavedPreferences);
}

export function usePreferencesStatus() {
  return useSyncExternalStore(subscribe, getPreferencesStatus, getPreferencesStatus);
}

/** For tests: forget everything in memory and every timer. */
export function resetPreferencesForTests() {
  clearTimeout(flushTimer);
  clearTimeout(retryTimer);
  s = fresh();
  memo = { version: -1 };
  statusMemo = { version: -1 };
  retryIndex = 0;
  inFlight = null;
  flushAgain = false;
  readSeq = 0;
  emit();
}
