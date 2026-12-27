import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { hasRpc, rpc, rpcErrorMessage, sessionToken } from "../../api/rpc";
import { createSegmenter } from "./segmenter";
import { CONFIDENCE_FIRM, glossOf, initialSentence, knownWords, sentenceReducer } from "./sentence";
import useBrowserModel from "./useBrowserModel";

const now = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());

/** How long before a press a movement out of the picture still counts as the way to the button. A choice, not measured. */
const REACH_MS = 1500;
/** A press is one act from the finger going down to the click. */
const PRESS_MS = 1500;

const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/** The classic RemotePy gloss smoother: the Translator's way to English. */
export async function remotePyToEnglish(gloss) {
  if (!hasRpc("smoothGlossToEnglish")) return null;
  const res = await rpc("smoothGlossToEnglish", [sessionToken(), gloss], { raw: true, timeoutMs: 20000 });
  return typeof res?.text === "string" ? res.text : null;
}

/** toEnglish's answer -> { text, draftId, modelVersion }, or null when it gave nothing usable. */
function englishOf(res) {
  if (typeof res === "string") return res.trim() ? { text: res.trim(), draftId: null, modelVersion: null } : null;
  if (res && typeof res.text === "string" && res.text.trim()) {
    return { text: res.text.trim(), draftId: res.draftId || null, modelVersion: res.modelVersion || null };
  }
  return null;
}

/**
 * Sign -> sentence. Feed it landmark frames (useLandmarker's onFrame); it cuts signs, predicts
 * each one (in the browser when the model allows, otherwise on the server), builds the sentence,
 * and on Send (or automatically after a pause) turns the gloss into English and calls
 * onSentence(text, gloss, meta).
 *
 *   const rec = useSignRecognizer({ modelId, autoSend, idleMs, onSentence });
 *   useLandmarker({ onFrame: rec.onFrame, fullFace: rec.fullFace });
 *
 * toEnglish(gloss) -> string | { text, draftId?, modelVersion? } | null. Defaults to the classic
 * server's smoother; Conversation Mode passes its own (the conversation's language layer). When it
 * fails or gives nothing, the raw gloss is the sentence.
 *
 * keepUnknown (flag sign_screen): a sign that was not recognised keeps its place (see sentence.js).
 * While one is there the sentence is not sent by itself, and Send leaves out only those that were
 * there when it was pressed: one that turns out unknown after that holds the sentence back.
 * meta.leftOut says how many were left out. meta.endUnseen: the last sign was cut off by the press on
 * Send, or its answer was not on the screen yet.
 *
 * And the hand that signs is the hand that presses the buttons. With keepUnknown, a press anywhere
 * on the page drops what the hand is doing and waits until it has been still or out of the picture
 * once (`waiting`). A straight movement out of the picture just before the press, when it was not
 * recognised, asks no new question; it is counted as left out. While a sign is to be signed again,
 * a straight movement that began outside the picture is the hand coming back: it is not asked about
 * and does not take the place, and `cameIn` says so (it may have been the sign after all).
 *
 * meta: { modelVersion, confidence (mean of the kept words), recognizeMs (mean time from a sign
 * ending to its word appearing), englishMs, draftId, englishModelVersion } for measuring drafts.
 */
