import React, { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Segmented, Select, Tag } from "antd";
import { MdMic, MdMicOff, MdPerson, MdVideocam } from "react-icons/md";
import { useTranslation } from "react-i18next";
import { useSelector } from "react-redux";
import { hasRpc, rpc, rpcErrorMessage, rpcIsReady, rpcReady, sessionToken } from "../../api/rpc";
import { useFlag } from "../../hooks/useFlag";
import { ECHO_WINDOW_MS, REJECTED, UNCERTAIN, assessSafely, tokens, traceGloss } from "../audio/acceptance";
import SoundNotice from "../audio/SoundNotice";
import UnclearReview from "../audio/UnclearReview";
import useSpeechInput from "./useSpeechInput";
import useSignVideoQueue from "./useSignVideoQueue";
import useAvatarQueue from "./useAvatarQueue";
import { buildPlaylist } from "./playlist";
import { fetchPoses, fetchSharedPoses } from "./avatarPoses";
import { loadPoseBook } from "../videoSubtitles/viewer/avatarPoseBook";
import SignVideoPlayer from "./SignVideoPlayer";
import AvatarReport from "../signDictionary/AvatarReport";
import AvatarPlayer from "./AvatarPlayer";
import { applySignSet, isExperimentalSet, prepareSignSet, useSignSet } from "./avatar/signSets";
import { PlainLanguage } from "../../components/ui/PlainLanguage";
import { readPref, writePref } from "./prefs";

/** How long a sentence waits for the server's function list before the page offers Try again. */
export const SIGN_VIDEOS_READY_MS = 15000;

/**
 * The server call for a model's sign videos. translateWordsToSignVideos sends the session, so a
 * signed-in person also gets their own, trained or bought private models; the older
 * translateWordsToGestures serves public models only (TM-F-010). Old servers have only the older one.
 *
 * Which call the server has is known only once its function list has loaded. On a fresh page or
 * after a reconnect that list is not there yet, and choosing then would pick the public-only call
 * and refuse a private model the person may use (WB-1). So this waits for the list first, for at
 * most `timeoutMs`; `onWaiting` is told when it has to wait, so the page can say "Connecting".
 * If the server does not come, it rejects (not_connected) and the page offers Try again; it never
 * falls back on a guess. The older call is chosen only when the loaded list lacks the new one,
 * and the server checks access on both calls, so the fallback cannot widen what anyone can use.
 */
export async function signVideosCall(
  model,
  gloss,
  language,
  { has = hasRpc, token = sessionToken, ready = rpcReady, isReady = rpcIsReady, onWaiting, timeoutMs = SIGN_VIDEOS_READY_MS } = {}
) {
  if (!isReady()) {
    onWaiting?.();
    await ready(timeoutMs);
  }
  if (has("translateWordsToSignVideos")) return ["translateWordsToSignVideos", [token(), model, gloss, language]];
  return ["translateWordsToGestures", [model, gloss, language]];
}

/** Errors where trying again can help: the server was not reachable or did not answer. */
export function isConnectionError(err) {
  return ["not_connected", "disconnected", "timeout"].includes(err?.code);
}

/** English -> ASL gloss (LLM on the server); a plain word split when that isn't available. */
export async function toGloss(text) {
  const fallback = String(text).toLowerCase().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, "")).filter(Boolean);
  if (!hasRpc("englishToGloss")) return fallback;
  try {
    const res = await rpc("englishToGloss", [sessionToken(), text], { raw: true, timeoutMs: 20000 });
    return Array.isArray(res?.gloss) && res.gloss.length ? res.gloss : fallback;
  } catch {
    return fallback;
  }
}

