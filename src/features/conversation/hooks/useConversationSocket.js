import { useCallback, useEffect, useRef, useState } from "react";
import { refreshTokens, wsUrl } from "../../../api/http";
import { envelope } from "../protocol";

// Close codes from the server (see conversations_ws.py). These mean "don't retry".
// 4426: this page is older than the server's listening rules (audio_intent); reload, don't retry.
export const CLIENT_OUTDATED = 4426;
const FINAL_CLOSE_CODES = new Set([1000, 4403, 4404, 4409, CLIENT_OUTDATED]);
const UNAUTHORIZED = 4401;
const MAX_QUEUE = 50;
// A tap to speak is a decision for this moment. One that waited offline longer than this is not
// sent when the connection comes back: the person is asked again (the server refuses after 15 s).
export const SPEAK_QUEUE_MAX_MS = 10000;
const SPEAK_TYPES = new Set(["speak.confirm"]);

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
  now = Date.now,
}) {
  const [status, setStatus] = useState("idle");
  const wsRef = useRef(null);
  const queueRef = useRef([]);
  const attemptRef = useRef(0);
  const timerRef = useRef(null);
  const stoppedRef = useRef(false);
  const handlers = useRef({});
  handlers.current = { getToken, onMessage, onBinary, onStatus, onOpen, getHello, onExpired, now };

  const report = useCallback((next) => {
    setStatus(next);
    handlers.current.onStatus?.(next);
  }, []);

  useEffect(() => {
    if (!enabled || !conversationId) return undefined;
    stoppedRef.current = false;

    const scheduleReconnect = () => {
      report("reconnecting");
      const wait = backoffDelay(attemptRef.current);
      attemptRef.current += 1;
      timerRef.current = setTimeout(connect, wait);
    };

    function connect() {
      if (stoppedRef.current) return;
      report(attemptRef.current === 0 ? "connecting" : "reconnecting");
      const ws = new WebSocket(wsUrl(`/ws/conversations/${conversationId}`, handlers.current.getToken()));
      ws.binaryType = "arraybuffer";
      wsRef.current = ws;

      ws.onopen = () => {
        attemptRef.current = 0;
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
              return;
            }
            // The server refuses one that is too old, and ignores a repeat of its client_msg_id.
            message.payload = { ...message.payload, age_ms: Math.round(age) };
          }
          ws.send(JSON.stringify(message));
        });
        handlers.current.onOpen?.();
      };
      ws.onmessage = (event) => {
        if (typeof event.data === "string") {
          try {
            handlers.current.onMessage?.(JSON.parse(event.data));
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
        if (FINAL_CLOSE_CODES.has(event.code)) {
          report("closed");
          return;
        }
        if (event.code === UNAUTHORIZED) {
          if (!canRefresh) {
            report("closed");
            return;
          }
          refreshTokens().then(connect, () => report("closed"));
          return;
        }
        scheduleReconnect();
      };
    }

    connect();
    return () => {
      stoppedRef.current = true;
      clearTimeout(timerRef.current);
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws) {
        ws.onclose = null;
        ws.close(1000);
      }
      report("idle");
    };
  }, [conversationId, enabled, canRefresh, report]);

  /**
   * Send a JSON message; queued while reconnecting (audio is never queued). With queue: false
   * a message that cannot go now is dropped: speech heard while the connection was down is not
   * sent later as if it had just been said.
   */
  const send = useCallback((type, payload = {}, { queue = true } = {}) => {
    const message = envelope(type, payload);
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
      return true;
    }
    if (queue && queueRef.current.length < MAX_QUEUE) {
      queueRef.current.push({ message, queuedAt: handlers.current.now() });
    }
    return false;
  }, []);

  /**
   * Take back messages that are still waiting for the connection (Deaf-first WP15): the ones
   * `match(type, payload)` says yes to. Used when the person has the words said by the device
   * itself, or decides not to say them: what was taken back is never sent, so nothing is said
   * a second time when the connection returns. A message already sent cannot be taken back.
   * @returns {number} how many were taken back
   */
  const cancelQueued = useCallback((match) => {
    const before = queueRef.current.length;
    queueRef.current = queueRef.current.filter(({ message }) => !match(message.type, message.payload));
    return before - queueRef.current.length;
  }, []);

  const sendBinary = useCallback((data) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(data);
      return true;
    }
    return false;
  }, []);

  return { status, send, sendBinary, cancelQueued };
}
