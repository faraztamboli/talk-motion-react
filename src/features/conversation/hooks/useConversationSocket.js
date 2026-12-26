import { useCallback, useEffect, useRef, useState } from "react";
import { refreshTokens, wsUrl } from "../../../api/http";
import { envelope } from "../protocol";
import { STATES, createSpeechOutbox, spokenId } from "./speechOutbox";

// Close codes from the server (see conversations_ws.py). These mean "don't retry".
// 4426: this page is older than the server's listening rules (audio_intent); reload, don't retry.
export const CLIENT_OUTDATED = 4426;
const ENDED = 4409; // the conversation ended while this page was away
const FINAL_CLOSE_CODES = new Set([1000, 4403, 4404, ENDED, CLIENT_OUTDATED]);
const UNAUTHORIZED = 4401;
const MAX_QUEUE = 50;
// A tap to speak is a decision for this moment. One that waited offline longer than this is not
// sent when the connection comes back: the person is asked again (the server refuses after 15 s).
export const SPEAK_QUEUE_MAX_MS = 10000;
const SPEAK_TYPES = new Set(["speak.confirm"]);
// Words the server has not answered for after this long: the connection is taken to be gone,
// whatever the browser says about it, and a new one is made (REVIEW-R68, R68-W1). Every server
// answers in order, so a slow answer costs a reconnect and never the words.
export const ANSWER_WAIT_MS = 5000;
// From here on the page says that the words are still on their way.
export const SLOW_ANSWER_MS = 1500;
// A server that keeps not answering about the same words: the person is asked instead.
const MAX_ASKS = 2;
const ASK_AGAIN_MS = 1000;
// The words are kept and this device is to play them (REVIEW-R70, A1). No sound after this long:
// the page says so. The server's own voice starts within 1.5 s or hands over to the device's.
export const SOUND_SLOW_MS = 3000;
// How often the connection is tried (every ANSWER_WAIT_MS) while the sound does not come, before
// the person is asked; longer once the server has begun to send it.
const SOUND_WAITS = 3;
const SOUND_WAITS_STARTED = 12;

const noSounds = () => ({ heard: new Set(), started: new Set(), failed: new Set(), playing: new Map() });

export function backoffDelay(attempt, random = Math.random) {
  const base = Math.min(30000, 1000 * 2 ** attempt);
  return base / 2 + random() * (base / 2);
}

/**
 * One WebSocket per participant per conversation, with reconnect.
 *
 * @param {object} opts
 * @param {string} opts.conversationId
 * @param {() => string|null} opts.getToken   token for each (re)connect
 * @param {boolean} opts.canRefresh           refresh the user session on 4401 (not for guests)
 * @param {(msg: object) => void} opts.onMessage
 * @param {(data: ArrayBuffer) => void} opts.onBinary
 * @param {(status: string) => void} opts.onStatus   connecting | open | reconnecting | closed
 * @param {() => void} opts.onOpen            after every successful (re)connect
 * @param {() => {type: string, payload: object}} opts.getHello
 *   the first frame on every (re)connect, sent before anything queued while disconnected, so the
 *   server knows this page and whether its microphone is listening before any queued message
 * @param {(type: string, payload: object) => void} opts.onExpired  a queued speak.confirm that
 *   waited too long and was not sent
 * @param {() => void} opts.onEndedAway   the server refused the connection because the conversation
 *   has ended; there was no `conversation.ended` message, as this page was not connected then
 * @param {(entries: {id: string, payload: object, state: string, slow: boolean}[]) => void} opts.onSpeech
 *   the words a person chose to say that the server has not answered for (speechOutbox.js says
 *   what the states mean); called on every change. Only a speak.confirm with a client_msg_id is
 *   followed.
 */
