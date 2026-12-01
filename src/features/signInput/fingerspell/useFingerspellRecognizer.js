import { useCallback, useEffect, useRef, useState } from "react";
import { beamDecode, greedyDecode } from "./ctc";
import { loadModel } from "./onnxModel";
import { sequenceFeatures } from "./features";

/*
 * When a word ends. Hand tracking drops out for a moment in the middle of fast spelling (in the
 * training data 67% of phrases have a 0.4 s gap somewhere), so a short gap alone must not end a
 * word. The body tracker still follows the arm then, so:
 *   arm lowered (wrist below elbow, or out of view) and no hand for END_MS   -> the word ends
 *   arm still raised, hand lost                       -> wait up to HOLD_MS
 *   no body found at all (can't tell)                 -> wait UNSURE_MS
 */
export const END_MS = 400;
export const HOLD_MS = 2500;
export const UNSURE_MS = 1200;
/** At least this many frames without a hand, so one late frame can't end a word. */
const MIN_QUIET_FRAMES = 3;
const VISIBLE = 0.5;
/** Words shorter than this many hand frames are treated as noise. */
export const MIN_FRAMES = 6;
/** How often letters are re-read while the signer is still spelling. */
export const LIVE_INTERVAL_MS = 400;
const MAX_BUFFER = 900;
const DEFAULT_ASPECT = 9 / 16;

/**
 * Fingerspelling from camera frames with an on-device model from the registry.
 *
 *   const fs = useFingerspellRecognizer({ model, onWord });
 *   useLandmarker({ onFrame: fs.onFrame });
 *
 * While a hand is up, `live` shows the letters read so far (re-read every LIVE_INTERVAL_MS).
 * When the word ends (see END_MS above; times come from meta.timestamp), or on finish(), it is read once more
 * (with beam search + the language model when the registry entry has one) and
 * onWord({ text, confidence, confidences, recognizeMs, modelVersion, decoder, greedyText, handFrames })
 * is called (greedyText: the letter-by-letter reading before beam search).
 * Model runs are queued, so a live read never overtakes the final one.
 *
 * status: idle | loading | ready | error
 */
const visible = (p) => Boolean(p) && Number.isFinite(p.y) && (p.visibility ?? 1) >= VISIBLE;

/**
 * Is either arm raised, from the pose? true / false, or null without a pose. A visible wrist
 * above its elbow, or a visible wrist whose elbow is out of view (a close camera), is raised.
 */
export function armRaised(pose) {
  if (!Array.isArray(pose) || pose.length < 17) return null;
  for (const [elbow, wrist] of [[13, 15], [14, 16]]) {
    const w = pose[wrist];
    if (!visible(w)) continue;
    const e = pose[elbow];
    if (!visible(e) || w.y < e.y) return true;
  }
  return false;
}

