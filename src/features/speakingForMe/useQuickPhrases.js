import { useCallback, useEffect, useRef, useState } from "react";
import { listPhrases } from "./api";
import { readPhraseCache, writePhraseCache } from "./phraseCache";

/** Quick requests (WP9): what a person asks for when they could not follow. */
export const REPAIR_SET = "repair";

/** Set names as the board shows them; unknown sets show their own name. */
export const SET_LABELS = {
  mine: "My phrases",
  repair: "Quick requests",
  general: "Everyday",
  doctor: "Doctor",
  pharmacy: "Pharmacy",
  bank: "Bank",
  phone: "Phone call",
  work: "Work",
};

/** Groups phrases by set in the order the server sent them (own sets first). */
export function groupPhrases(items = []) {
  const groups = [];
  const byKey = new Map();
  items.forEach((p) => {
    if (!byKey.has(p.phrase_set)) {
      const group = { key: p.phrase_set, label: SET_LABELS[p.phrase_set] || p.phrase_set, items: [] };
      byKey.set(p.phrase_set, group);
      groups.push(group);
    }
    byKey.get(p.phrase_set).items.push(p);
  });
  return groups;
}

/** The quick requests among these phrases: a person's own first, then the built-in ones. */
export function repairPhrases(items = []) {
  return items.filter((p) => p.phrase_set === REPAIR_SET);
}

/**
 * The set a typed category name belongs to: a built-in set when the person typed its name
 * ("Doctor", "doctor"), so the board does not get two sets that look the same; otherwise the
 * name as typed, with single spaces.
 */
export function categoryKey(name) {
  const typed = String(name || "").replace(/\s+/g, " ").trim();
  const lower = typed.toLowerCase();
  const builtIn = Object.keys(SET_LABELS).find((key) => key === lower || SET_LABELS[key].toLowerCase() === lower);
  return builtIn || typed;
}

/** Lower case, without accents or punctuation, single spaces: "Café, please!" -> "cafe please". */
export function plain(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Phrases in which every word of the search occurs (in the words, the label or the set name). */
export function searchPhrases(items = [], query = "") {
  const words = plain(query).split(" ").filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((p) => {
    const hay = plain(`${p.text} ${p.label || ""} ${SET_LABELS[p.phrase_set] || p.phrase_set}`);
    return words.every((word) => hay.includes(word));
  });
}

/**
 * The phrases this person can speak with one tap. Guests get the built-in ones.
 *
 * @param {object} options
 * @param {boolean} options.signedIn  ask as the signed-in person (their own phrases too)
 * @param {boolean} options.enabled   false skips the request (e.g. until the board is first opened)
 * @param {boolean} options.repair    also ask for the built-in quick requests (WP9)
 * @param {boolean} options.keep      keep the loaded board on this device and show that copy when
 *                                    it cannot be loaded (WP9); `fromDevice` says when it is shown
 */
export default function useQuickPhrases({ signedIn, enabled = true, repair = false, keep = false }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [fromDevice, setFromDevice] = useState(false);
  const itemsRef = useRef(null);
  itemsRef.current = items;
  const fromDeviceRef = useRef(false);
  fromDeviceRef.current = fromDevice;
  const asked = useRef(null);
  const latest = useRef(0);

  const reload = useCallback(() => {
    setError(null);
    const request = ++latest.current;
    return listPhrases(repair ? { signedIn, repair } : { signedIn })
      .then((res) => {
        if (request !== latest.current) return;
        const list = res.items || [];
        setItems(list);
        setFromDevice(false);
        if (keep) writePhraseCache({ signedIn }, list);
      })
      .catch((err) => {
        if (request !== latest.current) return;
        setError(err.message);
        // What is on the screen stays, unless it was the board of somebody signed in differently.
        if (itemsRef.current && !fromDeviceRef.current) return;
        const kept = keep ? readPhraseCache({ signedIn }) : null;
        setItems(kept || itemsRef.current || []);
        setFromDevice(Boolean(kept));
      });
  }, [signedIn, repair, keep]);

  // Load once it is wanted, and again when who is asking or what is asked for changes (a guest's
  // device learns from the conversation that the quick requests are on).
  useEffect(() => {
    const who = signedIn ? "account" : "guest";
    const what = `${who}|${repair ? "repair" : "board"}`;
    if (!enabled || asked.current === what) return;
    if (asked.current && !asked.current.startsWith(`${who}|`)) {
      // One person's board must not stay on the screen while the next one's loads, or if it
      // cannot be loaded.
      itemsRef.current = null;
      setItems(null);
      setFromDevice(false);
    }
    asked.current = what;
    reload();
  }, [enabled, signedIn, repair, reload]);

  return { items: items || [], loading: enabled && items === null, error, reload, setItems, fromDevice };
}
