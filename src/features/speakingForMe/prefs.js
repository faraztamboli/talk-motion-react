import { useCallback, useState } from "react";

/**
 * How Conversation Mode helps this person reply, remembered on this device.
 *
 * - autoSuggest: ask for reply suggestions each time the other person finishes speaking.
 * - tapToSpeak: tapping a suggestion speaks it at once instead of putting it in the box.
 *   Off by default: a suggestion is machine output, so by default the person reads it in the
 *   box before it is said for them.
 * - phrasesOpen: show the phrase board under the box.
 */
export const PREFS_KEY = "tm_speak_prefs";
export const DEFAULT_PREFS = { autoSuggest: true, tapToSpeak: false, phrasesOpen: false };

export function readPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    const out = { ...DEFAULT_PREFS };
    Object.keys(DEFAULT_PREFS).forEach((key) => {
      if (typeof raw?.[key] === "boolean") out[key] = raw[key];
    });
    return out;
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function useSpeakPrefs() {
  const [prefs, setPrefs] = useState(readPrefs);
  const setPref = useCallback((key, value) => {
    setPrefs((current) => {
      const next = { ...current, [key]: value };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        // private browsing: remember for this visit only
      }
      return next;
    });
  }, []);
  return [prefs, setPref];
}

/**
 * Whether a caption came from the other person, as seen by the person replying on this device.
 * On one shared phone its microphone hears the other person, so speech is theirs whoever's
 * device caught it; on two phones it is whatever another participant said.
 */
export function isFromOtherPerson(utterance, { mode, meId }) {
  if (!utterance?.text) return false;
  if (mode === "same_device") return utterance.source === "speech";
  return Boolean(utterance.participant_id) && utterance.participant_id !== meId;
}
