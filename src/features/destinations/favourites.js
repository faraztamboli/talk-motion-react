import { useCallback, useMemo, useSyncExternalStore } from "react";
import { availableFeatures, featureById } from "../registry/features";
import { useFlag } from "../../hooks/useFlag";
import usePreferences, { setPreference } from "../preferences/store";

/**
 * Pinned features ("favourites", Deaf-first WP4): the things a person uses most, first on Home.
 * Kept on this device (tm_favourites), or with the preferences flag in the preferences document,
 * so they follow the person to every device they sign in on (WP3).
 *
 * Stored as registry ids, in the person's order. Only ids the registry knows are kept. A pinned
 * feature whose flag is off stays stored but is not shown (TM-INV-014), so it comes back when
 * the flag does. Every change is a button press (pin, unpin, move up, move down, reset): no
 * drag-only reordering.
 */
export const FAVOURITES_KEY = "tm_favourites";
export const MAX_FAVOURITES = 8;
const CHANGE_EVENT = "tm:favourites";

function storage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

/** The stored ids: known features only, no repeats, at most MAX_FAVOURITES. */
export function readFavourites(store = storage()) {
  let raw = [];
  try {
    raw = JSON.parse(store?.getItem(FAVOURITES_KEY) || "[]");
  } catch {
    raw = [];
  }
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const id of raw) {
    if (typeof id === "string" && featureById(id) && !out.includes(id)) out.push(id);
  }
  return out.slice(0, MAX_FAVOURITES);
}

export function writeFavourites(ids, store = storage()) {
  try {
    if (ids.length) store?.setItem(FAVOURITES_KEY, JSON.stringify(ids));
    else store?.removeItem(FAVOURITES_KEY);
  } catch {
    // storage unavailable (private mode): pins last until the page is closed
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** Pure list changes, so they are easy to test. */
export function pinned(ids, id) {
  if (ids.includes(id) || ids.length >= MAX_FAVOURITES || !featureById(id)) return ids;
  return [...ids, id];
}

export function unpinned(ids, id) {
  return ids.filter((x) => x !== id);
}

/** Moves `id` by `step` (-1 up, +1 down) among the ids in `visible` (what the person sees). */
export function moved(ids, id, step, visible = ids) {
  const shown = ids.filter((x) => visible.includes(x));
  const from = shown.indexOf(id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= shown.length) return ids;
  const other = shown[to];
  return ids.map((x) => (x === id ? other : x === other ? id : x));
}

let cache = { raw: undefined, ids: [] };
function snapshot() {
  let raw = null;
  try {
    raw = storage()?.getItem(FAVOURITES_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (raw !== cache.raw) cache = { raw, ids: readFavourites() };
  return cache.ids;
}

function subscribe(onChange) {
  const onStorage = (e) => {
    if (!e.key || e.key === FAVOURITES_KEY) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * Pinned features this person can open, in their order, plus the actions. `flags` are the
 * navigation flags (useNavFlags).
 */
export default function useFavourites(flags) {
  const prefsOn = useFlag("preferences");
  const [prefs] = usePreferences();
  const deviceIds = useSyncExternalStore(subscribe, snapshot, snapshot);
  const prefIds = useMemo(() => prefs.favourites.filter((id) => featureById(id)), [prefs.favourites]);
  const ids = prefsOn ? prefIds : deviceIds;
  const save = useCallback((next) => (prefsOn ? setPreference("favourites", next) : writeFavourites(next)), [prefsOn]);
  const visibleIds = useMemo(() => {
    const open = new Set(availableFeatures(flags).map((f) => f.id));
    return ids.filter((id) => open.has(id));
  }, [ids, flags]);
  const features = useMemo(() => visibleIds.map((id) => featureById(id, flags)), [visibleIds, flags]);

  const isPinned = useCallback((id) => ids.includes(id), [ids]);
  const toggle = useCallback((id) => save(ids.includes(id) ? unpinned(ids, id) : pinned(ids, id)), [ids, save]);
  const move = useCallback((id, step) => save(moved(ids, id, step, visibleIds)), [ids, visibleIds, save]);
  const reset = useCallback(() => save([]), [save]);
  const full = ids.length >= MAX_FAVOURITES;

  return { features, isPinned, toggle, move, reset, full };
}
