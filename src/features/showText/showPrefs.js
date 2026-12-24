/**
 * What Show text remembers on this device: the colours only. The words are never written
 * anywhere (TM-COMM-007: shown on this screen, nothing sent, stored or spoken).
 */
export const SHOW_PREFS_KEY = "tm_show_text";

export function readShowPrefs(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem(SHOW_PREFS_KEY) || "{}");
    return { swapped: saved?.swapped === true };
  } catch {
    return { swapped: false };
  }
}

export function saveShowPrefs(prefs, storage = globalThis.localStorage) {
  try {
    if (prefs?.swapped) storage.setItem(SHOW_PREFS_KEY, JSON.stringify({ swapped: true }));
    else storage.removeItem(SHOW_PREFS_KEY);
  } catch {
    // blocked storage: remembered for this page only
  }
}