export default function useFingerspellRecognizer({ model, onWord, load = loadModel } = {}) {
  const [status, setStatus] = useState(model ? "loading" : "idle");
  const [error, setError] = useState(null);
  const [live, setLive] = useState("");
  const [signing, setSigning] = useState(false);

  const modelRef = useRef(null);
  const framesRef = useRef([]);
  const handFramesRef = useRef(0);
  const quietRef = useRef(0);
  const lastHandAtRef = useRef(0);
  const aspectRef = useRef(DEFAULT_ASPECT);
  const queueRef = useRef(Promise.resolve());
  const lastLiveRef = useRef(0);
  const generationRef = useRef(0);
  const wordRef = useRef(0);
  const onWordRef = useRef(onWord);
  onWordRef.current = onWord;

  // Reload only when the model itself changes, not when its registry object is re-created.
  const modelKey = model ? model.sha256 || model.url || model.id || "model" : null;
  const modelObjRef = useRef(model);
  modelObjRef.current = model;

  useEffect(() => {
    let cancelled = false;
    modelRef.current = null;
    const model = modelObjRef.current;
    if (!model) {
      setStatus("idle");
      return undefined;
    }
    setStatus("loading");
    setError(null);
    load(model).then(
      (m) => {
        if (cancelled) return;
        modelRef.current = m;
        setStatus("ready");
      },
      (err) => {
        if (cancelled) return;
        console.warn("fingerspelling model failed to load", err);
        setError(err?.message || "The spelling model couldn't load.");
        setStatus("error");
      }
    );
    return () => {
      cancelled = true;
    };
  }, [modelKey, load]);

  // Live letters are read greedily (fast, every LIVE_INTERVAL_MS); a finished word is read with
  // beam search + the language model when the registry entry has one.
  const read = useCallback((frames, aspect, final = false) => {
    const m = modelRef.current;
    if (!m) return Promise.resolve(null);
    const { features, frames: n } = sequenceFeatures(frames, aspect);
    if (n < MIN_FRAMES) return Promise.resolve(null);
    const labels = m.entry.labels;
    const blank = m.entry.output?.blank ?? 0;
    const run = queueRef.current.then(async () => {
      const out = await m.run(features, n);
      const greedy = greedyDecode(out.logProbs, out.frames, labels, blank);
      if (!final || !m.beam) return { ...greedy, greedyText: greedy.text, decoder: "greedy" };
      const text = beamDecode(out.logProbs, out.frames, labels, m.beam, m.lm, blank);
      return { ...greedy, greedyText: greedy.text, text, decoder: "beam_lm" };
    });
    queueRef.current = run.catch(() => null);
    return run;
  }, []);

  const clearBuffer = () => {
    framesRef.current = [];
    handFramesRef.current = 0;
    quietRef.current = 0;
  };

  const finish = useCallback(() => {
    const frames = framesRef.current;
    const handFrames = handFramesRef.current;
    clearBuffer();
    wordRef.current += 1;
    setSigning(false);
    setLive("");
    if (handFrames < MIN_FRAMES) return Promise.resolve(null);
    const generation = generationRef.current;
    const started = performance.now();
    return read(frames, aspectRef.current, true).then(
      (result) => {
        if (generation !== generationRef.current || !result?.text.trim()) return null;
        const word = {
          text: result.text.trim(),
          confidence: result.confidence,
          confidences: result.confidences,
          recognizeMs: Math.round(performance.now() - started),
          modelVersion: modelRef.current?.entry.id || null,
          decoder: result.decoder,
          greedyText: result.greedyText,
          handFrames,
        };
        onWordRef.current?.(word);
        return word;
      },
      (err) => {
        console.warn("fingerspelling failed", err);
        setError("Spelling recognition stopped working. Try again, or type instead.");
        return null;
      }
    );
  }, [read]);

  const onFrame = useCallback(
    (frame, meta = {}) => {
      if (!modelRef.current) return;
      if (meta.aspect > 0) aspectRef.current = meta.aspect;
      const at = Number.isFinite(meta.timestamp) ? meta.timestamp : Date.now();
      const hand = Boolean(frame?.leftHandLandmarks || frame?.rightHandLandmarks);
      if (!hand && framesRef.current.length === 0) return;
      framesRef.current.push(frame);
      if (hand) {
        handFramesRef.current += 1;
        quietRef.current = 0;
        lastHandAtRef.current = at;
        setSigning(true);
      } else {
        quietRef.current += 1;
        const raised = armRaised(frame?.poseLandmarks);
        const wait = raised === true ? HOLD_MS : raised === false ? END_MS : UNSURE_MS;
        if (quietRef.current >= MIN_QUIET_FRAMES && at - lastHandAtRef.current >= wait) {
          finish();
          return;
        }
      }
      if (framesRef.current.length >= MAX_BUFFER) {
        finish();
        return;
      }
      const now = performance.now();
      if (hand && handFramesRef.current >= MIN_FRAMES && now - lastLiveRef.current >= LIVE_INTERVAL_MS) {
        lastLiveRef.current = now;
        const word = wordRef.current;
        read(framesRef.current.slice(), aspectRef.current).then(
          (result) => {
            if (word === wordRef.current) setLive(result?.text || "");
          },
          () => {}
        );
      }
    },
    [finish, read]
  );

  const reset = useCallback(() => {
    generationRef.current += 1;
    wordRef.current += 1;
    clearBuffer();
    setLive("");
    setSigning(false);
  }, []);

  return { status, error, live, signing, onFrame, finish, reset, dismissError: () => setError(null) };
}
