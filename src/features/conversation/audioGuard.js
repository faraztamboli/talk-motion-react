import { useEffect, useRef, useState } from "react";

/**
 * Interim protection against TalkMotion hearing itself (AUDIO-INV-04) and against text with no
 * words becoming a "sentence" (AUDIO-INV-02, partly). Deterministic software rules only: no
 * recognition-quality threshold is set here, because none has been measured yet
 * (server/docs/deaf-first/AUDIO_INTENT_AUDIT.md).
 *
 * While this device plays TalkMotion's speech, and for SELF_SPEECH_TAIL_MS after it ends (room
 * echo and the speaker's own audio buffer), recognition on this device is paused: Web Speech is
 * stopped and microphone frames are not sent to the server. Other devices keep listening, so a
 * person speaking at the same time is still heard by their own device.
 */
export const SELF_SPEECH_TAIL_MS = 700;

/** True while `speaking`, and for `tailMs` after it turns false. */
export function useSelfSpeechGuard(speaking, tailMs = SELF_SPEECH_TAIL_MS) {
  const [muted, setMuted] = useState(Boolean(speaking));
  const timer = useRef(null);
  useEffect(() => {
    clearTimeout(timer.current);
    if (speaking) {
      setMuted(true);
    } else {
      timer.current = setTimeout(() => setMuted(false), tailMs);
    }
    return () => clearTimeout(timer.current);
  }, [speaking, tailMs]);
  return muted;
}

/** Does recognised text contain at least one letter or digit, in any script? */
export function hasWords(text) {
  return typeof text === "string" && /[\p{L}\p{N}]/u.test(text);
}