function StatusLine({ input, translating, connecting, playing }) {
  const { t } = useTranslation();
  let text = t("translator.voiceIdle", "Press Speak and talk. Your words are signed here.");
  let color;
  if (input.status === "starting") text = t("translator.voiceStarting", "Starting the microphone…");
  else if (input.status === "paused") {
    text = t("translator.voicePaused", "Paused while your signed sentence is spoken aloud.");
    color = "default";
  } else if (input.transcribing) {
    text = t("translator.voiceTranscribing", "Recognizing what you said…");
    color = "processing";
  } else if (connecting) {
    text = t("translator.voiceConnecting", "Connecting to the server…");
    color = "processing";
  } else if (translating) {
    text = t("translator.voiceTranslating", "Translating to signs…");
    color = "processing";
  } else if (input.status === "listening") {
    text = playing ? t("translator.voiceListeningPlaying", "Listening (signs are playing)…") : t("translator.voiceListening", "Listening…");
    color = "red";
  }
  return (
    <div className="tm-tr-status" role="status" aria-live="polite">
      {color ? <Tag color={color}>{text}</Tag> : <span className="tm-tr-muted">{text}</span>}
    </div>
  );
}

StatusLine.propTypes = { input: PropTypes.object, translating: PropTypes.bool, connecting: PropTypes.bool, playing: PropTypes.bool };

/** Shown when the page has been listening but has heard no voice: usually the wrong microphone. */
export function MicWarning({ kind }) {
  const { t } = useTranslation();
  if (!kind) return null;
  const message =
    kind === "silent"
      ? t("translator.micSilent", "We can't hear you. No sound is coming from your microphone.")
      : t("translator.micQuiet", "We can't hear you. Your microphone is very quiet.");
  const fix =
    kind === "silent"
      ? t(
          "translator.micSilentFix",
          "It may be the wrong microphone, such as a virtual or streaming one. Click the icon to the left of the web address to choose another, then press Speak again."
        )
      : t("translator.micQuietFix", "Speak closer to the microphone, or click the icon to the left of the web address to choose another one.");
  return <Alert type="warning" showIcon className="tm-tr-alert" message={message} description={fix} />;
}

MicWarning.propTypes = { kind: PropTypes.oneOf(["silent", "quiet"]) };

/**
 * Speech -> sign: the microphone, what was heard, and the signs (recorded videos or the avatar).
 * `suspended` pauses the microphone while the page's text-to-speech is talking.
 * `sharedAvatar` (the page without the model catalogue): the avatar uses its own signs, the ones that
 * sign videos' captions, so it works with no model at all; recorded videos still need the model.
 */
