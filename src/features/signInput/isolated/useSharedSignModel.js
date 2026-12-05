import { useCallback, useEffect, useRef, useState } from "react";
import { loadModel } from "../fingerspell/onnxModel";
import { sequenceFeatures } from "./features";

/** The k most likely signs: [{ word, confidence }], most likely first. */
export function topPredictions(probs, labels, k = 3) {
  const order = Array.from(probs.keys()).sort((a, b) => probs[b] - probs[a]);
  return order.slice(0, k).map((i) => ({ word: labels[i], confidence: probs[i] }));
}

/**
 * One sign's frames ([{ t, data }] from the segmenter, or plain web frames) -> predictions.
 * [] when no hand was found in any frame.
 */
export async function predictSign(model, frames, aspect, labels) {
  const web = frames.map((f) => (f && f.data !== undefined ? f.data : f));
  const { features, frames: n } = sequenceFeatures(web, aspect);
  if (!n) return [];
  const { output } = await model.run(features, n);
  return topPredictions(output, labels);
}

/**
 * A shared isolated-sign model from the registry (kind "signs"), run in the browser.
 * status: "off" (no entry) | "loading" | "ready" | "failed".
 *
 *   const shared = useSharedSignModel(entry);
 *   useSignRecognizer({ sharedModel: entry ? shared : null, ... });
 */
export default function useSharedSignModel(entry, load = loadModel) {
  const [status, setStatus] = useState(entry ? "loading" : "off");
  const modelRef = useRef(null);
  const labels = entry?.labels || [];
  const labelsRef = useRef(labels);
  labelsRef.current = labels;
  // The entry object may be rebuilt on every fetch; the file it names is what matters.
  const entryRef = useRef(entry);
  entryRef.current = entry;
  const loadRef = useRef(load);
  loadRef.current = load;
  const fileKey = entry ? `${entry.sha256 || ""}|${entry.url || ""}` : null;

  useEffect(() => {
    modelRef.current = null;
    const current = entryRef.current;
    if (!fileKey || !current) {
      setStatus("off");
      return undefined;
    }
    let cancelled = false;
    setStatus("loading");
    loadRef.current(current).then(
      (model) => {
        if (cancelled) return;
        modelRef.current = model;
        setStatus("ready");
      },
      (err) => {
        if (cancelled) return;
        console.warn("shared sign model failed to load", err);
        setStatus("failed");
      }
    );
    return () => {
      cancelled = true;
    };
  }, [fileKey]);

  const predict = useCallback(async (frames, aspect = 1) => {
    if (!modelRef.current) throw new Error("Sign recognition is still loading.");
    return predictSign(modelRef.current, frames, aspect, labelsRef.current);
  }, []);

  return {
    status,
    ready: status === "ready",
    predict,
    labels,
    version: entry?.version || null,
    thresholds: entry?.thresholds || {},
  };
}
