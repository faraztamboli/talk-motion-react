import React, { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Alert } from "antd";
import { useTranslation } from "react-i18next";
import AvatarPlayer from "../../translator/AvatarPlayer";
import useAvatarQueue from "../../translator/useAvatarQueue";
import { fetchSharedPoses } from "../../translator/avatarPoses";
import { toGloss } from "../../translator/SpeechToSignPanel";
import { DEFAULT_SIGN_SET, applySignSet, isExperimentalSet, prepareSignSet, useSignSet } from "../../translator/avatar/signSets";
import { loadPoseBook } from "../../videoSubtitles/viewer/avatarPoseBook";
import { traceGloss } from "../../audio/acceptance";
import "../../translator/translator.css";

/** When the avatar falls this many sentences behind, the oldest waiting ones are skipped. */
export const MAX_WAITING = 2;

/**
 * The words as they were said, one by one, lower-cased. Worked out on this phone: nothing is sent
 * anywhere to get them. What the avatar signs in a private conversation (PRIV-1).
 */
export function wordsAsSaid(text) {
  return String(text ?? "")
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, ""))
    .filter(Boolean);
}

/**
 * Turns one sentence into avatar movements: English -> sign order (the server's englishToGloss,
 * or the words as they are), then the avatar's own signs (fingerspelling words it has no sign for).
 *
 * privateMode (PRIV-1): englishToGloss passes the sentence to an outside language model, which a
 * private conversation promises not to use (the API removes its own outside-AI features there for
 * the same reason). So the sentence is never sent to it: the avatar signs the words as they were
 * said, looked up in TalkMotion's own signs (the pose file, or the classic server's getAvatarPoses).
 * There is no fallback: if that lookup fails, nothing is signed (D-28, option B, owner 2026-12-19).
 *
 * R4-1: the classic server writes every reply to its log (kept for weeks), so in a private
 * conversation the words do not go to it either: only the pose file already on this device is used
 * (localOnly), and the experimental sign sets, which fetch one file per word by name, are not used.
 */
export async function sentenceMoves(
  text,
  signSet,
  { gloss = toGloss, poses = fetchSharedPoses, traced = false, privateMode = false } = {}
) {
  // traced (audio_intent): the model's gloss is used only if every word in it was heard.
  // privateMode (PRIV-1): the model is never asked; the words as said are already all heard.
  const words = privateMode ? wordsAsSaid(text) : traced ? traceGloss(await gloss(text), text).gloss : await gloss(text);
  const set = privateMode ? DEFAULT_SIGN_SET : signSet;
  if (isExperimentalSet(set)) await prepareSignSet(set, words);
  const items = [];
  await poses(words, (found) => items.push(...applySignSet(found, set)), undefined, privateMode ? { localOnly: true } : undefined);
  return items;
}

/**
 * The other person's words, signed by the avatar as each sentence is finished. Only sentences that
 * arrive while it is shown are signed (not the history). Computer-made: labelled so, never called a
 * signer.
 *
 * sentences: [{ id, text }] the other person's finished sentences, oldest first.
 *   With the audio_intent flag (AUD-4) each also has `how`: "heard" (speech accepted as words),
 *   "message" (typed, chosen from phrases or signed: not heard), "confirmed" (marked unclear, the
 *   reader chose to sign it) or "corrected" (signed as the reader corrected it), and `key`, so a
 *   corrected sentence is signed again. The avatar then says which
 *   words it is signing and where they came from (AUDIO-INV-08).
 */
