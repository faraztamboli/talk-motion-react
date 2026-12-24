import React from "react";
import { message } from "antd";
import i18n from "i18next";
import { announce, readingSeconds } from "./announcer";

const closeLabel = () => (i18n.isInitialized ? i18n.t("notices.close", "Close") : "Close");

/**
 * Notices ("Saved.", "We couldn't save that."): one policy for every screen (Deaf-first WP3).
 *
 * A longer timeout alone does not make a notice readable for everyone: someone may look away,
 * read slowly, zoom in or use a switch. So, with the preferences flag on:
 * - errors and warnings stay until the person closes them (a Close button in the notice);
 * - a notice with an action ("Try again") stays until the action is used or the notice closed;
 * - other notices close after a reading time (readingSeconds), or stay until closed when the
 *   person chose "Keep notices until I close them" (accessibility.notices);
 * - the same error again replaces the open one instead of stacking a copy;
 * - every text notice is also read out by screen readers (announcer.js), errors assertively; the
 *   same text again within REPEAT_MS (two parts of a screen reporting one failure) is read once;
 * - the last HISTORY_SIZE notices are kept for this visit, in memory only, and listed by the
 *   Notices button in the header (NoticeHistory.jsx), so a notice that was missed, closed or
 *   timed out can be read again with the keyboard, without hovering. A repeat updates its entry
 *   ("3 times") instead of adding copies.
 *
 * Without the flag nothing changes: static calls behave as antd's message.* did (3 s), and the
 * useMessageApi hook keeps its reading time.
 *
 * PreferencesSync keeps the policy in step with the flag and the person's choice.
 */

let policy = { keep: false, untilClosed: false };

export function setNoticePolicy(next) {
  policy = { ...policy, ...next };
}

export function getNoticePolicy() {
  return policy;
}

const TYPES = ["success", "info", "warning", "error"];
const important = (type) => type === "error" || type === "warning";
const asText = (body) => (typeof body === "string" || typeof body === "number" ? String(body) : "");

/**
 * Seconds a notice stays: 0 means until closed. `fallback` is used without the flag.
 */
export function noticeSeconds(type, text, { action = false, fallback } = {}, current = policy) {
  if (!current.keep) return fallback;
  if (important(type) || action || current.untilClosed) return 0;
  return readingSeconds(text, type);
}

let counter = 0;

// ---------- Recent notices (this visit only, never stored) ----------
export const HISTORY_SIZE = 20;
export const REPEAT_MS = 1500;
let history = [];
let unread = 0;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

/** The recent notices, newest first: [{ id, type, text, at, count, fresh }]. "New" counts entries
 * not yet seen, so a notice repeated three times is one new entry (browser check, 2026-12-16). */
