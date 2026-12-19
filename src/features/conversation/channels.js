/**
 * Communication channels on this device (AUD-3, flag audio_intent).
 *
 * How this device listens is the person's choice, made once and kept on the device. It is never
 * inferred from who they are or how they hear:
 *
 * - turns         turn by turn, the default (D-27): pause listening while this person signs to
 *                 the camera, resume when the sign tray closes (every mode also pauses while
 *                 this device speaks);
 * - together      listen while signing too (simultaneous signing and speaking allowed);
 * - signing_only  this device does not listen at all, unless the person turns listening on
 *                 for this conversation ("Listen anyway").
 *
 * A saved choice always wins over the default. Changing the mode never turns a microphone on.
 * The microphone starts only from the person's own tap (D-27).
 *
 * micState() is the single answer to "is this microphone recognising speech right now, and if
 * not, why", used for capture, for what the screen says, and for what the server is told
 * (AUDIO-INV-01, AUDIO-INV-05).
 */

export const LISTEN_MODES = ["turns", "together", "signing_only"];
export const LISTEN_MODE_KEY = "tm_conv_listen_mode";
export const DEFAULT_LISTEN_MODE = "turns";

export function readListenMode() {
  try {
    const value = localStorage.getItem(LISTEN_MODE_KEY);
    return LISTEN_MODES.includes(value) ? value : DEFAULT_LISTEN_MODE;
  } catch {
    return DEFAULT_LISTEN_MODE;
  }
}

export function saveListenMode(mode) {
  if (!LISTEN_MODES.includes(mode)) return;
  try {
    localStorage.setItem(LISTEN_MODE_KEY, mode);
  } catch {
    // remembered for this visit only
  }
}

/**
 * @param {object} s
 * @param {boolean} s.available  this device can recognise speech at all
 * @param {boolean} s.wanted     the Listen switch is on
 * @param {string}  s.mode       one of LISTEN_MODES
 * @param {boolean} s.listenAnyway  signing only, but the person turned listening on for now
 * @param {boolean} s.signing    the sign tray (camera) is open
 * @param {boolean} s.selfSpeaking  this device is saying something aloud, or just finished
 * @param {boolean} s.blocked    the browser refused the microphone
 * @param {boolean} s.ended
 * @param {boolean} [s.failed]     for the screen only: speech recognition reported an error and
 *                                 is retrying, so nothing is being recognised
 * @param {boolean} [s.connected]  for the screen only: false while the conversation connection
 *                                 is down, when anything heard is dropped, not sent later
 * @returns {{state: "listening"|"paused"|"off", reason: string|null}}
 *   reason: user | signing_only | signing | self_speech | blocked | unavailable | ended |
 *           failed | connection
 *
 * failed and connected are not passed for capture: they describe what happens to the sound,
 * they never start or stop the microphone themselves.
 */
export function micState({ available, wanted, mode, listenAnyway, signing, selfSpeaking, blocked, ended, failed = false, connected = true }) {
  if (ended) return { state: "off", reason: "ended" };
  if (!available) return { state: "off", reason: "unavailable" };
  if (mode === "signing_only" && !listenAnyway) return { state: "off", reason: "signing_only" };
  if (!wanted) return { state: "off", reason: "user" };
  if (blocked) return { state: "off", reason: "blocked" };
  if (failed) return { state: "off", reason: "failed" };
  if (!connected) return { state: "paused", reason: "connection" };
  if (selfSpeaking) return { state: "paused", reason: "self_speech" };
  if (mode === "turns" && signing) return { state: "paused", reason: "signing" };
  return { state: "listening", reason: null };
}

/** What the server is told (listening.state): only reasons it knows. */
export function serverListeningState(mic) {
  const reasons = new Set(["self_speech", "signing", "signing_only", "user"]);
  return { state: mic.state, ...(reasons.has(mic.reason) ? { reason: mic.reason } : {}) };
}

/** The microphone's state in words, for this device. */
export function micText(mic, t = (key, fallback) => fallback) {
  if (mic.state === "listening") return t("audio.micListening", "Listening");
  if (mic.reason === "self_speech") return t("audio.micPausedSelf", "Paused while this device speaks");
  if (mic.reason === "signing") return t("audio.micPausedSigning", "Paused while you sign");
  if (mic.reason === "signing_only") return t("audio.micSigningOnly", "Off: signing only");
  if (mic.reason === "blocked") return t("audio.micBlocked", "Blocked by the browser");
  if (mic.reason === "failed") return t("audio.micFailedShort", "Not working, trying again");
  if (mic.reason === "connection") return t("audio.micPausedConnection", "Paused: no connection");
  if (mic.reason === "unavailable") return t("audio.micUnavailable", "Not available here");
  return t("audio.micOff", "Off");
}

/**
 * R-3: the microphone itself, apart from what happens to its sound. micText() says what is done
 * with the sound; this says when the microphone is still on although nothing is recognised or
 * sent: server recognition keeps the track open while this device speaks (#72) and while the
 * connection is down; the browser's recogniser keeps running while the connection is down and
 * while it is retrying. null when micText() already says it all.
 *
 * @param {{state: string, reason: string|null}} mic  micState() for the screen
 * @param {{hardwareOn: boolean, recogniser: "server"|"browser"}} hw
 *   hardwareOn: the microphone track is live (server) or the browser's recogniser is running
 */
export function micHardwareNote(mic, { hardwareOn, recogniser }, t = (key, fallback) => fallback, { long = false } = {}) {
  if (mic.state === "listening") return hardwareOn ? null : t("audio.micStarting", "starting");
  if (!hardwareOn || mic.reason === "blocked" || mic.reason === "unavailable") return null;
  if (recogniser === "browser") {
    return long
      ? t(
          "audio.micStillOnBrowserLong",
          "The microphone is still on, and the browser's speech recognition (in some browsers, on the browser maker's servers) still hears sound, but no words are sent to the conversation."
        )
      : t("audio.micStillOnBrowser", "Mic still on, words not sent");
  }
  return long
    ? t("audio.micStillOnServerLong", "The microphone is still on, but no sound is sent.")
    : t("audio.micStillOnServer", "Mic still on, sound not sent");
}

/** Another device's microphone, from its listening.state message. */
export function otherMicText(entry, t = (key, fallback) => fallback) {
  if (!entry) return null;
  if (entry.state === "listening") return t("audio.otherListening", "listening");
  if (entry.reason === "signing") return t("audio.otherPausedSigning", "paused while they sign");
  if (entry.reason === "self_speech") return t("audio.otherPausedSelf", "paused while it speaks");
  if (entry.reason === "signing_only") return t("audio.otherSigningOnly", "off (signing only)");
  return entry.state === "paused" ? t("audio.otherPaused", "paused") : t("audio.otherOff", "off");
}
