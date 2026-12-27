import { useCallback, useEffect, useRef } from "react";
import { speechIdHex } from "../protocol";

/**
 * Plays speech the server sends to this device, one utterance at a time:
 *   speak.start {speech_id, mime_type}  -> binary chunks prefixed with speech_id -> speak.done
 *   speak.fallback {text}               -> the browser's own speechSynthesis
 *     (also after speak.start, when the server's voice broke off: the sound so far is dropped)
 * onStart/onEnd drive the visual "speaking for you" indicator.
 * onResult({utteranceId, said}) tells whether words the server sent were heard: the device's voice
 * can fail, or the browser can refuse the sound, and only this device knows (REVIEW-R71).
 */
/**
 * A voice that runs on the device. Some browsers offer network voices (for example Chrome's
 * "Google" voices on desktop), which send the text to the browser maker.
 */
export function pickLocalVoice(voices, lang) {
  const local = (voices || []).filter((v) => v.localService);
  const base = String(lang || "").slice(0, 2).toLowerCase();
  return (
    local.find((v) => v.default && String(v.lang).toLowerCase().startsWith(base)) ||
    local.find((v) => String(v.lang).toLowerCase() === String(lang).toLowerCase()) ||
    local.find((v) => String(v.lang).toLowerCase().startsWith(base)) ||
    null
  );
}

export default function useTTSPlayer({ lang = "en-US", onStart, onEnd, onResult, localVoiceOnly = false } = {}) {
  const buffers = useRef(new Map());
  const queue = useRef([]);
  const playing = useRef(false);
  const audioRef = useRef(null);
  const gone = useRef(false); // the page was left: a voice cut off by that has nothing to report
  const callbacks = useRef({});
  // Read at play time: private mode is known only after hello.ack, and the language may not
  // change, so memoized callbacks must not capture the first render's value.
  callbacks.current = { onStart, onEnd, onResult, localVoiceOnly };

  const playNext = useCallback(() => {
    const item = queue.current.shift();
    if (!item) {
      playing.current = false;
      return;
    }
    playing.current = true;
    callbacks.current.onStart?.({ utteranceId: item.utteranceId, text: item.text });

    // `said`: whether the words were heard, for the one who asked to be told (item.onResult).
    let finished = false;
    const done = (said) => {
      if (finished) return; // a voice may report both an error and an end
      finished = true;
      if (gone.current) return;
      item.onResult?.(said);
      if (item.utteranceId != null) callbacks.current.onResult?.({ utteranceId: item.utteranceId, said });
      callbacks.current.onEnd?.({ utteranceId: item.utteranceId });
      playNext();
    };

    const synthesize = () => {
      const synth = globalThis.speechSynthesis;
      if (!synth || !item.text || typeof SpeechSynthesisUtterance === "undefined") {
        done(false);
        return;
      }
      const utterance = new SpeechSynthesisUtterance(item.text);
      utterance.lang = lang;
      if (callbacks.current.localVoiceOnly || item.localVoiceOnly) {
        const voice = pickLocalVoice(synth.getVoices?.(), lang);
        if (!voice) {
          done(false); // no on-device voice: the words stay on screen instead
          return;
        }
        utterance.voice = voice;
      }
      utterance.onend = () => done(true);
      utterance.onerror = () => done(false);
      synth.speak(utterance);
    };

    if (item.blob) {
      const url = URL.createObjectURL(item.blob);
      const audio = audioRef.current || new Audio();
      audioRef.current = audio;
      // One end for this sound. A browser that cannot read it reports an error and refuses to play
      // as well; the words went to the device's voice for each of the two, twice (REVIEW-R77, W2).
      let over = false;
      const once = (next) => () => {
        if (over) return;
        over = true;
        URL.revokeObjectURL(url);
        next();
      };
      const onDevice = once(synthesize);
      audio.onended = once(() => done(true));
      audio.onerror = onDevice;
      audio.src = url;
      audio.play().catch(onDevice);
    } else {
      synthesize();
    }
  }, [lang]);

  const enqueue = useCallback(
    (item) => {
      queue.current.push(item);
      if (!playing.current) playNext();
    },
    [playNext]
  );

  const begin = useCallback(({ speech_id: speechId, mime_type: mime, utterance_id: utteranceId }) => {
    buffers.current.set(speechIdHex(speechId), { mime: mime || "audio/mpeg", chunks: [], utteranceId });
  }, []);

  const chunk = useCallback((data) => {
    const bytes = new Uint8Array(data);
    if (bytes.length <= 16) return;
    const entry = buffers.current.get(speechIdHex(bytes));
    if (entry && !entry.dropped) entry.chunks.push(bytes.slice(16));
  }, []);

  const end = useCallback(
    ({ speech_id: speechId, text, utterance_id: utteranceId }) => {
      const id = speechIdHex(speechId);
      const entry = buffers.current.get(id);
      buffers.current.delete(id);
      if (entry?.dropped) return; // these words were handed to the device's voice already
      if (entry?.chunks.length) {
        enqueue({ blob: new Blob(entry.chunks, { type: entry.mime }), text, utteranceId });
      } else {
        enqueue({ text, utteranceId });
      }
    },
    [enqueue]
  );

  const speakText = useCallback(
    ({ text, utterance_id: utteranceId }) => {
      // Half of these words may be here already, from a server voice that broke off. Whatever
      // still comes of that sound, its end included, is not played.
      buffers.current.forEach((entry) => {
        if (entry.utteranceId === utteranceId) Object.assign(entry, { chunks: [], dropped: true });
      });
      enqueue({ text, utteranceId });
    },
    [enqueue]
  );

  /**
   * Say words with the device's own voice, with no server in it (Deaf-first WP15: there is no
   * connection). Only a voice that runs on the device is used: with no connection a network
   * voice would say nothing, and the words would go to the browser's maker when it returns.
   * `onResult(true)` when the voice finished, `onResult(false)` when the device could not say it.
   */
  const sayOnDevice = useCallback(
    (text, onResult) => enqueue({ text, utteranceId: null, localVoiceOnly: true, onResult }),
    [enqueue]
  );

  /** Call from a tap: mobile browsers only allow audio after a user gesture. */
  const unlock = useCallback(() => {
    if (!audioRef.current && typeof Audio !== "undefined") audioRef.current = new Audio();
    const synth = globalThis.speechSynthesis;
    if (synth && !synth.speaking && typeof SpeechSynthesisUtterance !== "undefined") {
      const silent = new SpeechSynthesisUtterance(" ");
      silent.volume = 0;
      synth.speak(silent);
    }
  }, []);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      queue.current = [];
      globalThis.speechSynthesis?.cancel?.();
      audioRef.current?.pause?.();
    };
  }, []);

  return { begin, chunk, end, speakText, sayOnDevice, unlock };
}