export default function useSignRecognizer({ modelId, sharedModel = null, autoSend = true, idleMs = 1500, onSentence, toEnglish = remotePyToEnglish, keepUnknown = false }) {
  // sharedModel: a useSharedSignModel() result (one model for everyone, run in the browser). When
  // given, it recognizes every sign and the per-user model is not asked.
  const browser = useBrowserModel(sharedModel ? null : modelId);
  const sharedRef = useRef(sharedModel);
  sharedRef.current = sharedModel;
  const aspectRef = useRef(1);
  const [state, dispatch] = useReducer(sentenceReducer, initialSentence);
  const [signing, setSigning] = useState(false);
  const [sending, setSending] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [holdStill, setHoldStill] = useState(false);
  const [cameIn, setCameIn] = useState(false);
  const [cameInSaid, setCameInSaid] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;
  const browserRef = useRef(browser);
  browserRef.current = browser;
  const modelIdRef = useRef(modelId);
  modelIdRef.current = modelId;
  const autoSendRef = useRef(autoSend);
  autoSendRef.current = autoSend;
  const onSentenceRef = useRef(onSentence);
  onSentenceRef.current = onSentence;
  const toEnglishRef = useRef(toEnglish);
  toEnglishRef.current = toEnglish;
  const keepUnknownRef = useRef(keepUnknown);
  keepUnknownRef.current = keepUnknown;
  // Recognition latency (ms) of each word in the current sentence.
  const latenciesRef = useRef([]);

  // The reducer's generation, mirrored synchronously: bumped by every clear/send/reset.
  const generationRef = useRef(0);
  const requestIdRef = useRef(0);
  // null, or what the sentence may be sent without once nothing is in flight: see send().
  const sendWhenSettledRef = useRef(null);
  const lastFrameAtRef = useRef(0);
  // { requestId, at }: the last movement, when it was straight and out of the picture.
  const lastAwayRef = useRef(null);
  // { segments, reach, at }: what a press found, from the finger going down to the click.
  const pressRef = useRef(null);
  const segmenterRef = useRef(createSegmenter({ idleMs }));
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    segmenterRef.current = createSegmenter({ idleMs });
    setWaiting(false);
  }, [idleMs]);

  const newGeneration = useCallback((type = "clear") => {
    generationRef.current += 1;
    sendWhenSettledRef.current = null;
    latenciesRef.current = [];
    dispatch({ type });
  }, []);

  // A different model is a different vocabulary: start the sentence over.
  const sharedVersion = sharedModel?.version || null;
  useEffect(() => {
    segmenterRef.current.reset();
    newGeneration("clear");
    setSigning(false);
    setWaiting(false);
  }, [modelId, sharedVersion, newGeneration]);

  const predict = useCallback(async (frames) => {
    const generation = generationRef.current;
    const requestId = ++requestIdRef.current;
    const startedAt = now();
    dispatch({ type: "requested", generation, requestId });
    try {
      let predictions = null;
      const shared = sharedRef.current;
      if (shared) {
        predictions = await shared.predict(frames, aspectRef.current);
        if (mountedRef.current) {
          if (generation === generationRef.current) latenciesRef.current.push(now() - startedAt);
          const { firm, tentative } = shared.thresholds || {};
          dispatch({ type: "predicted", generation, requestId, predictions, at: Date.now(), firm, tentative, keepUnknown: keepUnknownRef.current });
        }
        return;
      }
      if (browserRef.current.ready) {
        try {
          predictions = await browserRef.current.predict(frames);
        } catch (err) {
          console.warn("Browser recognition failed for a sign; asking the server", err);
        }
      }
      if (!predictions) {
        // A v1 model reads only the first sequenceLength frames (the server truncates the rest),
        // and its frames carry the whole face mesh, so don't send what it would drop.
        const seqLen = browserRef.current.legacyInput?.sequenceLength;
        const sent = seqLen ? frames.slice(0, Math.max(seqLen, 2)) : frames;
        const res = await rpc("translateGestureSample", [sessionToken(), modelIdRef.current, sent]);
        predictions = res?.predictions || [];
      }
      if (mountedRef.current) {
        if (generation === generationRef.current) latenciesRef.current.push(now() - startedAt);
        dispatch({ type: "predicted", generation, requestId, predictions, at: Date.now(), keepUnknown: keepUnknownRef.current });
      }
    } catch (err) {
      if (mountedRef.current) {
        dispatch({ type: "failed", generation, requestId, message: rpcErrorMessage(err, "That sign couldn't be recognized."), keepUnknown: keepUnknownRef.current });
      }
    }
  }, []);

  const doSend = useCallback(async () => {
    const gloss = glossOf(stateRef.current);
    const allowed = sendWhenSettledRef.current;
    sendWhenSettledRef.current = null;
    const missing = stateRef.current.words.filter((w) => w.status === "unknown");
    if (!gloss.length || missing.some((w) => !allowed?.ids.has(w.id) && !allowed?.requests.has(w.order))) return;
    const leftOut = missing.length + stateRef.current.dropped + (allowed?.cutOff || 0);
    const hadUnrecognised = stateRef.current.unrecognised;
    const endUnseen = Boolean(allowed?.endUnseen);
    const confidences = knownWords(stateRef.current).map((w) => w.confidence);
    const confidence = mean(confidences);
    // A sentence is only as sure as its least clear sign (auto-speak uses it).
    const minConfidence = confidences.length ? Math.min(...confidences) : null;
    const recognizeMs = mean(latenciesRef.current);
    newGeneration("sent");
    setSending(true);
    const startedAt = now();
    let english = null;
    try {
      // With a sign left out the words stay as they were signed: a language service would write a
      // smooth sentence over the gap, and nobody signed what it puts there.
      if (!leftOut) english = englishOf(await toEnglishRef.current?.(gloss));
    } catch {
      // the raw gloss is still a faithful sentence
    } finally {
      if (mountedRef.current) setSending(false);
    }
    const meta = {
      modelVersion: sharedRef.current?.version
        ? `signs:${sharedRef.current.version}`
        : modelIdRef.current
        ? `legacy:${modelIdRef.current}`
        : null,
      confidence,
      minConfidence,
      ...(sharedRef.current?.thresholds?.firm > CONFIDENCE_FIRM ? { firm: sharedRef.current.thresholds.firm } : {}),
      ...(leftOut ? { leftOut } : {}),
      ...(hadUnrecognised ? { hadUnrecognised } : {}),
      ...(endUnseen ? { endUnseen } : {}),
      recognizeMs: recognizeMs === null ? null : Math.round(recognizeMs),
      englishMs: Math.round(now() - startedAt),
      draftId: english?.draftId || null,
      englishModelVersion: english?.modelVersion || null,
    };
    if (mountedRef.current) onSentenceRef.current?.(english?.text || gloss.join(" "), gloss, meta);
  }, [newGeneration]);

  /** What the hand was doing when something was pressed; from now on it is not signing (see above). */
  const press = useCallback(() => {
    const segments = segmenterRef.current.flush().filter((e) => e.type === "segment");
    if (!keepUnknownRef.current) return { segments, reach: null };
    const away = lastAwayRef.current;
    lastAwayRef.current = null;
    setWaiting(segmenterRef.current.hold());
    setHoldStill(false);
    setCameIn(false);
    setCameInSaid(false);
    setSigning(false);
    return { segments, reach: away && lastFrameAtRef.current - away.at <= REACH_MS ? away.requestId : null };
  }, []);

  /** The press that one of our own buttons answers to: begun when the finger went down, or now. */
  const takePress = useCallback(() => {
    const begun = pressRef.current;
    pressRef.current = null;
    return begun && now() - begun.at <= PRESS_MS ? begun : press();
  }, [press]);

  const reached = useCallback((reach, except = null) => {
    if (reach !== null) dispatch({ type: "reach", requestId: reach, except });
  }, []);

  // Every button of the page counts, also those of the sentence before (Speak, Edit). Nothing on the
  // screen changes while the finger is down: a button that moves away is not pressed.
  useEffect(() => {
    if (!keepUnknown) return undefined;
    const down = (event) => {
      if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
      pressRef.current = { ...press(), at: now() };
    };
    const click = () => {
      const begun = pressRef.current;
      pressRef.current = null;
      if (begun) reached(begun.reach);
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", down, true);
    document.addEventListener("click", click);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", down, true);
      document.removeEventListener("click", click);
      pressRef.current = null;
    };
  }, [keepUnknown, press, reached]);

  /** For our own buttons: `run` after the press has been dealt with; `id`: the word it is about. */
  const pressed = useCallback((action) => {
    if (keepUnknownRef.current) reached(takePress().reach, action.id);
    dispatch(action);
  }, [reached, takePress]);

  /**
   * Send the sentence now. A sign still being made is cut and included. With keepUnknown: unless it
   * is a straight movement after other signs, which is the hand on its way to this button. That one
   * is not guessed at; it is counted as left out, and said to be.
   */
  const send = useCallback(() => {
    const { segments, reach } = keepUnknownRef.current ? takePress() : press();
    const s = stateRef.current;
    const asked = keepUnknownRef.current && (glossOf(s).length || s.pending.length) ? segments.filter((e) => !e.straight) : segments;
    const allowed = {
      // What the person sees now is what they agree to leave out: these signs, not so many of them.
      ids: new Set(s.words.filter((w) => w.status === "unknown").map((w) => w.id)),
      requests: new Set(),
      cutOff: segments.length - asked.length,
      endUnseen: keepUnknownRef.current && (asked.length > 0 || s.pending.includes(reach)),
    };
    reached(reach);
    sendWhenSettledRef.current = allowed;
    asked.forEach((e) => {
      predict(e.frames);
      allowed.requests.add(requestIdRef.current); // it would hold the sentence back at every press
    });
    if (!asked.length && !s.pending.length) doSend();
  }, [doSend, predict, press, reached, takePress]);

  // Send once the predictions still in flight have landed.
  useEffect(() => {
    if (sendWhenSettledRef.current !== null && state.pending.length === 0) doSend();
  }, [state.pending.length, doSend]);

  const onFrame = useCallback(
    (frame, meta) => {
      if (meta?.aspect > 0) aspectRef.current = meta.aspect;
      const at = meta?.timestamp ?? Date.now();
      lastFrameAtRef.current = at;
      const events = segmenterRef.current.push(frame, at);
      for (const event of events) {
        if (event.type === "segment") {
          const again = stateRef.current.again;
          const comingIn = Boolean(again && again.by === null && event.entered && event.straight);
          if (!comingIn) predict(event.frames);
          setCameIn(comingIn);
          setCameInSaid(comingIn);
          lastAwayRef.current = !comingIn && event.away && event.straight ? { requestId: requestIdRef.current, at } : null;
        } else if (event.type === "signing") {
          setSigning(true);
          setCameInSaid(false);
        }
        else if (event.type === "holdStill") setHoldStill(true);
        else if (event.type === "ready") {
          setWaiting(false);
          setHoldStill(false);
        }
        else if (event.type === "resting" || event.type === "handsGone") setSigning(false);
        else if (event.type === "idle" && autoSendRef.current) {
          const s = stateRef.current;
          // A Send that was already pressed stays as it was pressed.
          if (s.pending.length) sendWhenSettledRef.current ??= { ids: new Set(), requests: new Set(), cutOff: 0 };
          else if (s.words.length) doSend();
        }
      }
    },
    [doSend, predict]
  );

  const clear = useCallback(() => {
    if (keepUnknownRef.current) takePress();
    newGeneration("clear");
  }, [newGeneration, takePress]);

  /** Camera stopped: forget the partial sign and the sentence. */
  const reset = useCallback(() => {
    segmenterRef.current.reset();
    lastAwayRef.current = null;
    setSigning(false);
    setWaiting(false);
    newGeneration("clear");
  }, [newGeneration]);

  return {
    onFrame,
    words: state.words,
    pendingCount: state.pending.length,
    lastMiss: state.lastMiss,
    error: state.error,
    signing,
    /** A button was pressed: signs count again once the hands have been still or away. */
    waiting,
    /** ... and they have kept moving, so what they do is not read. */
    holdStill: waiting && holdStill,
    /** Asked for a sign again, only the hand coming into the picture was seen since. */
    cameIn: cameIn && state.again !== null,
    /** The same for a screen reader: gone when the hands move again, so that each try is read out once. */
    cameInSaid: cameInSaid && state.again !== null,
    sending,
    send,
    clear,
    reset,
    /** Takes the last word away: what the person sees as the last, so also the way to this button. */
    undo: useCallback(() => {
      const reach = keepUnknownRef.current ? takePress().reach : null;
      if (stateRef.current.pending.includes(reach)) reached(reach);
      dispatch({ type: "undo" });
    }, [reached, takePress]),
    remove: useCallback((id) => pressed({ type: "remove", id }), [pressed]),
    /** The next sign takes this word's place; the same word again: no longer. */
    signAgain: useCallback((id) => pressed({ type: "again", id }), [pressed]),
    againId: state.again?.id ?? null,
    choose: useCallback((id, word) => pressed({ type: "choose", id, word }), [pressed]),
    confirm: useCallback((id) => pressed({ type: "confirm", id }), [pressed]),
    dismissError: useCallback(() => dispatch({ type: "dismissError" }), []),
    // off | checking | loading | ready | server (| failed for a shared model)
    recognitionMode: sharedModel ? (sharedModel.status === "ready" ? "ready" : sharedModel.status) : browser.status,
    /** The model was trained on full face meshes: pass to useLandmarker({ fullFace }). */
    fullFace: !sharedModel && Boolean(browser.legacyInput),
  };
}
