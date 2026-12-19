/**
 * Transcript acceptance (AUD-4), the browser copy for the Translator's "Speech to sign".
 *
 * Conversation Mode does not use this file: there the API assesses every final transcript and
 * sends the outcome with the caption (talkmotion server/api/app/services/transcript_acceptance.py).
 * The Translator runs on the classic server, which has no such step, so the same rules run here.
 * Both copies are tested against the same cases (acceptanceVectors.json, identical in both repos).
 *
 * accepted   signed as today;
 * uncertain  shown with the words heard, "Speech unclear", signed only after a tap;
 * rejected   not a sentence ("[laughter]", "...", "♪"): nothing is signed or written down.
 *
 * Deterministic rules only. No recognition-quality threshold is set: confidence limits wait for
 * a measured evaluation (assurance Workstream E), so that soft, accented or Deaf speakers' speech
 * is never filtered by a guessed number (AUDIO-INV-07).
 *
 * Fail closed: a check that cannot run, a missing score once a limit is set, or speech that should
 * have been assessed and was not, is uncertain, never accepted (AUDIO-INV-03). Every reason is
 * about the audio or the text, never about who someone is or how they hear (AUDIO-INV-06).
 */

export const POLICY_VERSION = "aud4-4";
export const ACCEPTED = "accepted";
export const UNCERTAIN = "uncertain";
export const REJECTED = "rejected";

export const ECHO_WINDOW_MS = 30000;

/** The closed set of reasons, the same as the API's transcript_acceptance.REASONS. */
export const REASONS = Object.freeze([
  "no_words", "sound_label_only", "sound_label", "vocal_sound_only", "matches_own_speech", "low_confidence",
  "no_speech_likely", "channel_inactive", "duplicate", "confidence_missing", "no_speech_score_missing",
  "check_failed", "recogniser_phrase",
]);
/** Speech that reached the screen without an outcome, while one was required. */
export const CHECK_UNAVAILABLE = "check_unavailable";