export const getNoticeHistory = () => history;
export const getUnreadNotices = () => unread;
export function subscribeNoticeHistory(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
export function markNoticesRead() {
  if (!unread) return;
  unread = 0;
  history = history.map((h) => (h.fresh ? { ...h, fresh: false } : h));
  emit();
}
export function clearNoticeHistory() {
  history = [];
  unread = 0;
  emit();
}

function remember(type, text, now) {
  const [top, ...rest] = history;
  if (top && top.type === type && top.text === text) {
    if (!top.fresh) unread += 1;
    history = [{ ...top, at: now, count: top.count + 1, fresh: true }, ...rest];
  } else {
    history = [{ id: ++counter, type, text, at: now, count: 1, fresh: true }, ...history].slice(0, HISTORY_SIZE);
    unread = history.filter((h) => h.fresh).length;
  }
  emit();
}

let lastSpoken = { text: null, at: 0 };
function speak(text, kind, now) {
  if (lastSpoken.text === text && now - lastSpoken.at < REPEAT_MS) return;
  lastSpoken = { text, at: now };
  announce(text, kind === "error" ? "assertive" : "polite");
}

/** For tests. */
export function resetNoticesForTests() {
  history = [];
  unread = 0;
  lastSpoken = { text: null, at: 0 };
  emit();
}

/**
 * After a notice's Close button, focus would fall to the page's start (the notice is gone). It
 * goes to the header's Notices button instead, where the same notice can be read again
 * (independent review, 2026-12-16).
 */
function focusNoticesButton() {
  const buttons = [...document.querySelectorAll(".tm-notices-btn")];
  (buttons.find((b) => b.offsetParent !== null) || buttons[0])?.focus();
}

function body(api, key, content, action, closable) {
  return (
    <span className="tm-notice">
      <span className="tm-notice-text">{content}</span>
      {action && (
        <button
          type="button"
          className="tm-notice-btn tm-notice-action"
          onClick={() => {
            api.destroy(key);
            action.onClick?.();
          }}
        >
          {action.label}
        </button>
      )}
      {closable && (
        <button
          type="button"
          className="tm-notice-btn tm-notice-close"
          onClick={() => {
            api.destroy(key);
            focusNoticesButton();
          }}
        >
          {closeLabel()}
        </button>
      )}
    </span>
  );
}

/**
 * Show a notice through `api` (antd's static message or a message.useMessage() instance).
 * options.action: { label, onClick }. options.fallback: seconds without the flag (undefined:
 * antd's default).
 */
export function showNotice(api, type, content, options = {}) {
  const kind = TYPES.includes(type) ? type : "info";
  const text = asText(content);
  const action = options.action || null;
  const seconds = noticeSeconds(kind, text, { action: Boolean(action), fallback: options.fallback });
  if (!policy.keep) {
    api.open({ type: kind, content, ...(seconds === undefined ? {} : { duration: seconds }) });
  } else {
    const stays = seconds === 0;
    // The same notice again replaces the open one (and restarts its time) instead of stacking a
    // copy under it.
    const key = text ? `tm-notice:${kind}:${text}` : `tm-notice-${++counter}`;
    api.open({ key, type: kind, content: stays || action ? body(api, key, content, action, stays) : content, duration: seconds });
  }
  const now = Date.now();
  if (text && policy.keep) remember(kind, text, now);
  if (text && (options.announce ?? policy.keep)) speak(text, kind, now);
}

/** A config object such as { content, key, duration } rather than the content itself. */
const isConfig = (arg) => arg !== null && typeof arg === "object" && !React.isValidElement(arg) && "content" in arg;

/**
 * Wrap a message.useMessage() api: without the flag every call goes to antd unchanged; with it,
 * success/info/warning/error/open follow the notice policy above. Other methods pass through.
 */
export function wrapMessageApi(raw) {
  const route = (type, first, rest) => {
    if (!policy.keep) return raw[type](first, ...rest);
    const content = isConfig(first) ? first.content : first;
    return showNotice(raw, type, content);
  };
  const api = Object.create(raw);
  TYPES.forEach((type) => {
    api[type] = (first, ...rest) => route(type, first, rest);
  });
  api.open = (cfg) => {
    if (!policy.keep || !cfg || !TYPES.includes(cfg.type)) return raw.open(cfg);
    return showNotice(raw, cfg.type, cfg.content);
  };
  return api;
}

/** Drop-in for antd's message.useMessage(): [api, contextHolder]. */
export function useNotices(config) {
  const [raw, holder] = message.useMessage(config);
  const api = React.useMemo(() => wrapMessageApi(raw), [raw]);
  return [api, holder];
}

/**
 * Drop-in for antd's static message.success/info/warning/error. Like antd's, the first argument
 * is the content or a config object ({ content, duration }); the duration is used without the
 * flag, and with it the notice policy decides.
 */
export const notices = Object.fromEntries(
  TYPES.map((type) => [
    type,
    (content, options) =>
      isConfig(content)
        ? showNotice(message, type, content.content, { fallback: content.duration, ...options })
        : showNotice(message, type, content, options),
  ])
);

export default notices;