export default function useConversationSocket({
  conversationId,
  getToken,
  canRefresh = false,
  enabled = true,
  onMessage,
  onBinary,
  onStatus,
  onOpen,
  getHello,
  onExpired,
  onEndedAway,
  onSpeech,
  now = Date.now,
}) {
  const [status, setStatus] = useState("idle");
  const wsRef = useRef(null);
  const queueRef = useRef([]);
  const attemptRef = useRef(0);
  const timerRef = useRef(null);
  const stoppedRef = useRef(false);
  const handlers = useRef({});
  handlers.current = { getToken, onMessage, onBinary, onStatus, onOpen, getHello, onExpired, onEndedAway, onSpeech, now };

  const outboxRef = useRef(null);
  if (!outboxRef.current) outboxRef.current = createSpeechOutbox((entries) => handlers.current.onSpeech?.(entries));
  // About this connection: has the server said hello, does it answer for each message
  // (speak_ack), and what this person is known to have said while we were away.
  // `asked`: the words this connection has already been asked about.
  // `replayed`: the words this connection has been asked to speak again.
  const serverRef = useRef({ known: false, answers: false, said: null, asked: new Set(), replayed: new Set() });
  // The utterances whose sound arrived on this page, whole (`heard`) or in part (`started`), and
  // those this device then could not play (`failed`). `playing`: the words whose sound arrived,
  // until the device has said them.
  const soundsRef = useRef(noSounds());
  const waitsRef = useRef(new Set()); // timers that belong to this connection
  const asksRef = useRef(new Map()); // how often the server was asked about the same words
  const probeRef = useRef(null);
  const dropRef = useRef(() => {});
  const forRef = useRef(conversationId);

  const report = useCallback((next) => {
    setStatus(next);
    handlers.current.onStatus?.(next);
  }, []);

  const wait = useCallback((ms, then) => {
    const timer = setTimeout(() => {
      waitsRef.current.delete(timer);
      then();
    }, ms);
    waitsRef.current.add(timer);
  }, []);
  const stopWaiting = useCallback(() => {
    waitsRef.current.forEach((timer) => clearTimeout(timer));
    waitsRef.current.clear();
    probeRef.current = null;
  }, []);

  /** Send words, with a ping straight after them, and expect an answer (speechOutbox.js). */
  const sendSpeech = useCallback(
    (ws, message) => {
      const id = spokenId(message.payload);
      ws.send(JSON.stringify(message));
      if (!id) return;
      const ping = envelope("ping", {});
      ws.send(JSON.stringify(ping));
      outboxRef.current.sent(id, { messageId: message.id, pingId: ping.id });
      const waitingFor = () => {
        const entry = outboxRef.current.find(id);
        return Boolean(entry && entry.state === STATES.SENDING && !entry.kept && entry.messageId === message.id);
      };
      wait(SLOW_ANSWER_MS, () => waitingFor() && outboxRef.current.slow(id));
      wait(ANSWER_WAIT_MS, () => waitingFor() && dropRef.current(ws));
    },
    [wait]
  );

  /** Ask a server that answers for each message whether it had this one. Speaks nothing. */
  const askAbout = useCallback(
    (ws, id) => {
      const asked = (asksRef.current.get(id) || 0) + 1;
      asksRef.current.set(id, asked);
      if (asked > MAX_ASKS) {
        outboxRef.current.toUnknown(id);
        return;
      }
      ws.send(JSON.stringify(envelope("speak.check", { client_msg_id: id })));
      wait(ANSWER_WAIT_MS, () => outboxRef.current.find(id)?.state === STATES.CHECKING && dropRef.current(ws));
    },
    [wait]
  );

  /** Is this connection alive? Without an answer it is given up. */
  const probe = useCallback(
    (ws) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const ping = envelope("ping", {});
      probeRef.current = ping.id;
      ws.send(JSON.stringify(ping));
      wait(ANSWER_WAIT_MS, () => probeRef.current === ping.id && dropRef.current(ws));
    },
    [wait]
  );

  /** The words are kept and their sound is to come over this connection. */
  const awaitSound = useCallback(
    (ws, id) => {
      const entryNow = () => {
        const entry = outboxRef.current.find(id);
        return entry && entry.state === STATES.SENDING && entry.kept ? entry : null;
      };
      // At once: a connection that went between the answer and the sound is found in time for the
      // words to be spoken over the next one.
      probe(ws);
      wait(SOUND_SLOW_MS, () => entryNow() && outboxRef.current.slow(id));
      const look = (round) =>
        wait(ANSWER_WAIT_MS, () => {
          const entry = entryNow();
          if (!entry) return;
          if (round >= (soundsRef.current.started.has(entry.utteranceId) ? SOUND_WAITS_STARTED : SOUND_WAITS)) {
            outboxRef.current.toUnheard(id);
            return;
          }
          probe(ws);
          look(round + 1);
        });
      look(1);
    },
    [probe, wait]
  );

  /**
   * The server has these words. Were they heard? `sound` is where it sent their sound: nothing
   * from a server that does not say, "others" (the other side's devices), "here" (this
   * connection), "lost" (a connection of this person that is gone, or nobody), "unknown" (the
   * server was started again since: it may have been heard, so it is not repeated by itself).
   */
  const hearKept = useCallback(
    ({ client_msg_id: id, utterance_id: utteranceId, sound }) => {
      const box = outboxRef.current;
      const entry = box.find(id);
      if (!entry) return;
      const sounds = soundsRef.current;
      if (sounds.failed.has(utteranceId)) {
        // The sound, and that this device could not play it, came before this answer.
        box.kept(id, utteranceId);
        box.toUnheard(id, { notPlayed: true });
        return;
      }
      if (!sound || sound === "others" || sounds.heard.has(utteranceId)) {
        if (sounds.heard.has(utteranceId)) sounds.playing.set(utteranceId, { ...entry, utteranceId });
        box.remove(id);
        return;
      }
      const ws = wsRef.current;
      box.kept(id, utteranceId);
      if (sound === "here") {
        awaitSound(ws, id);
        return;
      }
      // Not heard here, and nowhere else. While the moment has not passed it is spoken now, once
      // for this connection; later, and after a reload (this page cannot know what the one before
      // it played), the person is asked.
      const age = entry.recovered || entry.at === null ? null : handlers.current.now() - entry.at;
      if (sound === "lost" && age !== null && age <= SPEAK_QUEUE_MAX_MS && !serverRef.current.replayed.has(id)) {
        serverRef.current.replayed.add(id);
        sendSpeech(ws, envelope("speak.confirm", { ...entry.payload, replay: true, age_ms: Math.round(age) }));
      } else box.toUnheard(id);
    },
    [awaitSound, sendSpeech]
  );

  /** What was in doubt when the last connection was lost, once this one can tell. */
  const settleDoubts = useCallback(() => {
    const ws = wsRef.current;
    const server = serverRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !server.known) return;
    const box = outboxRef.current;
    if (!server.answers) {
      if (server.said === null) return; // the conversation is still being read
      box.lookFor(server.said);
      box.giveUpChecking();
      return;
    }
    box
      .list()
      .filter((e) => e.state === STATES.CHECKING && !server.asked.has(e.id))
      .forEach((e) => {
        server.asked.add(e.id);
        const age = e.recovered || e.at === null ? null : handlers.current.now() - e.at;
        if (age !== null && age <= SPEAK_QUEUE_MAX_MS) {
          sendSpeech(ws, envelope("speak.confirm", { ...e.payload, age_ms: Math.round(age) }));
        } else askAbout(ws, e.id);
      });
  }, [askAbout, sendSpeech]);

  /** What a server message says about the words on their way. True: it was only about them. */
  const hearAnswer = useCallback(
    (message) => {
      const box = outboxRef.current;
      const payload = message?.payload || {};
      if (message?.type === "hello.ack") {
        serverRef.current.known = true;
        serverRef.current.answers = Number(payload.speak_ack) >= 1;
        settleDoubts();
        return false;
      }
      if (message?.type === "pong") {
        if (payload.ref_id && payload.ref_id === probeRef.current) probeRef.current = null;
        if (!serverRef.current.answers) {
          const handled = box.list().find((e) => e.state === STATES.SENDING && e.pingId === payload.ref_id);
          if (handled) box.remove(handled.id);
        }
        return true;
      }
      if (message?.type === "speak.accepted") {
        asksRef.current.delete(payload.client_msg_id);
        hearKept(payload);
        return true;
      }
      if (message?.type === "speak.start") {
        soundsRef.current.started.add(payload.utterance_id);
        return false;
      }
      // All of the sound is here (the page plays it from now on), or the words for this device's
      // own voice are.
      if (message?.type === "speak.done" || message?.type === "speak.fallback") {
        const sounds = soundsRef.current;
        sounds.failed.delete(payload.utterance_id);
        sounds.heard.add(payload.utterance_id);
        const words = box.sounded(payload.utterance_id);
        if (words) sounds.playing.set(payload.utterance_id, words);
        return false;
      }
      if (message?.type === "speak.unknown") {
        const id = payload.client_msg_id;
        if (box.find(id)?.state !== STATES.CHECKING) return true;
        if (payload.pending) {
          const ws = wsRef.current;
          wait(ASK_AGAIN_MS, () => {
            if (ws === wsRef.current && box.find(id)?.state === STATES.CHECKING) askAbout(ws, id);
          });
        } else {
          asksRef.current.delete(id);
          box.toUnsent(id);
        }
        return true;
      }
      if (message?.type === "error" && payload.ref_id) {
        const refused = box.list().find((e) => e.state === STATES.SENDING && e.messageId === payload.ref_id);
        if (!refused) return false;
        const late = payload.code === "speak_stale";
        box.toUnsent(refused.id, { refused: !late });
        return late; // the notice about the words says it already; any other error is shown too
      }
      return false;
    },
    [askAbout, hearKept, settleDoubts, wait]
  );

  useEffect(() => {
    if (forRef.current === conversationId) return;
    // Another conversation: the words of the one before are not shown or sent in it.
    forRef.current = conversationId;
    queueRef.current = [];
    outboxRef.current.clear();
    soundsRef.current = noSounds();
  }, [conversationId]);

  useEffect(() => {
    if (!enabled || !conversationId) return undefined;
    stoppedRef.current = false;

    /** Nothing will be sent any more: words that waited are not said, and the person is told. */
    const closedForGood = () => {
      queueRef.current = queueRef.current.filter(({ message }) => !SPEAK_TYPES.has(message.type));
      outboxRef.current.closed();
    };

    const scheduleReconnect = () => {
      report("reconnecting");
      const delay = backoffDelay(attemptRef.current);
      attemptRef.current += 1;
      timerRef.current = setTimeout(connect, delay);
    };

    /** The browser calls this connection open, but what is sent into it is not answered. */
    dropRef.current = (ws) => {
      if (stoppedRef.current || wsRef.current !== ws) return;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      wsRef.current = null;
      try {
        ws.close();
      } catch {
        // already gone
      }
      stopWaiting();
      outboxRef.current.connectionLost();
      scheduleReconnect();
    };

    function connect() {
      if (stoppedRef.current) return;
      report(attemptRef.current === 0 ? "connecting" : "reconnecting");
      const ws = new WebSocket(wsUrl(`/ws/conversations/${conversationId}`, handlers.current.getToken()));
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

      ws.onopen = () => {
        attemptRef.current = 0;
        serverRef.current = { known: false, answers: false, said: null, asked: new Set(), replayed: new Set() };
        report("open");
        const hello = handlers.current.getHello?.();
        if (hello) ws.send(JSON.stringify(envelope(hello.type, hello.payload)));
        const pending = queueRef.current.splice(0);
        const at = handlers.current.now();
        pending.forEach(({ message, queuedAt }) => {
          if (SPEAK_TYPES.has(message.type)) {
            const age = at - queuedAt;
            if (age > SPEAK_QUEUE_MAX_MS) {
              handlers.current.onExpired?.(message.type, message.payload);
              outboxRef.current.toUnsent(spokenId(message.payload));
              return;
            }
            // The server refuses one that is too old, and ignores a repeat of its client_msg_id.
            message.payload = { ...message.payload, age_ms: Math.round(age) };
            sendSpeech(ws, message);
            return;
          }
          ws.send(JSON.stringify(message));
        });
        handlers.current.onOpen?.();
      };
      ws.onmessage = (event) => {
        if (typeof event.data === "string") {
          try {
            const message = JSON.parse(event.data);
            if (!hearAnswer(message)) handlers.current.onMessage?.(message);
          } catch {
            // ignore malformed frames
          }
        } else {
          handlers.current.onBinary?.(event.data);
        }
      };
      ws.onclose = (event) => {
        wsRef.current = null;
        if (stoppedRef.current) return;
        stopWaiting();
        if (FINAL_CLOSE_CODES.has(event.code)) {
          closedForGood();
          if (event.code === ENDED) handlers.current.onEndedAway?.();
          report("closed");
          return;
        }
        outboxRef.current.connectionLost();
        if (event.code === UNAUTHORIZED) {
          const refused = () => {
            closedForGood();
            report("closed");
          };
          if (!canRefresh) {
            refused();
            return;
          }
          refreshTokens().then(connect, refused);
          return;
        }
        scheduleReconnect();
      };
    }

    connect();

    // The browser says the network is gone: find out now, not when the person next speaks.
    const onOffline = () => probe(wsRef.current);
    window.addEventListener("offline", onOffline);

    return () => {
      stoppedRef.current = true;
      window.removeEventListener("offline", onOffline);
      stopWaiting();
      clearTimeout(timerRef.current);
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        ws.onclose = null;
        ws.close(1000);
      }
      closedForGood();
      report("idle");
    };
  }, [conversationId, enabled, canRefresh, report, hearAnswer, probe, sendSpeech, stopWaiting]);

  /**
   * Send a JSON message; queued while reconnecting (audio is never queued). With queue: false
   * a message that cannot go now is dropped: speech heard while the connection was down is not
   * sent later as if it had just been said.
   */
  const send = useCallback(
    (type, payload = {}, { queue = true } = {}) => {
      const message = envelope(type, payload);
      const ws = wsRef.current;
      const speech = SPEAK_TYPES.has(type);
      const followed = speech && Boolean(spokenId(payload));
      const at = handlers.current.now();
      // `replay` belongs to this one decision: sent again after a lost connection, the words are
      // first asked about, as any others.
      // `not_played` says why, and is only for a server that holds the words said on this device.
      const { replay, not_played: notPlayed, ...words } = payload;
      if (followed && replay && notPlayed) {
        soundsRef.current.failed.delete(outboxRef.current.find(spokenId(payload))?.utteranceId);
      }
      if (ws && ws.readyState === WebSocket.OPEN) {
        if (followed) outboxRef.current.add(words, { state: STATES.SENDING, at });
        if (followed && replay) serverRef.current.replayed.add(spokenId(payload));
        if (speech) sendSpeech(ws, message);
        else ws.send(JSON.stringify(message));
        return true;
      }
      // Words are never dropped because other messages filled the queue.
      if (queue && (speech || queueRef.current.length < MAX_QUEUE)) {
        queueRef.current.push({ message, queuedAt: at });
        if (followed) outboxRef.current.add(words, { state: STATES.QUEUED, at });
      }
      return false;
    },
    [sendSpeech]
  );

  /**
   * Take back messages that are still waiting for the connection (Deaf-first WP15): the ones
   * `match(type, payload)` says yes to. Used when the person has the words said by the device
   * itself, or decides not to say them: what was taken back is never sent, so nothing is said
   * a second time when the connection returns. A message already sent cannot be taken back.
   * @returns {number} how many were taken back
   */
  const cancelQueued = useCallback((match) => {
    const taken = queueRef.current.filter(({ message }) => match(message.type, message.payload));
    queueRef.current = queueRef.current.filter((item) => !taken.includes(item));
    taken.forEach(({ message }) => outboxRef.current.remove(spokenId(message.payload)));
    return taken.length;
  }, []);

  /** The person has dealt with these words (dismissed, took back, had the device say them). */
  const settleSpeech = useCallback(
    (id) => {
      cancelQueued((type, payload) => SPEAK_TYPES.has(type) && spokenId(payload) === id);
      asksRef.current.delete(id);
      outboxRef.current.remove(id);
    },
    [cancelQueued]
  );

  /**
   * Words that were on their way when the page was reloaded (kept by undeliveredStore.js). `over`:
   * the server has refused the connection for good, so nothing can be found out about them.
   */
  const restoreSpeech = useCallback(
    (list, { over = false } = {}) => {
      outboxRef.current.restore(list);
      if (over) outboxRef.current.closed();
      else settleDoubts();
    },
    [settleDoubts]
  );

  /**
   * What this person is known to have said since we were last connected, read from the
   * conversation ([] when it could not be read). Used only with a server that does not answer
   * for each message.
   */
  const heardSince = useCallback(
    (texts) => {
      serverRef.current.said = texts;
      settleDoubts();
    },
    [settleDoubts]
  );

  /** The same, for one utterance of this person that has just arrived. */
  const heardNow = useCallback((text) => {
    if (serverRef.current.known && !serverRef.current.answers) outboxRef.current.lookFor([text]);
  }, []);

  /**
   * This device has said the words of an utterance the server sent it, or could not (its voice
   * failed, or the browser refused the sound). Then nobody heard them, and the person is told.
   */
  const played = useCallback(({ utteranceId, said }) => {
    const sounds = soundsRef.current;
    const words = sounds.playing.get(utteranceId);
    sounds.playing.delete(utteranceId);
    if (said) return;
    sounds.heard.delete(utteranceId);
    sounds.started.delete(utteranceId);
    sounds.failed.add(utteranceId);
    if (words) outboxRef.current.bringBack(words);
  }, []);

  const sendBinary = useCallback((data) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(data);
      return true;
    }
    return false;
  }, []);

  return { status, send, sendBinary, cancelQueued, settleSpeech, restoreSpeech, heardSince, heardNow, played };
}
