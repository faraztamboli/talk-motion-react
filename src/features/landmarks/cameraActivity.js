import { useSyncExternalStore } from "react";

/**
 * Which camera streams are live on this page (R-4), so an indicator says "Camera on" from the
 * camera itself, not from which panel is open. useLandmarker registers a stream once its video
 * track is live and releases it when it stops the stream, or when a track ends by itself (the
 * camera unplugged, or the browser took access away).
 */
const live = new Set();
const listeners = new Set();

function emit() {
  listeners.forEach((fn) => fn());
}

export function cameraStarted(stream) {
  if (!stream || live.has(stream)) return;
  live.add(stream);
  (stream.getVideoTracks?.() || []).forEach((track) => track.addEventListener?.("ended", () => cameraStopped(stream)));
  emit();
}

export function cameraStopped(stream) {
  if (live.delete(stream)) emit();
}

export function isCameraLive() {
  return live.size > 0;
}

export function subscribeCamera(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** True while any registered camera stream is live. */
export function useCameraLive() {
  return useSyncExternalStore(subscribeCamera, isCameraLive, () => false);
}
