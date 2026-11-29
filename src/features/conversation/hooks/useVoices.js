import { useCallback, useEffect, useState } from "react";
import { apiFetch, getAccessToken } from "../../../api/http";

export const VOICE_KEY = "tm_voice_id";

function readVoice() {
  try {
    return localStorage.getItem(VOICE_KEY) || null;
  } catch {
    return null;
  }
}

/**
 * The voices a person can pick for their spoken replies (GET /api/v1/voices), and the one
 * they picked, remembered on this device. Falls back to the server's default voice when the
 * remembered one is no longer offered.
 *
 * Signed in, the list also has the person's own personal voices (first), which only they can
 * use. Guests get the built-in voices.
 */
export default function useVoices(provider, { signedIn = false } = {}) {
  const [list, setList] = useState({ voices: [], defaultVoiceId: null });
  const [chosen, setChosen] = useState(readVoice);
  const withAccount = signedIn && Boolean(getAccessToken());

  useEffect(() => {
    if (!provider) return undefined;
    let alive = true;
    apiFetch(`/voices?provider=${encodeURIComponent(provider)}`, { auth: withAccount })
      .then((res) => {
        if (alive) setList({ voices: res.voices || [], defaultVoiceId: res.default_voice_id || null });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [provider, withAccount]);

  const offered = list.voices.some((v) => v.id === chosen);
  const voiceId = offered ? chosen : list.defaultVoiceId;

  const setVoiceId = useCallback((id) => {
    setChosen(id);
    try {
      localStorage.setItem(VOICE_KEY, id);
    } catch {
      // private mode: remember for this visit only
    }
  }, []);

  return { voices: list.voices, voiceId, setVoiceId };
}