export default function TheirWordsInSign({ sentences, moves = sentenceMoves, privateMode = false }) {
  const { t } = useTranslation();
  // Read when each sentence is signed, so a conversation found to be private stops at once.
  const privateRef = useRef(privateMode);
  privateRef.current = privateMode;
  const avatar = useAvatarQueue();
  const [signSet, setSignSet] = useSignSet();
  const signSetRef = useRef(signSet);
  signSetRef.current = signSet;
  // Sentences already there when the avatar was turned on are not signed.
  const seenRef = useRef(null);
  const keyOf = (s) => s.key ?? s.id;
  if (seenRef.current === null) seenRef.current = new Set(sentences.map(keyOf));
  const [nowSigning, setNowSigning] = useState(null);
  const waitingRef = useRef([]);
  const busyRef = useRef(false);
  const lastRef = useRef([]);
  const [failed, setFailed] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    loadPoseBook(); // the avatar's signs, downloaded once, before the first sentence
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const fresh = sentences.filter((s) => s.text && !seenRef.current.has(keyOf(s)));
    if (!fresh.length) return;
    fresh.forEach((s) => seenRef.current.add(keyOf(s)));
    waitingRef.current.push(...fresh);
    if (waitingRef.current.length > MAX_WAITING) waitingRef.current = waitingRef.current.slice(-MAX_WAITING);
    if (busyRef.current) return;
    busyRef.current = true;
    (async () => {
      while (waitingRef.current.length && mountedRef.current) {
        const next = waitingRef.current.shift();
        try {
          const opts = { ...(next.how ? { traced: true } : {}), ...(privateRef.current ? { privateMode: true } : {}) };
          const items = await moves(next.text, signSetRef.current, Object.keys(opts).length ? opts : undefined);
          if (!mountedRef.current) break;
          setFailed(false);
          if (next.how) setNowSigning({ text: next.text, how: next.how, id: next.id });
          lastRef.current = items;
          avatar.enqueue(items);
        } catch {
          if (mountedRef.current) setFailed(true);
        }
      }
      busyRef.current = false;
    })();
  }, [sentences, avatar, moves]);

  const replay = () => {
    avatar.stop();
    avatar.enqueue(lastRef.current);
  };

  return (
    <section className="conv-avatar" aria-label={t("conversation.avatarTitle", "Their words in sign")}>
      <p className="conv-avatar-label">
        {t("conversation.avatarLabel", "Avatar signing: computer-made, may contain mistakes.")}
      </p>
      {privateMode && (
        <p className="conv-avatar-label" role="note">
          {t(
            "conversation.avatarPrivate",
            "Private mode: the avatar signs one word at a time, in English word order. That is not sign language grammar, so it can be harder to follow than a person signing. Words without a sign of their own are fingerspelled. It uses only the signs already on this device: the words are not sent to an outside AI service or to TalkMotion's sign server."
          )}
        </p>
      )}
      {nowSigning && (
        <p className="conv-avatar-source" data-utterance-id={nowSigning.id}>
          {nowSigning.how === "confirmed"
            ? t("audio.signingConfirmed", "Signing words marked unclear, because you chose to:")
            : nowSigning.how === "corrected"
              ? t("audio.signingCorrected", "Signing your correction:")
              : nowSigning.how === "message"
                ? t("audio.signingMessage", "Signing their message:")
                : t("audio.signingHeard", "Signing what was heard:")}{" "}
          “{nowSigning.text}”
        </p>
      )}
      <AvatarPlayer
        avatar={avatar}
        onReplay={replay}
        canReplay={lastRef.current.length > 0}
        placeholder={t("conversation.avatarWaiting", "When the other person finishes a sentence, the avatar signs it here.")}
        signSet={signSet}
        onSignSet={setSignSet}
        compact
      />
      {failed && (
        <Alert type="warning" showIcon message={t("conversation.avatarFailed", "The avatar couldn't sign that sentence. Read the captions.")} />
      )}
    </section>
  );
}

TheirWordsInSign.propTypes = {
  sentences: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
      text: PropTypes.string,
      how: PropTypes.oneOf(["heard", "message", "confirmed", "corrected"]),
      key: PropTypes.string,
    })
  ).isRequired,
  moves: PropTypes.func,
  privateMode: PropTypes.bool,
};