export default function SpeechToSignPanel({ modelId, sharedAvatar = false, languages, onTranscript, suspended }) {
  const { t } = useTranslation();
  const [language, setLanguageState] = useState(() => readPref("language", "en-US"));
  const [chosenMode, setModeState] = useState(() => (readPref("playback", "video") === "avatar" ? "avatar" : "video"));
  // Without a model there are no recorded videos to show, but the shared avatar can still sign.
  const videoPossible = Boolean(modelId) || !sharedAvatar;
  const mode = videoPossible ? chosenMode : "avatar";
  const canPlay = Boolean(modelId) || sharedAvatar;
  const [heard, setHeard] = useState(null); // { text, gloss }
  const [translating, setTranslating] = useState(0);
  const [missing, setMissing] = useState([]);
  const [playbackError, setPlaybackError] = useState(null); // { message, retry }
  const [connecting, setConnecting] = useState(false);
  const lastGlossRef = useRef(null);
  const lastPosesRef = useRef([]);
  const playGenerationRef = useRef(0);
  // AUD-4 (flag audio_intent): every finished sentence is checked before anything is signed.
  const audioIntent = useFlag("audio_intent");
  const [unclear, setUnclear] = useState(null); // { text, reasons } waiting for the person
  const [soundEvent, setSoundEvent] = useState(null); // { seq } the last sound that was not words
  // What this page said aloud lately (signed sentences spoken by the Translator), so the
  // microphone hearing it is not taken for new speech.
  const entries = useSelector((state) => state.conversation?.entries || []);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  const queue = useSignVideoQueue();
  const avatar = useAvatarQueue();
  const [signSet, setSignSet] = useSignSet();
  const signSetRef = useRef(signSet);
  signSetRef.current = signSet;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const modelIdRef = useRef(modelId);
  modelIdRef.current = modelId;

  // The avatar's signs are one download (a few MB, kept by the browser): start it before the first sentence.
  useEffect(() => {
    if (sharedAvatar && mode === "avatar") loadPoseBook();
  }, [sharedAvatar, mode]);

  // Keep the language valid for this server.
  useEffect(() => {
    if (languages?.length && !languages.includes(language)) setLanguageState(languages[0]);
  }, [languages, language]);

  const stopPlayback = useCallback(() => {
    playGenerationRef.current += 1;
    queue.stop();
    avatar.stop();
  }, [queue, avatar]);

  // A different vocabulary: stop what's playing.
  useEffect(() => {
    stopPlayback();
    setMissing([]);
  }, [modelId]);

  const playGloss = useCallback(
    async (gloss) => {
      const model = modelIdRef.current;
      if (!gloss.length) return;
      lastGlossRef.current = gloss;
      const generation = playGenerationRef.current;
      const cancelled = () => generation !== playGenerationRef.current;
      setPlaybackError(null);
      if (modeRef.current === "avatar") {
        if (!model && !sharedAvatar) return;
        const collected = [];
        setMissing([]);
        // An experimental sign set: its signs for this sentence are loaded first, then swapped in.
        const set = signSetRef.current;
        if (isExperimentalSet(set)) await prepareSignSet(set, gloss);
        if (cancelled()) return;
        const deliver = (serverItems, miss) => {
          const items = applySignSet(serverItems, set);
          collected.push(...items);
          avatar.enqueue(items);
          if (miss.length) setMissing((m) => [...m, ...miss]);
        };
        if (sharedAvatar) await fetchSharedPoses(gloss, deliver, cancelled);
        else await fetchPoses(model, gloss, deliver, cancelled);
        if (!cancelled()) lastPosesRef.current = collected;
        return;
      }
      if (!model) return;
      let call;
      try {
        call = await signVideosCall(model, gloss, language, { onWaiting: () => setConnecting(true) });
      } finally {
        setConnecting(false);
      }
      if (cancelled()) return;
      const res = await rpc(...call);
      if (cancelled()) return;
      const [dictionary, playlist] = Array.isArray(res) ? res : [{}, []];
      const built = buildPlaylist(dictionary, playlist, Date.now());
      setMissing(built.missing);
      queue.enqueue(built.items);
    },
    [avatar, language, queue, sharedAvatar]
  );

  // Plays a sentence's signs; a failure becomes a message, with Try again when the server was
  // only out of reach.
  const playSafely = useCallback(
    async (gloss) => {
      setTranslating((n) => n + 1);
      try {
        await playGloss(gloss);
      } catch (err) {
        setPlaybackError({
          message: isConnectionError(err)
            ? t("translator.serverUnreachable", "We couldn't reach the server, so these signs didn't play. Check your connection and try again.")
            : rpcErrorMessage(err, t("translator.playbackError", "Those words couldn't be turned into signs.")),
          retry: isConnectionError(err),
        });
      } finally {
        setTranslating((n) => Math.max(0, n - 1));
      }
    },
    [playGloss, t]
  );

  const retryPlayback = () => {
    setPlaybackError(null);
    if (lastGlossRef.current) playSafely(lastGlossRef.current);
  };

  const signText = useCallback(
    async (text, how = null, heardText = null) => {
      const gloss = await (async () => {
        setTranslating((n) => n + 1);
        try {
          if (!how) return await toGloss(text);
          // With audio_intent, the model's gloss is used only if every word in it was heard. If
          // the language layer or the check fails, the words themselves are signed as they are:
          // an error never adds a word nobody said.
          try {
            return traceGloss(await toGloss(text), text).gloss;
          } catch {
            return tokens(text);
          }
        } finally {
          setTranslating((n) => Math.max(0, n - 1));
        }
      })();
      setHeard({ text, gloss, how, heardText });
      onTranscript?.(text);
      await playSafely(gloss);
    },
    [onTranscript, playSafely]
  );

  const handleFinal = useCallback(
    async (text) => {
      if (!audioIntent) {
        await signText(text);
        return;
      }
      const now = Date.now();
      const recentSpeech = entriesRef.current
        .filter((e) => e.source === "sign" && now - e.time < ECHO_WINDOW_MS)
        .map((e) => tokens(e.text));
      // A check that cannot run withholds (fail closed): assessSafely says "uncertain".
      const verdict = assessSafely(text, { recentSpeech });
      if (verdict.outcome === REJECTED) {
        // Not words: nothing is signed or written down (AUDIO-INV-02).
        setSoundEvent((e) => ({ seq: (e?.seq || 0) + 1 }));
        return;
      }
      if (verdict.outcome === UNCERTAIN) {
        // Shown with the words heard; signed only if the person chooses (AUDIO-INV-03).
        setUnclear({ text, reasons: verdict.reasons });
        return;
      }
      setUnclear(null);
      await signText(text, "heard");
    },
    [audioIntent, signText]
  );

  const signUnclear = (text, how) => {
    const heardText = unclear?.text ?? null;
    setUnclear(null);
    signText(text, how, how === "corrected" ? heardText : null);
  };

  const input = useSpeechInput({ language, onFinal: handleFinal, suspended });

  const setLanguage = (lang) => {
    setLanguageState(lang);
    writePref("language", lang);
  };
  const setMode = (m) => {
    stopPlayback();
    setModeState(m);
    writePref("playback", m);
  };

  const replayAvatar = () => {
    avatar.stop();
    avatar.enqueue(lastPosesRef.current);
  };

  const playing = mode === "avatar" ? avatar.playing : queue.playing;
  const placeholder = canPlay
    ? t("translator.signsPlaceholder", "Signs for what you say play here.")
    : t("translator.chooseModelFirst", "Choose a model above first.");

  return (
    <section className="tm-tr-panel" aria-labelledby="tm-tr-voice-title">
      <header className="tm-tr-panel-head">
        <div>
          <h2 id="tm-tr-voice-title">{t("translator.voiceTitle", "Speech to sign")}</h2>
          <p className="tm-tr-muted">{t("translator.voiceSubtitle", "Talk; what you say is shown in sign.")}</p>
        </div>
        {videoPossible && (
          <Segmented
            size="small"
            value={mode}
            onChange={setMode}
            options={[
              { label: t("translator.modeVideo", "Video"), value: "video", icon: <MdVideocam aria-hidden /> },
              { label: t("translator.modeAvatar", "Avatar"), value: "avatar", icon: <MdPerson aria-hidden /> },
            ]}
            aria-label={t("translator.modeAria", "Show signs as recorded videos or as the avatar")}
          />
        )}
      </header>

      {mode === "avatar" ? (
        <>
          {/* the same words as in a conversation: generated signing always says so (TM-SIGN-007) */}
          <p className="tm-tr-muted">{t("conversation.avatarLabel", "Avatar signing: computer-made, may contain mistakes.")}</p>
          <AvatarPlayer
            avatar={avatar}
            onReplay={replayAvatar}
            canReplay={lastPosesRef.current.length > 0}
            placeholder={placeholder}
            signSet={signSet}
            onSignSet={setSignSet}
          />
          <AvatarReport />
        </>
      ) : (
        <SignVideoPlayer queue={queue} placeholder={placeholder} />
      )}

      {missing.length > 0 && (
        <p className="tm-tr-muted" role="status">
          {t("translator.missingSigns", "No sign for: {{words}}", { words: missing.join(", ") })}
        </p>
      )}

      <div className="tm-tr-row">
        {input.listening ? (
          <Button danger onClick={input.stop} icon={<MdMicOff aria-hidden />} aria-pressed>
            {t("translator.stopListening", "Stop")}
          </Button>
        ) : (
          <Button type="primary" onClick={input.start} disabled={!canPlay || !input.supported} icon={<MdMic aria-hidden />} aria-pressed={false}>
            {t("translator.speak", "Speak")}
          </Button>
        )}
        {languages?.length > 1 && (
          <label className="tm-tr-field">
            <span>{t("translator.language", "Language")}</span>
            <Select
              size="small"
              value={language}
              onChange={setLanguage}
              options={languages.map((l) => ({ value: l, label: l }))}
              aria-label={t("translator.language", "Language")}
            />
          </label>
        )}
        {input.engine && (
          <Tag bordered={false}>
            {input.engine === "whisper" ? t("translator.engineServer", "Server recognition") : t("translator.engineBrowser", "Browser recognition")}
          </Tag>
        )}
      </div>

      <StatusLine input={input} translating={translating > 0} connecting={connecting} playing={playing} />
      <MicWarning kind={input.micWarning} />
      {audioIntent && <SoundNotice event={soundEvent} />}
      {audioIntent && unclear && (
        <UnclearReview text={unclear.text} reasons={unclear.reasons} onSign={signUnclear} onDiscard={() => setUnclear(null)} />
      )}

      {!input.supported && (
        <Alert
          type="info"
          showIcon
          className="tm-tr-alert"
          message={t("translator.noSpeechInput", "This browser can't listen. Use Chrome, Edge or Safari to speak to the translator.")}
        />
      )}
      {input.error && (
        <Alert
          type="error"
          showIcon
          closable
          onClose={input.dismissError}
          className="tm-tr-alert"
          message={input.error}
          action={
            <Button size="small" onClick={input.start}>
              {t("translator.tryAgain", "Try again")}
            </Button>
          }
        />
      )}
      {input.notice && <Alert type="info" showIcon closable onClose={input.dismissNotice} className="tm-tr-alert" message={input.notice} />}
      {playbackError && (
        <Alert
          type="warning"
          showIcon
          closable
          onClose={() => setPlaybackError(null)}
          className="tm-tr-alert"
          message={playbackError.message}
          action={
            playbackError.retry ? (
              <Button size="small" onClick={retryPlayback}>
                {t("translator.tryAgain", "Try again")}
              </Button>
            ) : undefined
          }
        />
      )}

      <div className="tm-tr-output" aria-live="polite">
        {input.interim && <p className="tm-tr-interim">{input.interim}</p>}
        {heard ? (
          <>
            <p className="tm-tr-output-label">
              {heard.how === "corrected"
                ? `${t("audio.yourCorrection", "Your correction")} (${t("audio.heard", "heard")}: “${heard.heardText}”)`
                : heard.how === "confirmed"
                  ? t("audio.youChoseToSign", "Marked unclear; you chose to sign it")
                  : t("translator.youSaid", "You said")}
            </p>
            <p className="tm-tr-output-text">{heard.text}</p>
            <p className="tm-tr-muted">
              {t("translator.signs", "Signs")}: {heard.gloss.join(" ")}
            </p>
            <PlainLanguage text={heard.text} />
          </>
        ) : (
          !input.interim && <p className="tm-tr-muted">{t("translator.heardEmpty", "What you say appears here.")}</p>
        )}
      </div>
    </section>
  );
}

SpeechToSignPanel.propTypes = {
  modelId: PropTypes.string,
  sharedAvatar: PropTypes.bool,
  languages: PropTypes.arrayOf(PropTypes.string),
  onTranscript: PropTypes.func,
  suspended: PropTypes.bool,
};