function score(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

const SOUND_LABEL = /\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♪♫]+/gu;
const TOKEN = /[\p{L}\p{N}_']+/gu;
const WORD_CHAR = /[\p{L}\p{N}]/u;
const VOCAL_SOUNDS = [
  "u+h+m*", "u+m+", "h+m+", "m+h*m*", "mhm+", "a+h+", "o+h+", "o+o+h*", "e+r+m*", "h+u+h+",
  "(?:h+a+)+h*", "(?:h+e+){2,}h*", "a*h+a+", "u+g+h+", "s+h+", "p+s+t+", "w+h*o+a+", "a+w+",
];
const VOCAL_SOUND = new RegExp(`^(?:${VOCAL_SOUNDS.join("|")})$`, "u");

// Lines speech recognisers are known to print over silence, music or noise, learnt from video
// subtitles. Held as unclear (shown, never signed on their own), not rejected: someone may really
// say one. Ordinary short phrases such as "Thank you." are NOT here: people say them constantly.
const RECOGNISER_PHRASES = [
  ["thanks", "for", "watching"], ["thank", "you", "for", "watching"], ["subtitles", "by"],
  ["captions", "by"], ["transcribed", "by"], ["amara", "org"], ["please", "subscribe"],
  ["like", "and", "subscribe"], ["see", "you", "in", "the", "next", "video"],
];
// Lines that are a recogniser's output over silence only when they are the WHOLE transcript
// (R-7, aud4-4): Whisper-family recognisers print a lone "you". In a sentence it is an ordinary word.
const RECOGNISER_WHOLE_LINES = [["you"]];

export function tokens(text) {
  return (String(text || "").toLowerCase().match(TOKEN) || [])
    .map((t) => t.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

export function hasWords(text) {
  return typeof text === "string" && WORD_CHAR.test(text);
}

function containsRun(longer, shorter) {
  const n = shorter.length;
  if (n === 0 || n > longer.length) return false;
  for (let i = 0; i + n <= longer.length; i += 1) {
    let same = true;
    for (let j = 0; j < n; j += 1) {
      if (longer[i + j] !== shorter[j]) {
        same = false;
        break;
      }
    }
    if (same) return true;
  }
  return false;
}

/**
 * @param {string} text  one final transcript
 * @param {object} options
 *   recentSpeech: token lists of what TalkMotion said aloud in the last ECHO_WINDOW_MS;
 *   min_confidence / max_no_speech_prob: measured limits (none is set yet);
 *   confidence / no_speech_prob: what the recogniser gave, if anything
 * @returns {{outcome: string, reasons: string[]}}
 */
export function assessTranscript(
  text,
  { recentSpeech = [], channelActive = true, confidence, min_confidence: minConfidence, no_speech_prob: noSpeech, max_no_speech_prob: maxNoSpeech } = {}
) {
  if (!channelActive) return { outcome: REJECTED, reasons: ["channel_inactive"] };
  const value = String(text || "");
  const labels = value.match(SOUND_LABEL) || [];
  const remainder = value.replace(SOUND_LABEL, " ");
  if (labels.length && !hasWords(remainder)) return { outcome: REJECTED, reasons: ["sound_label_only"] };
  if (!hasWords(value)) return { outcome: REJECTED, reasons: ["no_words"] };

  const reasons = [];
  if (labels.length) reasons.push("sound_label");
  const words = tokens(remainder);
  if (words.length && words.every((w) => VOCAL_SOUND.test(w))) reasons.push("vocal_sound_only");
  if (
    words.length &&
    (RECOGNISER_PHRASES.some((phrase) => containsRun(words, phrase)) ||
      RECOGNISER_WHOLE_LINES.some((line) => line.length === words.length && line.every((w, i) => w === words[i])))
  ) {
    reasons.push("recogniser_phrase");
  }
  if (words.length && recentSpeech.some((said) => containsRun(said, words) || (said.length >= 2 && containsRun(words, said)))) {
    reasons.push("matches_own_speech");
  }
  // A measured limit, once set, is never bypassed by a missing or unusable value.
  if (minConfidence != null) {
    const value = score(confidence);
    if (value == null) reasons.push("confidence_missing");
    else if (value < minConfidence) reasons.push("low_confidence");
  }
  if (maxNoSpeech != null) {
    const value = score(noSpeech);
    if (value == null) reasons.push("no_speech_score_missing");
    else if (value > maxNoSpeech) reasons.push("no_speech_likely");
  }
  return { outcome: reasons.length ? UNCERTAIN : ACCEPTED, reasons };
}

/** assessTranscript, failing closed: if the check itself fails, the words are uncertain. */
export function assessSafely(text, options) {
  try {
    return assessTranscript(text, options);
  } catch {
    return { outcome: UNCERTAIN, reasons: ["check_failed"] };
  }
}

/**
 * The outcome of a conversation caption. Typed text is not speech-assessed. With `required`
 * (audio_intent on), speech without an outcome or with an unknown one counts as uncertain: an
 * old server, a lost field or an error never lets words be signed or answered on their own.
 */
export function captionOutcome(utterance, { required = false } = {}) {
  const outcome = utterance?.acceptance?.outcome;
  if (!required || utterance?.source !== "speech") return outcome || ACCEPTED;
  return [ACCEPTED, UNCERTAIN, REJECTED].includes(outcome) ? outcome : UNCERTAIN;
}

/** Is a conversation caption accepted speech (or not speech-assessed at all)? */
export function isAccepted(utterance, options) {
  return captionOutcome(utterance, options) === ACCEPTED;
}

/** Is a conversation caption speech marked unclear, or speech that should have been assessed? */
export function isUncertain(utterance, options) {
  return captionOutcome(utterance, options) === UNCERTAIN;
}

/** The reasons to show for an unclear caption. */
export function uncertainReasons(utterance) {
  const reasons = utterance?.acceptance?.reasons;
  return Array.isArray(reasons) && reasons.length ? reasons : [CHECK_UNAVAILABLE];
}

/** One plain sentence for why a caption was marked unclear. */
export function uncertainWhy(reasons = [], t = (key, fallback) => fallback) {
  if (reasons.includes("check_failed") || reasons.includes(CHECK_UNAVAILABLE)) {
    return t("audio.whyCheckFailed", "The check on these words could not run.");
  }
  if (reasons.includes("confidence_missing") || reasons.includes("no_speech_score_missing")) {
    return t("audio.whyNoScore", "The speech recognition did not say how sure it was.");
  }
  if (reasons.includes("matches_own_speech")) {
    return t("audio.whyOwnSpeech", "These may be this device's own spoken words, heard by the microphone.");
  }
  if (reasons.includes("vocal_sound_only")) return t("audio.whyVocal", "This may be a sound rather than words.");
  if (reasons.includes("recogniser_phrase")) {
    return t("audio.whyRecogniserPhrase", "Speech recognition often writes these words when no one is speaking.");
  }
  if (reasons.includes("sound_label")) return t("audio.whySoundLabel", "A sound was heard along with these words.");
  return t("audio.whyUnclear", "The speech recognition was not sure of these words.");
}

// Sign-language glosses write some English words differently. Only these are treated as the same
// word; anything else in a gloss must come from the words heard.
const GLOSS_SAME = {
  me: ["i", "me", "my", "mine", "myself"],
  you: ["you", "your", "yours", "yourself"],
  he: ["he", "him", "his"],
  she: ["she", "her", "hers"],
  we: ["we", "us", "our", "ours"],
  they: ["they", "them", "their", "theirs"],
  not: ["not", "no", "don't", "doesn't", "didn't", "isn't", "aren't", "can't", "won't", "never"],
  finish: ["finished", "done", "already"],
  will: ["will", "going", "gonna", "'ll"],
};

function traceable(word, heard) {
  if (heard.includes(word)) return true;
  if (GLOSS_SAME[word]?.some((w) => heard.includes(w))) return true;
  // The same word with another ending: GO for "going", HELP for "helped", PHARMACY for "pharmacies".
  return heard.some((h) => (word.length >= 2 && h.length >= 3 && h.startsWith(word)) || (h.length >= 3 && word.startsWith(h)));
}

/**
 * The gloss (sign order) the language model wrote for a sentence may only use words that were
 * heard (AUDIO-INV-08). If it added any other word, the avatar signs the heard words as they are
 * instead, so it never signs something nobody said.
 *
 * @returns {{ gloss: string[], rewritten: boolean }} rewritten: the model's gloss was used
 */
export function traceGloss(gloss, text) {
  const heard = tokens(text);
  const fallback = heard;
  if (!Array.isArray(gloss) || !gloss.length) return { gloss: fallback, rewritten: false };
  const words = gloss.flatMap((g) => tokens(String(g).replace(/^fs-/i, "")));
  if (words.length && words.every((w) => traceable(w, heard))) return { gloss, rewritten: true };
  return { gloss: fallback, rewritten: false };
}
