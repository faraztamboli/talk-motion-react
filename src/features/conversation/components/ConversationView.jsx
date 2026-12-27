import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Result, Segmented, Space, Switch, Typography } from "antd";
import { notices } from "../../../components/accessibility/notices";
import { announce } from "../../../components/accessibility/announcer";
import useOnline from "../../../hooks/useOnline";
// Not loaded on demand: Show must open when the connection has just gone.
import ShowText from "../../showText/ShowText";
import { AudioMutedOutlined, AudioOutlined, ControlOutlined, DownloadOutlined, LoadingOutlined, ShareAltOutlined, StopOutlined, WarningOutlined } from "@ant-design/icons";
import { useDispatch, useSelector } from "react-redux";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import CaptionStream from "./CaptionStream";
import ComposeTray from "./ComposeTray";
import ShareCodeModal from "./ShareCodeModal";
import LessonPanel from "./LessonPanel";
import InterpreterNotice, { INTERPRETER_REQUEST_TEXT } from "./InterpreterNotice";
import { ConnectionBanner, ParticipantsBar, TurnIndicator } from "./StatusParts";
import useConversationSocket from "../hooks/useConversationSocket";
import useBrowserASR, { browserASRSupported } from "../hooks/useBrowserASR";
import useMicStream, { micStreamSupported } from "../hooks/useMicStream";
import useTTSPlayer, { pickLocalVoice } from "../hooks/useTTSPlayer";
import { hasWords, useSelfSpeechGuard } from "../audioGuard";
import { micState, readListenMode, saveListenMode, serverListeningState } from "../channels";
import { AudioBar } from "./ListeningControls";
import { useCameraLive } from "../../landmarks/cameraActivity";
import SoundNotice from "../../audio/SoundNotice";
import { isAccepted } from "../../audio/acceptance";
import useVoices from "../hooks/useVoices";
import { useFlag } from "../../../hooks/useFlag";
import usePreferences, { setPreference } from "../../preferences/store";
import PhraseBoard from "../../speakingForMe/PhraseBoard";
import useQuickPhrases, { repairPhrases } from "../../speakingForMe/useQuickPhrases";
import QuickRequests from "./QuickRequests";
import { isFromOtherPerson, useSpeakPrefs } from "../../speakingForMe/prefs";
import { dispatchEnvelope, newId } from "../protocol";
import { endConversation, fetchTranscript, listUtterances, removeParticipant, shareConversation, transcriptToText } from "../api";
import { clearGuestSession, loadGuestSession } from "../guestSession";
import GroupBar from "./GroupBar";
import UndeliveredSpeech from "./UndeliveredSpeech";
import ReplyState from "./ReplyState";
import { isUnidentifiedSpeech, markNoticeSeen, noticeSeen, seatNumbers } from "../group";
import {
  conversationOpened,
  errorCleared,
  placeRetried,
  socketChanged,
  speakingEnded,
  speakingStarted,
  suggestionsCleared,
  suggestionsReceived,
  utterancesLoaded,
} from "../state/conversationV2Slice";
import "../conversation.css";
import Suggestion from "../../destinations/Suggestion";
import useCompactLayout from "../useCompactLayout";
import ModeSwitcher, { initialWorkMode } from "./ModeSwitcher";
import { boardForPreset, forgetSituation, handsFreeAllowed, noticeEachTime, orderRequests, presetById } from "../presets";
import { clearKeptDraft, hasDraft, useDraftStore } from "../draftStore";
import { ownerOf } from "../keptWords";
import { createUndeliveredKeeper } from "../undeliveredStore";

const TEXT_SIZE_KEY = "tm_conv_text_size";
const THEIR_WORDS_KEY = "tm_conv_their_words";

function readTheirWords() {
  try {
    return localStorage.getItem(THEIR_WORDS_KEY) === "avatar" ? "avatar" : "captions";
  } catch {
    return "captions";
  }
}

// Server errors after which this device recognises speech itself for the rest of the visit.
const SERVER_ASR_FALLBACK_CODES = new Set([
  "asr_unavailable",
  "asr_stalled",
  "asr_disconnected",
  "asr_not_server_side",
]);

function readTextSize() {
  try {
    return localStorage.getItem(TEXT_SIZE_KEY) || null;
  } catch {
    return null;
  }
}

// Only downloaded when someone opens it (the sign_input flag is off by default).
const SignDraftTray = lazy(() => import("../../signInput/SignDraftTray"));
// The avatar (three.js) loads only when someone chooses to see the other person's words in sign.
const TheirWordsInSign = lazy(() => import("./TheirWordsInSign"));

// How long to wait for the language layer to turn signs into English before using the signs.
const GLOSS_TO_ENGLISH_TIMEOUT_MS = 8000;

// After the other person finishes a sentence, wait this long for another before asking for
// reply suggestions, so a run of short captions costs one request.
export const AUTO_SUGGEST_DELAY_MS = 700;

// The same words tapped twice within this time are one decision (an accidental double tap).
export const DOUBLE_TAP_MS = 1500;

/** Drafts from the sign tray, whose latency is measured. */
const SIGN_MODALITIES = new Set(["sign", "fingerspell"]);
/** draft.suggestions kinds that answer the sign tray, never the suggestion chips. */
const TRAY_DRAFT_KINDS = new Set(["gloss_to_english", "fingerspell_completion"]);

/** A draft's client-side latency, as speak.confirm / speak.reject `timings` (doc 13, M0). */
export function draftTimings(draft, now = Date.now()) {
  if (!draft || !SIGN_MODALITIES.has(draft.modality)) return undefined;
  const out = {};
  if (Number.isFinite(draft.recognizeMs)) out.recognize_ms = Math.round(draft.recognizeMs);
  if (Number.isFinite(draft.englishMs)) out.english_ms = Math.round(draft.englishMs);
  if (Number.isFinite(draft.shownAt)) out.decide_ms = Math.max(0, Math.round(now - draft.shownAt));
  return Object.keys(out).length ? out : undefined;
}

/** The draft fields speak.confirm and speak.reject carry. */
function draftFields(draft) {
  if (!draft) return {};
  return {
    draft_id: draft.draftId || undefined,
    ...(draft.modelVersion ? { model_version: draft.modelVersion } : {}),
    ...(typeof draft.confidence === "number" ? { confidence: draft.confidence } : {}),
    ...(draftTimings(draft) ? { timings: draftTimings(draft) } : {}),
  };
}

function speechLang(spoken) {
  const nav = typeof navigator !== "undefined" ? navigator.language : "";
  if (!spoken) return nav || "en-US";
  return nav && nav.toLowerCase().startsWith(spoken.toLowerCase()) ? nav : spoken;
}

/**
 * A live conversation for one participant (signed-in owner or guest who joined by code).
 *
 * @param {string} conversationId
 * @param {() => string} getToken   access token, or the guest's participant token
 * @param {boolean} guest
 * @param {{joinCode?: string, expiresAt?: string}} initialShare  show the code right away
 * @param {"captions"|"type"|"phrases"|"signs"|null} startWith  what to open with, from Home's
 *   one-tap start (WP5-5): captions open ready to listen, with a large "Start listening" button
 *   that has focus (the microphone starts only from the person's own tap: R-2, D-27), phrases
 *   open the phrase board, signs open the sign tray where signing is available.
 * @param {string|null} situation  the id of the preset this conversation was started for on this
 *   device (WP12, flag situation_presets): phrases and quick requests in its order, the reminder
 *   about interpreters, and whether a clear sign may be spoken by itself (never in health care).
 */
