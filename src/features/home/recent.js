/**
 * Recently used features (Deaf-first WP5-2, TM-HOME-002, TM-DISC-005): which features a person
 * opened lately, so Home can offer them again.
 *
 * Only registry feature ids are kept, never an address, a conversation, a video title or
 * anything said or typed. The list stays on this device (tm_recent), newest first, at most
 * MAX_RECENT, and "Clear this list" on Home empties it.
 */
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { FEATURES, availableFeatures, featureById } from "../registry/features";
import useNavFlags from "../registry/useNavFlags";

export const RECENT_KEY = "tm_recent";
export const MAX_RECENT = 6;
const CHANGE_EVENT = "tm:recent";

// Pages a person opens, not settings entries or help that share a page's address.
const PAGES = FEATURES.filter((f) => f.kind === "feature" && f.nav !== false);

/** The feature a page belongs to: the longest feature address it sits under, or null. */
export function featureForPath(pathname = "") {
  const path = pathname.split(/[?#]/)[0] || "/";
  let best = null;
  for (const feature of PAGES) {
    const base = feature.route.split(/[?#]/)[0];
    const under = path === base || path.startsWith(base + "/");
    if (under && (!best || base.length > best.route.split(/[?#]/)[0].length)) best = feature;
  }
  return best;
}

function storage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

/** The stored ids: known features only, no repeats, newest first, at most MAX_RECENT. */
export function readRecent(store = storage()) {
  let raw = [];
  try {
    raw = JSON.parse(store?.getItem(RECENT_KEY) || "[]");
  } catch {
    raw = [];
  }
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const id of raw) {
    if (typeof id === "string" && featureById(id) && !out.includes(id)) out.push(id);
  }
  return out.slice(0, MAX_RECENT);
}

/** `id` moved to the front. */
export function withVisit(ids, id) {
  return [id, ...ids.filter((x) => x !== id)].slice(0, MAX_RECENT);
}

function write(ids, store = storage()) {
  try {
    if (ids.length) store?.setItem(RECENT_KEY, JSON.stringify(ids));
    else store?.removeItem(RECENT_KEY);
  } catch {
    // storage unavailable (private browsing): nothing is remembered
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Note that the page at `pathname` was opened. Pages outside every feature are not noted. */
export function recordVisit(pathname, store = storage()) {
  const feature = featureForPath(pathname);
  if (!feature) return;
  const ids = readRecent(store);
  if (ids[0] === feature.id) return;
  write(withVisit(ids, feature.id), store);
}

export function clearRecent(store = storage()) {
  write([], store);
}

let cache = { raw: undefined, ids: [] };
function snapshot() {
  let raw = null;
  try {
    raw = storage()?.getItem(RECENT_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (raw !== cache.raw) cache = { raw, ids: readRecent() };
  return cache.ids;
}

function subscribe(onChange) {
  const onStorage = (e) => {
    if (!e.key || e.key === RECENT_KEY) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** Recent features this person can open (TM-INV-014), newest first, and a way to clear them. */
export function useRecent(flags) {
  const ids = useSyncExternalStore(subscribe, snapshot, snapshot);
  const features = useMemo(() => {
    const open = new Set(availableFeatures(flags).map((f) => f.id));
    return ids.filter((id) => open.has(id)).map((id) => featureById(id, flags));
  }, [ids, flags]);
  const clear = useCallback(() => clearRecent(), []);
  return { features, clear };
}

/** Notes each page opened, only with the `destinations` flag (so nothing changes without it). */
export function RecentTracker() {
  const { pathname } = useLocation();
  const flags = useNavFlags();
  useEffect(() => {
    if (flags.destinations) recordVisit(pathname);
  }, [pathname, flags.destinations]);
  return null;
}