export default function ConversationView({
  conversationId,
  getToken,
  guest = false,
  initialShare = null,
  startWith = null,
  situation = null,
}) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const conv = useSelector((state) => state.conversationV2);
  // Over for this device: the conversation ended, or the host removed this person (WP11). Either
  // way the connection is not tried again and the microphone is closed.
  const over = conv.ended || conv.removed;
  // Never on by itself (R-2, D-27): not even when the person chose to start with captions.
  const [listen, setListen] = useState(false);
  const [readyToListen, setReadyToListen] = useState(startWith === "captions");
  // A2-2: with audio_intent, a browser refusal is remembered until the person acts on it, so the
  // bar says "Blocked by the browser" with "Stop trying to listen", and this device is not
  // reported as switched off by its user. The microphone is released either way.
  const [refused, setRefused] = useState(false);
  const startListeningRef = useRef(null);
  // "Start listening" removes itself: focus goes to the switch that now says listening (W-5).
  const listenSwitchRef = useRef(null);
  const focusListenSwitch = useRef(false);
  // Caption size and how their words show: the preferences document with the preferences flag
  // (kept in the account, the same on every device), otherwise this device's older keys.
  const prefsOn = useFlag("preferences");
  const [userPrefs] = usePreferences();
  const [legacySize, setLegacySize] = useState(readTextSize);
  const chosenSize = prefsOn ? userPrefs.accessibility.caption_size : legacySize;
  const [plainChoice, setPlainChoice] = useState(null);
  const [share, setShare] = useState(initialShare?.joinCode ? initialShare : null);
  const [serverAsrFailed, setServerAsrFailed] = useState(false);
  const [audioReady, setAudioReady] = useState(false);
  const [prefill, setPrefill] = useState(null);
  const [signOpen, setSignOpen] = useState(startWith === "signs");
  // Deaf-first WP12 (flag situation_presets): the preset of this conversation, known to this
  // device only. A person who joined by code has none.
  const presetsOn = useFlag("situation_presets");
  const startedAs = guest ? null : presetById(situation);
  const preset = presetsOn ? startedAs : null;
  // The one thing a situation does that protects the person does not wait for the flag (R57-W1).
  // A situation is only ever kept by a device that had the flag when the conversation started,
  // and the person was told then that nothing is spoken by itself. Flags are not known until
  // they have loaded, cannot load without a connection, and can be turned off later: in each
  // case the conversation stays one in which nothing is spoken by itself.
  const noHandsFree = !handsFreeAllowed(startedAs);
  // The reminder about interpreters, closed for this conversation (a preset that shows it whole
  // each time does not use what was closed before on this device).
  const [noticeFolded, setNoticeFolded] = useState(false);
  // Deaf-first WP7 (flag workspace): one way of taking part at a time under the captions, chosen
  // in one row, and the reply being written kept in one store so no change of mode loses it
  // (TM-INV-011). On when this person has the flag, or when the person who started the
  // conversation has it: a guest who joined by code has no flags, so the server's hello says so
  // (as it does for audio_intent). Until the hello arrives nothing can be typed, so the change
  // of layout loses nothing.
  const ownWorkspace = useFlag("workspace");
  const workspace = ownWorkspace || Boolean(conv.workspace);
  // Deaf-first WP15 (flag offline_mode): what this device does by itself when the connection is
  // gone. As with the workspace, a guest's device follows the flag of the person who started.
  const ownOfflineMode = useFlag("offline_mode");
  const offlineMode = ownOfflineMode || Boolean(conv.offlineMode);
  const online = useOnline();
  // It ended while this page was closed or had no connection (REVIEW-R71, W1). What is on the
  // screen stays there to read; the tab keeps no copy of it any more.
  const [endedAwayId, setEndedAway] = useState(null); // the conversation's id
  const endedAway = endedAwayId === conversationId;
  // What this tab may keep for a reload (keptWords.js has the rules). Whose the words are: the
  // guest's place in this conversation, or the account the connection is made with.
  const accountId = useSelector((state) => state.apiAuth?.user?.id);
  const guestId = useMemo(() => (guest ? loadGuestSession(conversationId)?.participant_id : null), [guest, conversationId]);
  const whose = () => ownerOf({ guest, guestId, userId: accountId, token: guest ? null : getToken?.() });
  const owner = whose();
  // The server has said what kind of conversation this is. Until the state is this conversation's
  // it still describes the one before, which may not have been private.
  const told = conv.conversationId === conversationId && Boolean(conv.me);
  const leavesNothing = told && Boolean(conv.info?.settings?.private || conv.info?.temporary);
  // "off": nothing is kept, and what is found is removed. "wait": nothing is known yet. "read": the
  // flag is on and the kind is not known: words are brought back, none are added. "keep": both.
  const keeping =
    over || endedAway ? "off"
      : !told ? (ownOfflineMode ? "read" : "wait")
        : offlineMode && owner && !leavesNothing ? "keep" : "off";
  const draftStore = useDraftStore({
    // The reply being written survives a reload (draftStore.js says where it is kept). Only with
    // the workspace: without it the words live in the typing box itself.
    keepFor: workspace && (keeping === "read" || keeping === "keep") ? conversationId : null,
    owner,
    mayAdd: keeping === "keep",
    onRestored: (kept) => {
      if (!kept.text.trim() && !kept.held) return;
      // The words are in the typing box: it is shown, so a person on a shared device sees them.
      setWorkMode((m) => (m === "captions" ? "type" : m));
      announce(t("offline.draftRestoredSpoken", "What you were writing before the page was reloaded is back in the box. It has not been sent."));
    },
  });
  const [workMode, setWorkMode] = useState(() => initialWorkMode(startWith, { signAvailable: true }));
  // WP8: the reply shown large over the conversation ("Show" in the mode row). It reads and writes
  // the same draft store, sends nothing and speaks nothing, and closing it changes nothing else.
  const [showLarge, setShowLarge] = useState(null); // { from: how many captions there were when it opened }
  // Words sent to the typing box while it is away (reading captions) bring it back.
  useEffect(() => {
    if (workspace && prefill) setWorkMode((m) => (m === "captions" ? "type" : m));
  }, [prefill?.nonce]); // once per prefill: `workspace` does not change while a prefill waits
  // Nothing written is left behind when the conversation ends.
  const clearDraft = draftStore.clear;
  useEffect(() => {
    if (over) {
      clearDraft();
      setShowLarge(null);
    }
  }, [over, clearDraft]);
  // WP12: which situation it was for is not kept on the device once the conversation has ended.
  useEffect(() => {
    if (conv.ended) forgetSituation(conversationId);
  }, [conv.ended, conversationId]);
  // WP11: removed by the host. A guest's pass for this conversation is no use any more: it is
  // forgotten, so a reload leads to the join page and not to a refused connection.
  useEffect(() => {
    if (conv.removed && guest) clearGuestSession(conversationId);
  }, [conv.removed, guest, conversationId]);
  // AUD-3: how this device listens (kept on the device), and "listen anyway" for this
  // conversation in signing-only mode. AUD-4: what the reader decided about unclear captions.
  const [listenMode, setListenModeState] = useState(readListenMode);
  const [listenAnyway, setListenAnyway] = useState(false);
  const [decisions, setDecisions] = useState({});
  // Phones (W-4): upright, the interpreter notice goes after the typing box; on their side the
  // dock (right-hand column) opens at its bottom, where the typing box is.
  const layout = useCompactLayout();
  const landscapeDock = useCallback((node) => {
    if (node) node.scrollTop = node.scrollHeight;
  }, []);
  // Phones: the display options fold away so the captions keep the screen (always open on wider screens).
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [legacyTheirWords, setTheirWordsState] = useState(readTheirWords);
  const theirWords = prefsOn ? userPrefs.communication.their_words : legacyTheirWords;
  const setTheirWords = (value) => {
    if (prefsOn) {
      setPreference("communication.their_words", value);
      return;
    }
    setTheirWordsState(value);
    try {
      localStorage.setItem(THEIR_WORDS_KEY, value);
    } catch {
      // remembered for this visit only
    }
  };
  const signFlag = useFlag("sign_input");
  const classicSignedIn = useSelector((state) => Boolean(state.login?.isLoggedIn));
  const sendRef = useRef(() => false);
  const lastIdRef = useRef(0);
  const partialIdRef = useRef(newId());
  const signCapRef = useRef(false);
  const statusRef = useRef("connecting");
  // The listening state for hello: off until the page has worked it out (A-1).
  const listeningStateRef = useRef({ state: "off", reason: "user" });
  // Sign tray requests (gloss_to_english, fingerspell_completion) waiting for their
  // draft.suggestions, by request_id
  const trayWaitersRef = useRef(new Map());
  const [prefs, setPref] = useSpeakPrefs();
  // Open the phrase board once, when the conversation opens with phrases (WP5-5).
  const openPhrasesRef = useRef(startWith === "phrases");
  useEffect(() => {
    if (openPhrasesRef.current && !prefs.phrasesOpen) setPref("phrasesOpen", true);
    openPhrasesRef.current = false;
  }, [prefs.phrasesOpen, setPref]);
  // The newest reply-suggestion request: older answers are dropped when they arrive late.
  const latestSuggestRef = useRef(null);
  const autoTimerRef = useRef(null);
  // The last thing sent to be spoken, to ignore an accidental double tap.
  const lastSpokenRef = useRef({ text: null, at: 0 });
  // Words the person chose to say that the server has not answered for, with what is known about
  // each (hooks/speechOutbox.js). Whatever happens to the connection they are on the screen until
  // they are said or the person has dealt with them (REVIEW-R68, R68-W1); with no flag.
  const [undelivered, setUndelivered] = useState([]);
  // WP15: what became of words said by the device itself.
  const [saidHere, setSaidHere] = useState(null);
  const rootRef = useRef(null);
  // Read by the socket callback, which is created once.
  const autoRef = useRef({ enabled: false, mode: null, meId: null });

  useEffect(() => {
    dispatch(conversationOpened(conversationId));
  }, [conversationId, dispatch]);

  useEffect(() => {
    lastIdRef.current = conv.utterances.length ? conv.utterances[conv.utterances.length - 1].id : 0;
  }, [conv.utterances]);

  const lang = speechLang(conv.info?.spoken_language);
  // Private mode (pharmacy and clinic locations): nothing said leaves TalkMotion's servers
  // and these phones. No browser recognizer, and only the phone's own on-device voice.
  const isPrivate = Boolean(conv.info?.settings?.private);
  // Deaf-first WP13: a conversation that is not kept. The server says so, to everyone in it, and
  // how long after the end it is deleted; without the flag history_privacy none is.
  const notKept = Boolean(conv.info?.temporary);
  const notKeptMinutes = conv.info?.delete_after_minutes;
  const graceMinutes = conv.info?.words_grace_minutes;

  const playedRef = useRef(() => {});
  const player = useTTSPlayer({
    lang,
    localVoiceOnly: isPrivate,
    onStart: (item) => dispatch(speakingStarted(item)),
    onEnd: () => dispatch(speakingEnded()),
    onResult: (result) => playedRef.current(result),
  });

  const onMessage = useCallback(
    (msg) => {
      if (msg.type === "speak.start") player.begin(msg.payload);
      else if (msg.type === "speak.done") player.end(msg.payload);
      else if (msg.type === "speak.fallback") player.speakText(msg.payload);
      else if (msg.type === "audio.ready") setAudioReady(true);
      else if (msg.type === "draft.suggestions" && msg.payload?.kind === "predictive_replies") {
        const latest = latestSuggestRef.current;
        if (!latest || latest.id !== msg.payload.request_id) return; // a newer request replaced it
        dispatch(suggestionsReceived({ ...msg.payload, auto: latest.auto }));
      } else if (msg.type === "draft.suggestions" && TRAY_DRAFT_KINDS.has(msg.payload?.kind)) {
        // English for signs and words for spelling go to the sign tray, never to the suggestion
        // chips. A reply that comes after its request gave up is dropped.
        const resolve = trayWaitersRef.current.get(msg.payload.request_id);
        trayWaitersRef.current.delete(msg.payload.request_id);
        resolve?.(msg.payload);
      } else {
        if (msg.type === "error" && SERVER_ASR_FALLBACK_CODES.has(msg.payload?.code)) {
          setServerAsrFailed(true);
          setAudioReady(false);
        }
        dispatchEnvelope(dispatch, msg);
        if (msg.type === "utterance.final" && msg.payload?.source !== "speech" && msg.payload?.participant_id && msg.payload.participant_id === autoRef.current.meId) {
          heardNowRef.current(msg.payload.text);
        }
        // Never for speech marked unclear: suggestions would answer words that may not have been said.
        if (
          msg.type === "utterance.final" &&
          autoRef.current.enabled &&
          isFromOtherPerson(msg.payload, autoRef.current) &&
          isAccepted(msg.payload, { required: autoRef.current.required })
        ) {
          clearTimeout(autoTimerRef.current);
          autoTimerRef.current = setTimeout(() => requestSuggestions({ auto: true }), AUTO_SUGGEST_DELAY_MS);
        }
      }
    },
    [dispatch, player] // requestSuggestions reads only refs
  );

  /** Ask for reply suggestions; auto requests are the ones sent after the other person spoke. */
  function requestSuggestions({ auto = false } = {}) {
    const id = newId();
    latestSuggestRef.current = { id, auto };
    sendRef.current("draft.request", { kind: "predictive_replies", n: 3, request_id: id, ...(auto ? { auto: true } : {}) });
  }

  useEffect(() => () => clearTimeout(autoTimerRef.current), []);

  // Sent first on every (re)connect, before anything queued (A-1): the server learns that this
  // page understands the listening rules (audio_intent: 1; older pages are closed with 4426 when
  // the flag is on) and whether this microphone is listening now.
  const getHello = useCallback(
    () => ({
      type: "hello",
      payload: {
        client: "talk-motion-react",
        caps: {
          browser_asr: Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
          mic_stream: micStreamSupported(),
          sign_input: signCapRef.current,
          audio_intent: 1,
        },
        listening: listeningStateRef.current,
      },
    }),
    []
  );

  const onOpen = useCallback(() => {
    // Catch up on anything said while we were disconnected.
    listUtterances(conversationId, { afterId: lastIdRef.current, token: guest ? getToken() : undefined })
      .then((res) => {
        dispatch(utterancesLoaded(res.items));
        const mine = autoRef.current.meId;
        heardSinceRef.current(res.items.filter((u) => mine && u.participant_id === mine && u.source !== "speech").map((u) => u.text));
      })
      .catch(() => heardSinceRef.current([]));
  }, [conversationId, dispatch, getToken, guest]);
  const heardSinceRef = useRef(() => {});
  const heardNowRef = useRef(() => {});
  const undeliveredNow = useRef([]); // [{ id, text }], as the newest onSpeech said
  const readBy = useRef(null); // the keeper that has read what the tab kept
  const keepNow = useRef(() => {});

  const { status, send, sendBinary, settleSpeech, restoreSpeech, heardSince, heardNow, played } = useConversationSocket({
    conversationId,
    getToken,
    canRefresh: !guest,
    // R56-A1: with no place in a full group nothing reconnects until the person asks.
    enabled: !over && !conv.noPlace,
    onMessage,
    onBinary: player.chunk,
    onStatus: (next) => dispatch(socketChanged(next)),
    onOpen,
    getHello,
    onEndedAway: () => setEndedAway(conversationId),
    onSpeech: (entries) => {
      setUndelivered(entries);
      undeliveredNow.current = entries.map(({ id, payload }) => ({ id, text: payload.text }));
      keepNow.current();
    },
  });
  // The same words in the tab, for a reload (R70-W1). Nothing is written before the record of the
  // page before this one was read, or by a page whose person is no longer the one signed in.
  const keeper = useMemo(() => (owner ? createUndeliveredKeeper({ conversationId, owner }) : null), [conversationId, owner]);
  keepNow.current = () => {
    if (!keeper || readBy.current !== keeper || keeping === "off" || whose() !== owner) return;
    keeper.write(undeliveredNow.current, { add: keeping === "keep" });
  };
  useEffect(() => {
    if (keeper && readBy.current !== keeper && (keeping === "read" || keeping === "keep" || endedAway)) {
      // Asked about once connected; said only if the person chooses to.
      readBy.current = keeper;
      restoreSpeech(keeper.read(), { over: endedAway });
    }
    if (keeping === "off") clearKeptDraft();
    else keepNow.current();
  }, [endedAway, keeper, keeping, restoreSpeech]);
  sendRef.current = send;
  statusRef.current = status;
  heardSinceRef.current = heardSince;
  heardNowRef.current = heardNow;
  playedRef.current = played;

  // Server-side recognition (e.g. self-hosted Kyutai): stream the microphone as PCM16 frames.
  // If the server can't recognise speech, fall back to the browser's own recognition.
  const serverAsr = conv.asrServerSide && !serverAsrFailed && micStreamSupported();

  // While this device is saying something, it must not hear itself as the other person
  // (AUDIO-INV-04): recognition pauses here until shortly after the speech ends.
  const selfMuted = useSelfSpeechGuard(conv.speaking);
  const selfMutedRef = useRef(selfMuted);
  selfMutedRef.current = selfMuted;

  // AUD-3 (flag audio_intent): one answer to "is this microphone recognising speech, and if not
  // why", used for capture, for the screen, and for what the server is told.
  const audioIntent = Boolean(conv.audioIntent);
  const signAvailableNow = Boolean(signFlag) && !guest && conv.info?.settings?.kind !== "lesson";
  const captureMic = micState({
    available: serverAsr || (browserASRSupported() && !isPrivate),
    wanted: listen || refused,
    mode: listenMode,
    listenAnyway,
    signing: signAvailableNow && signOpen,
    selfSpeaking: selfMuted,
    blocked: refused,
    ended: over,
  });
  // A pause for this device's own speech keeps the microphone open and holds back what it hears
  // (#72); a pause for signing, or off, closes it.
  const micOpen = audioIntent ? captureMic.state === "listening" || captureMic.reason === "self_speech" : listen;
  const wantMic = micOpen && !over && serverAsr;
  const streaming = wantMic && status === "open";
  // Read by the recogniser callbacks: a late result from a microphone that has been paused or
  // turned off since is dropped here too, not only by the recogniser hook (AUDIO-INV-06).
  const micLiveRef = useRef(true);
  micLiveRef.current = !audioIntent || captureMic.state === "listening";

  useEffect(() => {
    if (!streaming) return undefined;
    sendRef.current("audio.start", { sample_rate: 16000 });
    return () => {
      setAudioReady(false);
      sendRef.current("audio.stop");
    };
  }, [streaming]);

  // The server is told too, so a result that arrives from a paused or closed microphone is
  // refused there as well (AUDIO-INV-01), and other phones can show this one's state.
  const listeningState = serverListeningState(captureMic);
  listeningStateRef.current = listeningState;
  useEffect(() => {
    if (!audioIntent || status !== "open") return;
    sendRef.current("listening.state", listeningState);
  }, [audioIntent, status, listeningState.state, listeningState.reason]);

  const mic = useMicStream({
    enabled: wantMic,
    onFrame: (frame) => {
      if (audioReady && !selfMutedRef.current && micLiveRef.current) sendBinary(frame);
    },
  });

  const asr = useBrowserASR({
    enabled: micOpen && !over && !serverAsr && !isPrivate && !selfMuted,
    lang,
    onPartial: (text) => {
      if (!selfMutedRef.current && micLiveRef.current) {
        send("caption.external", { text, is_final: false, partial_id: partialIdRef.current }, { queue: !audioIntent });
      }
    },
    onFinal: (text, confidence) => {
      // Nothing with no words in it becomes a sentence (AUDIO-INV-02).
      if (selfMutedRef.current || !micLiveRef.current || !hasWords(text)) return;
      // With audio_intent, words heard while the connection is down are dropped, not sent later
      // as if just said (A-1); the screen says the microphone is paused meanwhile.
      send("caption.external", { text, is_final: true, confidence, partial_id: partialIdRef.current }, { queue: !audioIntent });
      partialIdRef.current = newId();
    },
  });

  // Opened ready to listen: the one button that starts the microphone has focus (R-2). Once,
  // when the conversation opens.
  useEffect(() => {
    if (readyToListen) startListeningRef.current?.focus();
  }, []);

  useEffect(() => {
    if (readyToListen || !focusListenSwitch.current) return;
    focusListenSwitch.current = false;
    listenSwitchRef.current?.focus();
  }, [readyToListen]);

  // A refused microphone is not "listening": the switch goes off and the reason stays on screen
  // (R-2). Turning it on again asks the browser again.
  const micDenied = (serverAsr ? mic.error : asr.error) === "mic_denied";
  useEffect(() => {
    if (!micDenied) return;
    // Only a request the person made can be refused: an old error on a page that is not
    // listening changes nothing.
    if (audioIntent && listen) setRefused(true);
    setListen(false);
  }, [micDenied, audioIntent]);

  const voices = useVoices(conv.ttsProvider, { signedIn: !guest });
  // Deaf-first WP9 (flag phrase_board): quick requests under the captions and the larger phrase
  // board. As with the workspace, a guest's device follows the flag of the person who started.
  const ownPhraseBoard = useFlag("phrase_board");
  const phraseBoard = ownPhraseBoard || Boolean(conv.phraseBoard);
  const phrases = useQuickPhrases({
    signedIn: !guest,
    // the quick requests are on the screen from the start, so with them the board loads at once
    enabled: phraseBoard || (workspace ? workMode === "phrases" : prefs.phrasesOpen),
    repair: phraseBoard,
    keep: phraseBoard,
  });
  const voiceField = voices.voiceId ? { voice: { provider_voice_id: voices.voiceId } } : {};

  // WP15: can this device say words by itself? Only a voice that runs on the device counts: with
  // no connection a network voice says nothing.
  const deviceVoice = () => {
    const synth = globalThis.speechSynthesis;
    return Boolean(synth && typeof SpeechSynthesisUtterance !== "undefined" && pickLocalVoice(synth.getVoices?.(), lang));
  };
  // WP15: the connection was there and is gone. Before, every way to speak was switched off
  // until it came back, and a person could say nothing. With the flag, and a voice of its own on
  // the device, Speak stays: the device says the words itself. They are not sent, now or later,
  // so they are not part of the conversation, and the screen says both before and after.
  const lostConnection = status === "reconnecting" || status === "closed";
  const speakHere = offlineMode && !over && lostConnection && deviceVoice();
  const cannotSpeak = status !== "open" && !speakHere;

  /**
   * Send one decision to speak. Each gets its own client_msg_id, so a resend after a reconnect
   * is spoken at most once; the same words again within a moment are a double tap, not a repeat.
   */
  const confirmSpeech = (payload) => {
    const at = Date.now();
    const last = lastSpokenRef.current;
    if (last.text === payload.text && at - last.at < DOUBLE_TAP_MS) return false;
    lastSpokenRef.current = { text: payload.text, at };
    if (speakHere) {
      // Nothing is put in the queue for the connection: what the device says is never sent.
      sayOnThisDevice({ text: payload.text });
      return true;
    }
    // What becomes of the words is followed from here (`undelivered`). Not sent, they wait for the
    // connection: the person is told at once, not ten seconds later, and can choose.
    setSaidHere(null);
    send("speak.confirm", { ...payload, client_msg_id: payload.client_msg_id || newId() });
    return true;
  };

  const onSpeak = ({ text, draft }) => {
    // WP12: in a situation where nothing is spoken by itself (health care), words that arrive
    // without a tap are not sent to be spoken. The sign tray does not offer them there; if they
    // come all the same they go to the typing box, where the person decides.
    // WP15: nor are they said by the device by itself while the connection is gone.
    if (draft?.autoSpoken && (noHandsFree || speakHere)) {
      setPrefill({ text, nonce: Date.now(), draft: { ...draft, autoSpoken: undefined } });
      return;
    }
    player.unlock(); // inside the tap, so mobile browsers allow the audio that follows
    clearTimeout(autoTimerRef.current);
    confirmSpeech({
      text,
      modality: draft?.modality || (draft ? "llm_suggestion" : "typed"),
      draft_text: draft?.text,
      ...draftFields(draft),
      ...(draft?.auto ? { auto_suggested: true } : {}),
      // Said by itself after the countdown, because every sign was clear (the signer could cancel).
      ...(draft?.autoSpoken ? { auto_spoken: true } : {}),
      ...voiceField,
    });
    if (draft?.modality !== "sign") dispatch(suggestionsCleared());
  };

  /** One tap on the phrase board: the person chose these words, so they are said now. */
  const onSpeakPhrase = (phrase) => {
    player.unlock();
    clearTimeout(autoTimerRef.current);
    // A ready sentence of the situation (WP12) is this device's: its id says where the person is,
    // so it is not sent. The words are, as with anything a person chooses to say.
    confirmSpeech({ text: phrase.text, modality: "quick_phrase", ...(phrase.situation ? {} : { phrase_id: phrase.id }), ...voiceField });
    dispatch(suggestionsCleared());
  };

  /**
   * "Say it now" / "Say it again" on words that were not said, or may not have been: a new
   * decision by the person. It keeps the id of the first one, so a server that did get the first
   * does not store the words a second time. `replay`: if it has them and does not know that their
   * sound reached anybody, it speaks them now. `not_played`: it sent them to this device, which
   * could not play them.
   */
  const sayUndelivered = (entry) => {
    player.unlock();
    // eslint-disable-next-line no-unused-vars
    const { age_ms: _age, auto_spoken: _auto, ...rest } = entry.payload;
    lastSpokenRef.current = { text: null, at: 0 };
    confirmSpeech({ ...rest, replay: true, ...(entry.notPlayed ? { not_played: true } : {}) });
  };

  /**
   * "Say it on this device": the words are taken out of what waits for the connection, so they
   * are not said a second time when it returns, and this device's own voice says them. They are
   * not part of the conversation: no other device shows them, and the screen says so. If the
   * device cannot say them they go back to the typing box.
   */
  const sayOnThisDevice = (payload) => {
    if (!payload?.text) return;
    if (payload.client_msg_id) settleSpeech(payload.client_msg_id);
    player.unlock();
    setSaidHere({ text: payload.text, state: "saying" });
    player.sayOnDevice(payload.text, (said) => {
      setSaidHere((now) => (now && now.text === payload.text ? { ...now, state: said ? "said" : "failed" } : now));
      // After whatever asked for the words to be said has finished: the typing box empties itself
      // when Speak is pressed, and a device with no voice answers before that has happened.
      if (!said && workspace) queueMicrotask(() => draftStore.replace(payload.text, null));
    });
  };

  /** "Do not say it": taken back from what waits, and put in the typing box, not thrown away. */
  const takeBackWaiting = (entry) => {
    settleSpeech(entry.id);
    lastSpokenRef.current = { text: null, at: 0 };
    if (workspace) draftStore.replace(entry.payload.text, null);
    else setPrefill({ text: entry.payload.text, nonce: Date.now() });
  };

  const onReject = (draft) => {
    send("speak.reject", {
      draft_text: draft.text,
      modality: draft.modality || "llm_suggestion",
      ...draftFields(draft),
    });
    if (draft.modality !== "sign") dispatch(suggestionsCleared());
  };

  /**
   * Ask the conversation's language layer something for the sign tray. Resolves to
   * pick(payload), or null when the layer is off, slow, or the connection isn't open (the
   * signer is waiting now, so the tray falls back to what was signed or spelled).
   */
  const askTray = useCallback(
    (kind, fields, pick) =>
      new Promise((resolve) => {
        if (statusRef.current !== "open") {
          resolve(null);
          return;
        }
        const requestId = newId();
        const timer = setTimeout(() => {
          trayWaitersRef.current.delete(requestId);
          resolve(null);
        }, GLOSS_TO_ENGLISH_TIMEOUT_MS);
        trayWaitersRef.current.set(requestId, (payload) => {
          clearTimeout(timer);
          resolve(payload ? pick(payload) : null);
        });
        if (!sendRef.current("draft.request", { kind, ...fields, request_id: requestId })) {
          clearTimeout(timer);
          trayWaitersRef.current.delete(requestId);
          resolve(null);
        }
      }),
    []
  );

  /** Recognized signs -> English, or null (use the signs). */
  const toEnglish = useCallback(
    (gloss) =>
      askTray("gloss_to_english", { gloss }, (payload) => {
        const text = payload.items?.[0]?.text;
        return text ? { text, draftId: payload.draft_id || null, modelVersion: payload.model_version || null } : null;
      }),
    [askTray]
  );

  /** Spelled letters -> likely words, or null (keep the letters). */
  const completeWord = useCallback(
    (letters) =>
      askTray("fingerspell_completion", { letters }, (payload) => {
        const words = (payload.items || []).map((i) => i?.text).filter(Boolean);
        return words.length ? words : null;
      }),
    [askTray]
  );

  // Pending tray requests resolve to null (what was signed) if the view goes away.
  useEffect(
    () => () => {
      trayWaitersRef.current.forEach((resolve) => resolve(null));
      trayWaitersRef.current.clear();
    },
    []
  );

  const onShare = async () => {
    try {
      const res = await shareConversation(conversationId);
      setShare({ joinCode: res.join_code, expiresAt: res.join_code_expires_at });
    } catch (err) {
      notices.error(err.message);
    }
  };

  const onEnd = async () => {
    try {
      await endConversation(conversationId);
    } catch (err) {
      notices.error(err.message);
    }
  };

  // WP11: the host removes a person. The join code is withdrawn with them, so a code this page
  // still shows is put away: the host makes a new one to let anyone else in.
  const onRemovePerson = async (person) => {
    try {
      await removeParticipant(conversationId, person.participantId);
      setShare(null);
      notices.success(
        `${person.displayName}: ${t("group.removedDone", "removed. The join code no longer works; make a new one to invite anyone else.")}`
      );
    } catch (err) {
      notices.error(err.message);
    }
  };

  const onDownload = async () => {
    try {
      const res = await fetchTranscript(conversationId, { token: guest ? getToken() : undefined });
      if (res.words_deleted) {
        notices.info(t("conversation.wordsDeleted", "The words of this conversation have been deleted."));
        return;
      }
      const blob = new Blob([transcriptToText(res.cues)], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `conversation-${new Date().toISOString().slice(0, 10)}.txt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      notices.error(err.message);
    }
  };

  const changeTextSize = (size) => {
    if (prefsOn) {
      setPreference("accessibility.caption_size", size);
      return;
    }
    setLegacySize(size);
    try {
      localStorage.setItem(TEXT_SIZE_KEY, size);
    } catch {
      // ignore
    }
  };

  const meId = conv.me?.participantId;
  const others = useMemo(
    () => Object.values(conv.participants).filter((p) => p.participantId !== meId),
    [conv.participants, meId]
  );
  // The other person's finished sentences, for the avatar. With audio_intent only speech accepted
  // as words, or unclear speech the reader chose to sign or corrected (AUDIO-INV-03), each with
  // where its words came from (AUDIO-INV-08).
  const theirSentences = useMemo(() => {
    const theirs = conv.utterances.filter((u) => isFromOtherPerson(u, { mode: conv.info?.mode, meId }));
    if (!audioIntent) return theirs.map((u) => ({ id: u.id, text: u.text }));
    return theirs
      .map((u) => {
        const decision = decisions[u.id];
        if (decision?.how === "dismissed") return null;
        if (decision) return { id: u.id, text: decision.text, how: decision.how, key: `${u.id}:${decision.how}:${decision.text}` };
        if (u.source === "speech" && !isAccepted(u, { required: true })) return null;
        // Only speech was "heard"; typed, phrase-board and signed messages are their message (A3-1).
        return { id: u.id, text: u.text, how: u.source === "speech" ? "heard" : "message" };
      })
      .filter(Boolean);
  }, [conv.utterances, conv.info?.mode, meId, audioIntent, decisions]);
  // A new message from the other person: a brief highlight and a vibration, only for people who
  // chose them (accessibility.visual_alerts / vibration, both off by default). Not for messages
  // already there when the conversation opened.
  const [alerting, setAlerting] = useState(false);
  const lastAlertRef = useRef(null);
  const visualAlerts = prefsOn && userPrefs.accessibility.visual_alerts;
  const vibration = prefsOn && userPrefs.accessibility.vibration;
  const liveId = conv.lastLiveId ?? null;
  const liveFromThem = useMemo(() => {
    if (liveId === null) return null;
    const u = conv.utterances.find((x) => x.id === liveId);
    return u && isFromOtherPerson(u, { mode: conv.info?.mode, meId }) && isAccepted(u, { required: audioIntent }) ? liveId : null;
  }, [liveId, conv.utterances, conv.info?.mode, meId, audioIntent]);
  const alertTimerRef = useRef(null);
  useEffect(() => {
    if (liveFromThem === null || liveFromThem === lastAlertRef.current) return;
    lastAlertRef.current = liveFromThem;
    if (vibration) globalThis.navigator?.vibrate?.(150);
    if (!visualAlerts) return;
    setAlerting(true);
    // Its own timer, so changing a setting mid-highlight cannot leave the highlight on.
    clearTimeout(alertTimerRef.current);
    alertTimerRef.current = setTimeout(() => setAlerting(false), 1200);
  }, [liveFromThem, visualAlerts, vibration]);
  useEffect(() => () => clearTimeout(alertTimerRef.current), []);
  const settings = conv.info?.settings || {};
  const isLesson = settings.kind === "lesson";
  const isTeacher = isLesson && Boolean(conv.me?.isOwner);
  const isStudent = isLesson && !conv.me?.isOwner;
  // WP11: a group conversation (the owner's flag, said by the server; never a lesson). Each
  // person has a number, by when they joined.
  const group = conv.group && !isLesson;
  const seats = useMemo(() => (group ? seatNumbers(conv.participants) : {}), [group, conv.participants]);
  // What joining a group means, shown once to a person who did not start it.
  const [groupNotice, setGroupNotice] = useState(() => !noticeSeen(conversationId));
  // In a group a name comes with the person's number, and speech heard by the phone of someone
  // who reads captions is nobody's in particular.
  const nameOf = (p, spoken) => {
    if (!group) return p.displayName;
    if (isUnidentifiedSpeech(p, spoken)) return t("group.someone", "Someone");
    return `${seats[p.participantId] || ""} ${p.displayName}`.trim();
  };
  const talkingNames = others.filter((p) => conv.partials[p.participantId]).map((p) => nameOf(p, true));
  const typingNames = others.filter((p) => conv.typing[p.participantId]).map((p) => nameOf(p, false));
  // Students read from a distance: larger captions unless they chose otherwise.
  const textSize = chosenSize || (isStudent ? "l" : "m");
  const showPlain = plainChoice ?? Boolean(settings.plain_language);
  // Signing needs the person's own classic sign models, so not for guests or lessons.
  const signAvailable = Boolean(signFlag) && !guest && !isLesson;
  signCapRef.current = signAvailable;
  // WP7: the mode shown. Signing that is not available here falls back to typing.
  const mode = workMode === "signs" && !signAvailable ? "type" : workMode;
  // While the reply is shown large the captions are covered: say when the other person spoke.
  const newWhileShown = showLarge
    ? conv.utterances.slice(showLarge.from).filter((u) => isFromOtherPerson(u, { mode: conv.info?.mode, meId })).length
    : 0;
  const changeMode = (next) => {
    // A tap: let this browser play the speech that a clear sign draft says by itself later.
    if (next === "signs") player.unlock();
    setSignOpen(next === "signs");
    setWorkMode(next);
  };
  // Suggestions come by themselves for the person who replies by typing or signing: on a shared
  // phone that is whoever types on it; on two phones, the primary (Deaf or non-speaking) side.
  autoRef.current = {
    enabled:
      prefs.autoSuggest && conv.llmAvailable && !isLesson &&
      (conv.info?.mode === "same_device" || conv.me?.role === "primary"),
    mode: conv.info?.mode,
    meId,
    required: audioIntent, // with audio_intent, speech without an outcome is never answered
  };

  // R-4: a camera track that is live on this page, wherever it was started.
  const cameraLive = useCameraLive();

  // What the screen says about this microphone: as captured, plus a browser refusal.
  const shownMic = audioIntent
    ? micState({
        available: serverAsr || (asr.supported && !isPrivate),
        wanted: listen || refused,
        mode: listenMode,
        listenAnyway,
        signing: signAvailable && signOpen,
        selfSpeaking: selfMuted,
        blocked: refused || (serverAsr ? mic.error : asr.error) === "mic_denied",
        ended: conv.ended,
        // For the screen only (A-3): recognition erroring and retrying, or the connection down.
        failed: serverAsr ? mic.error === "mic_failed" : Boolean(asr.error) && asr.error !== "mic_denied",
        connected: status === "open",
      })
    : null;

  // Changing how this device listens never turns the microphone on (D-27): a microphone that was
  // off stays off until the person taps to listen. "Listen in this conversation" lasts until the
  // next change.
  function setListenMode(mode) {
    if (captureMic.state === "off") setListen(false);
    setListenAnyway(false);
    saveListenMode(mode);
    setListenModeState(mode);
  }

  /** "Ask them to repeat": one tap says a fixed, polite request aloud (the person chose it). */
  function askToRepeat() {
    player.unlock();
    clearTimeout(autoTimerRef.current);
    send("speak.confirm", {
      client_msg_id: newId(),
      text: t("audio.repeatPhrase", "Sorry, could you say that again?"),
      modality: "quick_phrase",
      ...voiceField,
    });
  }

  // A part that scrolls can be reached with the keyboard too.
  const noticesRef = useRef(null);
  const [noticesScroll, setNoticesScroll] = useState(false);
  // On a small phone the part has little room; asked for, it takes some from the typing box, until
  // the person goes back to typing.
  const [noticesOpen, setNoticesOpen] = useState(false);
  useLayoutEffect(() => {
    const box = noticesRef.current;
    setNoticesScroll(Boolean(box && box.scrollHeight > box.clientHeight + 1 && box.clientHeight > 0));
  }, [undelivered, saidHere, status, conv.error, layout, noticesOpen]);
  // On an upright phone the part under the captions is low and scrolls. While the line stands on
  // the typing box, both are to be seen there: with large text the ways to answer took all of it
  // (REVIEW-R85). Afterwards it goes back, unless the person has scrolled it since.
  const dockMovedRef = useRef(null);
  useLayoutEffect(() => {
    const dock = rootRef.current?.querySelector(".conv-dock--portrait");
    if (!dock) return;
    const typing = dock.querySelector(".conv-typing");
    if (typing?.querySelector(".conv-reply-state")) {
      const top = typing.parentElement.getBoundingClientRect().top - dock.getBoundingClientRect().top;
      if (top > 0 && top + typing.offsetHeight > dock.clientHeight) {
        dock.scrollTop += top;
        dockMovedRef.current = dock.scrollTop;
      }
      return;
    }
    if (dockMovedRef.current !== null && Math.abs(dock.scrollTop - dockMovedRef.current) < 2) dock.scrollTop = 0;
    dockMovedRef.current = null;
    setNoticesOpen(false); // the last one is answered
  }, [undelivered, saidHere, status, conv.error, conv.noPlace, layout, noticesOpen, workspace, mode]);

  if (conv.removed) {
    // WP11: the host removed this person. Said plainly, once, with a way on. The words of the
    // conversation are gone from this page (the store dropped them), and nothing reconnects.
    return (
      <div className={`conv-root conv-removed${guest ? " conv-guest" : ""}`}>
        <Result
          status="warning"
          title={<h1 className="conv-removed__title">{t("group.removedTitle", "You were removed from this conversation")}</h1>}
          subTitle={t(
            "group.removedHelp",
            "The person who started it removed you. You can no longer read or send anything in it, and its words are no longer on this page."
          )}
          extra={
            guest ? (
              <Link to="/join">{t("group.joinAnother", "Join another conversation")}</Link>
            ) : (
              <Link to="/conversation">{t("conversation.startAnother", "Start another conversation")}</Link>
            )
          }
        />
      </div>
    );
  }

  if (conv.ended) {
    return (
      <div className={`conv-root${guest ? " conv-guest" : ""}`}>
        <Result
          status="success"
          title={t("conversation.endedTitle", "This conversation has ended")}
          subTitle={
            isPrivate
              ? t("conversation.privateEnded", {
                  defaultValue:
                    "Private mode: save a copy now if you want one. The words of this conversation are deleted {{n}} minutes after it ends.",
                  n: graceMinutes ?? 15,
                })
              : notKept
                ? notKeptMinutes
                  ? t("conversation.notKeptEnded", {
                      defaultValue:
                        "This conversation is not kept. It is deleted for everyone in it {{n}} minutes after it ended. Save a transcript now if you want one.",
                      n: notKeptMinutes,
                    })
                  : t(
                      "conversation.notKeptEndedSoon",
                      "This conversation is not kept. It is deleted for everyone in it a few minutes after it ended. Save a transcript now if you want one."
                    )
                : undefined
          }
          extra={[
            <Button key="dl" icon={<DownloadOutlined />} onClick={onDownload}>
              {t("conversation.download", "Save transcript")}
            </Button>,
            !guest && (
              <Link key="new" to="/conversation">
                <Button type="primary">{t("conversation.startAnother", "Start another conversation")}</Button>
              </Link>
            ),
          ]}
        />
        {/* Right after a conversation: a natural moment to save the phrases said in it (WP4-R4). */}
        {!guest && <Suggestion id="save-phrases" />}
      </div>
    );
  }

  // With audio_intent the header keeps only who is here and the conversation's own actions; the
  // display settings move into the audio bar's "More" panel, so the conversation gets the room.
  const compactHeader = audioIntent && !isStudent;
  const displaySettings = (
    <>
      {!isTeacher && (
        <span className="conv-their-words">
          <span>{t("conversation.theirWords", "Their words:")}</span>
          <Segmented
            value={theirWords}
            onChange={setTheirWords}
            options={[
              { label: t("conversation.theirWordsCaptions", "Captions"), value: "captions" },
              { label: t("conversation.theirWordsAvatar", "Captions + avatar"), value: "avatar" },
            ]}
            aria-label={t("conversation.theirWordsAria", "Show the other person's words as captions, or also signed by the avatar")}
          />
        </span>
      )}
      <a
        href="https://talk-motion.com/feedback?from=conversation"
        target="_blank"
        rel="noreferrer"
        className="conv-report"
      >
        {t("conversation.report", "Report a problem")}
      </a>
      <Segmented
        value={textSize}
        onChange={changeTextSize}
        options={[
          { label: "A", value: "s" },
          { label: "A+", value: "m" },
          { label: "A++", value: "l" },
          { label: "A+++", value: "xl" },
        ]}
        aria-label={prefsOn ? t("conversation.captionSize", "Caption size") : t("conversation.textSize", "Text size")}
      />
    </>
  );

  // The microphone controls. On a phone on its side they head the right-hand column, so the
  // captions on the left reach down to the typing box (W-4, keyboard open); elsewhere they sit
  // under the captions as before.
  const listenInDock = layout === "landscape" && !isLesson;
  // The audio bar (audio_intent): under the conversation, or heading the right-hand column on a
  // phone on its side, like the microphone switch (W-4).
  const audioBar = audioIntent && !isStudent && (
      <AudioBar
        mic={shownMic}
        hardware={{ hardwareOn: serverAsr ? Boolean(mic.active) : Boolean(asr.listening), recogniser: serverAsr ? "server" : "browser" }}
        cameraOn={cameraLive}
        canListen={serverAsr || (asr.supported && !isPrivate)}
        cannotListenText={
          isPrivate
            ? t("audio.privateNoMic", "Not available in private mode right now. Type instead.")
            : t("audio.noBrowserMic", "This browser can't turn speech into text. Type instead.")
        }
        mode={listenMode}
        onMode={setListenMode}
        signAvailable={signAvailable}
        onListen={() => {
          setRefused(false); // asks the browser again
          setListen(true);
        }}
        onPause={() => {
          setRefused(false);
          setListen(false);
        }}
        onListenAnyway={() => {
          setRefused(false);
          setListenAnyway(true);
          setListen(true);
        }}
        level={serverAsr && mic.active && captureMic.state === "listening" ? mic.level : null}
        others={others.map((p) => ({ participantId: p.participantId, name: p.displayName, entry: conv.listeningStates[p.participantId] }))}
        settings={<div className="conv-audio-bar__settings">{displaySettings}</div>}
        channels={{
          signAvailable,
          signing: signAvailable && signOpen,
          speaking: conv.speaking,
          theirWords: isTeacher ? "captions" : theirWords,
        }}
        notice={
          <SoundNotice
            event={conv.soundEvent}
            name={
              conv.soundEvent && conv.soundEvent.participantId !== meId
                ? conv.participants[conv.soundEvent.participantId]?.displayName
                : undefined
            }
          />
        }
        problems={
          <>
            {serverAsrFailed && conv.asrServerSide && asr.supported && !isPrivate && (
              <p className="conv-audio-bar__problem">
                {t("conversation.asrFallback", "Server speech recognition is unavailable, so this device is recognising speech instead.")}
              </p>
            )}
            {(serverAsr ? mic.error : asr.error) === "mic_denied" && (
              <p className="conv-audio-bar__problem" role="alert">
                {t("conversation.micDenied", "Microphone access was blocked. Allow it in the browser settings.")}
              </p>
            )}
            {serverAsr && mic.error === "mic_failed" && (
              <p className="conv-audio-bar__problem" role="alert">
                {t("conversation.micFailed", "The microphone could not be started. Check that no other app is using it.")}
              </p>
            )}
          </>
        }
      />
  );

  const listenControls = (
    <>
      {!isStudent && !audioIntent && readyToListen && !listen && (serverAsr || (asr.supported && !isPrivate)) && (
        <div className="conv-ready-to-listen" role="group" aria-labelledby="conv-ready-to-listen-text">
          <Typography.Text id="conv-ready-to-listen-text">
            {t("conversation.readyToListen", "Captions are ready. The microphone starts only when you tap.")}
          </Typography.Text>
          <Button
            ref={startListeningRef}
            type="primary"
            size="large"
            icon={<AudioOutlined aria-hidden />}
            onClick={() => {
              focusListenSwitch.current = true;
              setReadyToListen(false);
              setListen(true);
            }}
          >
            {t("conversation.startListening", "Start listening")}
          </Button>
        </div>
      )}


      {/* With audio_intent the audio controls live in one bar under the conversation (AudioBar). */}
      {!isStudent && !audioIntent && (
      <div className="conv-tray-row">
        {serverAsr || (asr.supported && !isPrivate) ? (
          <Space align="center">
            <Switch
              ref={listenSwitchRef}
              checked={listen}
              onChange={setListen}
              checkedChildren={<AudioOutlined />}
              unCheckedChildren={<AudioMutedOutlined />}
              aria-label={t("conversation.listen", "Listen to speech")}
            />
            <Typography.Text strong role="status">
              {!listen
                ? t("conversation.listen", "Listen to speech")
                : selfMuted
                  ? t("conversation.listeningPausedSelf", "Listening paused while this device speaks")
                  : t("conversation.listeningOn", "Listening to speech on this device")}
            </Typography.Text>
            {serverAsr && mic.active && (
              <span className="conv-mic-level" style={{ "--level": mic.level }} aria-hidden="true">
                <span />
              </span>
            )}
          </Space>
        ) : isPrivate ? (
          <Typography.Text type="secondary">
            {t(
              "conversation.privateNoASR",
              "Live captions are unavailable right now. In private mode, speech is never sent to an outside service, so type instead or try again in a few minutes."
            )}
          </Typography.Text>
        ) : (
          <Typography.Text type="secondary">
            {t(
              "conversation.noASR",
              "This browser can't turn speech into text. Use Chrome, Edge or Safari, or type instead."
            )}
          </Typography.Text>
        )}
        {serverAsrFailed && conv.asrServerSide && asr.supported && !isPrivate && (
          <Typography.Text type="secondary">
            {t(
              "conversation.asrFallback",
              "Server speech recognition is unavailable, so this device is recognising speech instead."
            )}
          </Typography.Text>
        )}
        {/* WP7: getting ready is a state too. With server recognition the microphone is on a moment
            before the server takes sound; nothing said then becomes a caption. */}
        {workspace && listen && serverAsr && mic.active && !audioReady && !selfMuted && (
          <Typography.Text type="secondary" role="status" className="conv-state-line">
            <LoadingOutlined aria-hidden /> {t("conversation.asrStarting", "Getting ready to turn speech into text…")}
          </Typography.Text>
        )}
        {(serverAsr ? mic.error : asr.error) === "mic_denied" && (
          <Typography.Text type="danger" className="conv-state-line">
            {workspace && <WarningOutlined aria-hidden />}{" "}
            {t("conversation.micDenied", "Microphone access was blocked. Allow it in the browser settings.")}
          </Typography.Text>
        )}
        {serverAsr && mic.error === "mic_failed" && (
          <Typography.Text type="danger" className="conv-state-line">
            {workspace && <WarningOutlined aria-hidden />}{" "}
            {t("conversation.micFailed", "The microphone could not be started. Check that no other app is using it.")}
          </Typography.Text>
        )}
        {/* WP7: the browser's own recognition stopped for another reason. Before, nothing said so. */}
        {workspace && !serverAsr && listen && Boolean(asr.error) && asr.error !== "mic_denied" && (
          <Typography.Text type="danger" role="status" className="conv-state-line">
            <WarningOutlined aria-hidden />{" "}
            {t("conversation.asrTrouble", "Speech is not being turned into text right now. This device keeps trying. You can type instead.")}
          </Typography.Text>
        )}
      </div>
      )}
    </>
  );

  const interpreterNotice = (
    <InterpreterNotice
      eachTime={noticeEachTime(preset)}
      folded={noticeFolded}
      onFold={() => setNoticeFolded(true)}
      onAsk={() =>
        setPrefill({
          text: t("conversation.interpreterRequest", INTERPRETER_REQUEST_TEXT),
          nonce: Date.now(),
        })
      }
    />
  );

  // The line on the typing box says it in short; this goes to the notice itself, and the keyboard
  // of a phone closes on the way.
  const showNotice = (which) => {
    const all = rootRef.current?.querySelectorAll(
      { here: ".conv-said-here", words: ".conv-unsent:not(.conv-said-here)", connection: ".conv-no-place, .conv-banner", error: ".conv-error-notice" }[which]
    );
    const notice = all?.[all.length - 1];
    if (!notice) return;
    setNoticesOpen(true);
    notice.tabIndex = -1;
    notice.focus();
  };
  const replyState = conv.ended ? null : (
    <ReplyState
      entries={undelivered}
      saidHere={saidHere}
      connection={conv.noPlace ? "full" : !lostConnection ? null : endedAway ? "ended" : speakHere ? "here" : status === "closed" ? "closed" : "lost"}
      error={conv.error ? conv.error.message || conv.error.code : null}
      onShow={showNotice}
    />
  );

  return (
    <div
      ref={rootRef}
      className={`conv-root${guest ? " conv-guest" : ""}${isStudent ? " conv-lesson-readonly" : ""}${alerting ? " conv-alert" : ""}`}
      data-text-size={textSize}
      onFocus={(e) => e.target.closest(".conv-typing") && e.target.tagName === "TEXTAREA" && setNoticesOpen(false)}
    >
      {/* The page's heading, for screen readers: the screen itself starts with who is here. */}
      <h1 className="tm-visually-hidden">{t("conversation.pageTitle", "Conversation")}</h1>
      <div className="conv-header">
        {/* WP7: the connection is in words all the time, "Online" included, where "You (here)" stood (TM-INV-009). */}
        <ParticipantsBar
          participants={conv.participants}
          meId={meId}
          connection={workspace && !conv.ended ? (conv.noPlace ? "closed" : status) : null}
          group={group}
        />
        <Space wrap>
          {!compactHeader && (
            <Button
              className="conv-options-toggle"
              icon={<ControlOutlined aria-hidden />}
              aria-expanded={optionsOpen}
              aria-controls="conv-options"
              onClick={() => setOptionsOpen((open) => !open)}
            >
              {t("conversation.options", "Options")}
            </Button>
          )}
          {/* With audio_intent the display settings are in the audio bar's "More" panel, and what
              stays here (Add a phone) is always shown. */}
          <div id="conv-options" className="conv-options" data-open={optionsOpen || compactHeader ? "true" : "false"}>
          {!compactHeader && displaySettings}
          {isStudent && (
            <Space>
              <Switch checked={showPlain} onChange={setPlainChoice} aria-label={t("lesson.plain", "Plain language")} />
              <Typography.Text>{t("lesson.plain", "Plain language")}</Typography.Text>
            </Space>
          )}
          {conv.me?.isOwner && !isLesson && (
            <Button icon={<ShareAltOutlined />} onClick={onShare}>
              {group ? t("group.invite", "Invite people") : t("conversation.share", "Add a phone")}
            </Button>
          )}
          </div>
          {conv.me?.isOwner && (
            <Button danger icon={<StopOutlined />} onClick={onEnd}>
              {isLesson ? t("lesson.end", "End lesson") : t("conversation.end", "End")}
            </Button>
          )}
        </Space>
      </div>

      {/* WP11: the people of a group, raise hand, and who just joined. With one person here there
          is nothing to list yet. */}
      {group && Object.keys(conv.participants).length > 1 && (
        <GroupBar
          participants={conv.participants}
          seats={seats}
          meId={meId}
          hostId={conv.hostId}
          isOwner={Boolean(conv.me?.isOwner)}
          connected={status === "open"}
          talking={conv.partials}
          typing={conv.typing}
          onHand={(raised) => send("hand.state", { raised }, { queue: false })}
          onLowerHand={(person) => send("hand.state", { raised: false, participant_id: person.participantId }, { queue: false })}
          onRemove={onRemovePerson}
        />
      )}
      {group && groupNotice && conv.me && !conv.me.isOwner && (
        <Alert
          type="info"
          showIcon
          className="conv-group-notice"
          message={t("group.noticeTitle", "You joined a group conversation")}
          description={t(
            "group.noticeText",
            "Everyone here sees your name, and what you say or type, as captions. It is kept with the conversation, and the people in it can save a copy. You can read what was said before you came. Your microphone is off until you turn it on."
          )}
          action={
            <Button
              onClick={() => {
                markNoticeSeen(conversationId);
                setGroupNotice(false);
              }}
            >
              {t("group.noticeOk", "I understand")}
            </Button>
          }
        />
      )}
      {/* Every notice in one part: on a small upright phone it gives way, and scrolls, before the
          typing box is pushed off the screen (conversation.css). Elsewhere it changes nothing. */}
      <div
        className={`conv-notices${noticesOpen ? " conv-notices--open" : ""}`}
        ref={noticesRef}
        {...(noticesScroll ? { tabIndex: 0, role: "group", "aria-label": t("conversation.notices", "Notices") } : {})}
      >
      {conv.noPlace ? (
        // R56-A1: this person was away for longer than a place is kept, and every place is taken
        // now. Not an end and not a removal: what was said stays, and they can ask again.
        <Alert
          type="warning"
          showIcon
          role="alert"
          className="conv-no-place"
          message={t("group.noPlaceTitle", "This conversation is full right now")}
          description={t(
            "group.noPlaceText",
            "You were away, and your place went to someone else. What was said before is still here. You can come back in when someone has left."
          )}
          action={
            <Button type="primary" onClick={() => dispatch(placeRetried())}>
              {t("group.noPlaceRetry", "Try again")}
            </Button>
          }
        />
      ) : (
        <ConnectionBanner
          status={status}
          ended={conv.ended}
          noInternet={offlineMode && !online}
          draftKept={keeping === "keep" && workspace}
          speakHere={speakHere}
          endedAway={endedAway}
        />
      )}
      {isPrivate && (
        <div className="conv-private-line" role="note">
          {t("conversation.privateNote", {
            defaultValue:
              "Private mode: what is said stays on TalkMotion's servers and these phones. Its words are deleted {{n}} minutes after the conversation ends.",
            n: graceMinutes ?? 15,
          })}
        </div>
      )}
      {notKept && (
        <div className="conv-private-line conv-not-kept" role="note">
          {/* Two lengths, one shown (history.css): on a small phone the long sentence takes two
              lines from the captions (measured in journey H), so there the short one is used. */}
          <span className="conv-not-kept__long">
            {notKeptMinutes
              ? t("conversation.notKeptNote", {
                  defaultValue: "Not kept: this conversation is deleted for everyone in it {{n}} minutes after it ends.",
                  n: notKeptMinutes,
                })
              : t("conversation.notKeptNoteSoon", "Not kept: this conversation is deleted for everyone in it a few minutes after it ends.")}
          </span>
          <span className="conv-not-kept__short">
            {notKeptMinutes
              ? t("conversation.notKeptShort", { defaultValue: "Not kept: deleted {{n}} minutes after it ends.", n: notKeptMinutes })
              : t("conversation.notKeptShortSoon", "Not kept: deleted soon after it ends.")}
          </span>
        </div>
      )}
      {conv.error && (
        <Alert
          type="warning"
          showIcon
          closable
          className="conv-error-notice"
          onClose={() => dispatch(errorCleared())}
          message={conv.error.message || conv.error.code}
        />
      )}
      <UndeliveredSpeech
        entries={undelivered}
        connected={status === "open"}
        over={over || endedAway}
        deviceVoice={offlineMode && deviceVoice()}
        offlineMode={offlineMode}
        leavesNothing={leavesNothing}
        onSay={sayUndelivered}
        onSayOnDevice={(entry) => sayOnThisDevice(entry.payload)}
        onTakeBack={takeBackWaiting}
        onDismiss={(entry) => settleSpeech(entry.id)}
      />
      {saidHere && (
        <Alert
          type={saidHere.state === "failed" ? "warning" : "info"}
          showIcon
          role="status"
          className="conv-unsent conv-said-here"
          // One short block with its button beside it: on a small phone everything above the
          // captions takes its room from them and from the typing box (journey M, 320 px).
          message={
            <>
              <span className="conv-said-here__what">
                {saidHere.state === "saying"
                  ? t("offline.sayingHere", "This device is saying it…")
                  : saidHere.state === "said"
                    ? t("offline.saidHere", "Said by this device only. It is not in the conversation.")
                    : workspace
                      ? t("offline.notSaidHere", "This device could not say it. Your words are back in the typing box.")
                      : t("offline.notSaidHereNoBox", "This device could not say it.")}
              </span>
              <q className="conv-said-here__words">{saidHere.text}</q>
            </>
          }
          action={saidHere.state === "saying" ? null : <Button onClick={() => setSaidHere(null)}>{t("common.dismiss", "Dismiss")}</Button>}
        />
      )}
      </div>

      {isTeacher && <LessonPanel conversationId={conversationId} initialShare={initialShare} />}

      <div className={`conv-body${signAvailable && signOpen ? " conv-body-split" : ""}`}>
      <div className="conv-main">
      {theirWords === "avatar" && !isTeacher && (
        <Suspense fallback={null}>
          {/* PRIV-1: until the conversation's settings are known, treat it as private. */}
          <TheirWordsInSign sentences={theirSentences} privateMode={isPrivate || !conv.info} />
        </Suspense>
      )}
      <CaptionStream
        utterances={conv.utterances}
        partials={conv.partials}
        participants={conv.participants}
        meId={meId}
        showPlain={showPlain}
        showGloss={Boolean(settings.gloss_track)}
        // R4-1 (P5): looking a word up puts it in a URL, which the API's access log keeps far longer
        // than a private conversation's 15 minutes. So no tap-to-look-up there (nor before the
        // settings are known).
        tapWords={!guest && !(isPrivate || !conv.info)}
        workspace={workspace}
        group={group ? { seats } : null}
        review={
          audioIntent
            ? {
                enabled: true,
                canSign: theirWords === "avatar" && !isTeacher,
                // PRIV-1: signed without the outside model; the notice says so.
                privateSign: isPrivate || !conv.info,
                canReply: !isLesson,
                decisions,
                onSign: (u) => setDecisions((d) => ({ ...d, [u.id]: { how: "confirmed", text: u.text } })),
                onCorrect: (u, text) => setDecisions((d) => ({ ...d, [u.id]: { how: "corrected", text } })),
                onDismiss: (u) => setDecisions((d) => ({ ...d, [u.id]: { how: "dismissed" } })),
                onUndo: (u) =>
                  setDecisions((d) => {
                    const next = { ...d };
                    delete next[u.id];
                    return next;
                  }),
                onAskRepeat: askToRepeat,
              }
            : null
        }
        device={{
          role: conv.me?.role,
          isOwner: Boolean(conv.me?.isOwner),
          mode: conv.info?.mode,
          partnerLabel: settings.partner_label,
        }}
      />

      <TurnIndicator
        speaking={conv.speaking}
        talkingNames={talkingNames}
        typingNames={typingNames}
        // With audio_intent the bar says what the microphone is doing; this line would repeat it.
        listening={!audioIntent && !selfMuted && (serverAsr ? mic.active : asr.listening)}
      />

      {!listenInDock && listenControls}
      </div>

      {signAvailable && signOpen && (
        <aside className="conv-side">
        <Suspense fallback={null}>
        <SignDraftTray
          toEnglish={toEnglish}
          completeWord={completeWord}
          signedIn={classicSignedIn}
          disabled={status !== "open"}
          onSpeak={onSpeak}
          onReject={onReject}
          onEdit={(draft) => setPrefill({ text: draft.text, nonce: Date.now(), draft })}
          onClose={() => (workspace ? changeMode("type") : setSignOpen(false))}
          onKeepDraft={workspace ? draftStore.hold : null}
          noAutoSpeak={noHandsFree ? t(`situation.${startedAs.id}.name`, startedAs.name) : null}
        />
        </Suspense>
        </aside>
      )}
      </div>

      {!listenInDock && audioBar}

      {/* Everything under the captions in one dock: on phones it takes at most about half the
          screen and scrolls by itself, so the newest caption stays right above the typing box
          (W-4). On wider screens it changes nothing (display: contents). */}
      {!isLesson && (
      <div className={`conv-dock${layout ? ` conv-dock--${layout}` : ""}${workspace && mode === "captions" ? " conv-dock--reading" : ""}${workspace && mode !== "captions" ? " conv-dock--writing" : ""}`} ref={layout === "landscape" ? landscapeDock : undefined}>
      {/* Below the captions, so on a small phone the newest caption comes first. On an upright
          phone it comes after the typing box and its buttons (in the page too, so the keyboard
          order is the order on the screen). */}
      {listenInDock && listenControls}
      {listenInDock && audioBar}
      {layout !== "portrait" && interpreterNotice}

      {workspace && (
        <ModeSwitcher
          mode={showLarge ? "show" : mode}
          onChange={(next) => (next === "show" ? setShowLarge({ from: conv.utterances.length }) : changeMode(next))}
          signAvailable={signAvailable}
          showAvailable
          draftKept={hasDraft(draftStore)}
          suggestionCount={conv.suggestions?.items?.length || 0}
        />
      )}
      {/* Quick requests (WP9). On a phone with the workspace they are there while reading
          captions, which is when they are needed; while typing, the room goes to the newest
          caption and the typing box (W-4), and the requests are a set on the phrase board. */}
      {phraseBoard && !conv.ended && (!layout || !workspace || mode === "captions") && (
        <QuickRequests
          phrases={orderRequests(repairPhrases(phrases.items), preset)}
          onSpeak={onSpeakPhrase}
          disabled={cannotSpeak}
          small={Boolean(layout)}
        />
      )}
      {/* Reading captions (WP7): the typing box is away and the captions take its room. What was
          written stays in the draft store. */}
      {(!workspace || mode !== "captions") && (
      <ComposeTray
        onSpeak={onSpeak}
        onReject={onReject}
        onTyping={(isTyping) => send("typing.state", { is_typing: isTyping })}
        onRequestSuggestions={() => requestSuggestions()}
        suggestions={conv.suggestions}
        llmAvailable={conv.llmAvailable}
        disabled={cannotSpeak}
        replyState={replyState}
        prefill={prefill}
        voices={voices.voices}
        voiceId={voices.voiceId}
        onVoiceChange={voices.setVoiceId}
        signAvailable={signAvailable}
        signOpen={signOpen}
        onToggleSign={() => {
          // A tap: let this browser play the speech that a clear draft says by itself later.
          player.unlock();
          setSignOpen((open) => !open);
        }}
        tapToSpeak={prefs.tapToSpeak}
        phrasesOpen={workspace ? mode === "phrases" : prefs.phrasesOpen}
        draftStore={workspace ? draftStore : null}
        bringPhrasesIntoView={phraseBoard}
        phrasesReady={!phrases.loading}
        onTogglePhrases={() => setPref("phrasesOpen", !prefs.phrasesOpen)}
        phraseBoard={
          <PhraseBoard
            phrases={boardForPreset(phrases.items, preset)}
            openWith={preset ? preset.name : null}
            loading={phrases.loading}
            onSpeak={onSpeakPhrase}
            disabled={cannotSpeak}
            manageLink={!guest}
            large={phraseBoard}
            // on a phone the dock is small: the sets and the tiles get the room, and the search
            // box is on the board's own page
            search={!layout}
            notice={
              phraseBoard && phrases.fromDevice
                ? t("speaking.fromDevice", "These are the phrases kept on this device. They could not be loaded just now.")
                : null
            }
          />
        }
        prefs={prefs}
        onPrefChange={setPref}
        settingsLink={!guest}
      />
      )}
      {layout === "portrait" && interpreterNotice}
      </div>
      )}

      {workspace && showLarge && !conv.ended && (
        <ShowText
          text={draftStore.text}
          onTextChange={draftStore.type}
          onClose={() => setShowLarge(null)}
          closeLabel={t("showText.back", "Back")}
          closeMore={t("conversation.toTheConversation", "to the conversation")}
          notice={
            newWhileShown > 0
              ? `${t("conversation.newWhileShown", "New captions came in")} (${newWhileShown}). ${t("conversation.newWhileShownBack", "Go back to read them.")}`
              : null
          }
        />
      )}

      <ShareCodeModal
        open={Boolean(share)}
        onClose={() => setShare(null)}
        code={share?.joinCode}
        expiresAt={share?.expiresAt}
      />
    </div>
  );
}
