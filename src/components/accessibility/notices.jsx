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
 * - every text notice is also read out by screen readers (announcer.js), errors assertively.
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
        <button type="button" className="tm-notice-btn tm-notice-close" onClick={() => api.destroy(key)}>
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
    // The same important notice again replaces the open one.
    const key = stays && text ? `tm-notice:${kind}:${text}` : `tm-notice-${++counter}`;
    api.open({ key, type: kind, content: stays || action ? body(api, key, content, action, stays) : content, duration: seconds });
  }
  if (text && (options.announce ?? policy.keep)) announce(text, kind === "error" ? "assertive" : "polite");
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

/** Drop-in for antd's static message.success/info/warning/error. */
export const notices = Object.fromEntries(
  TYPES.map((type) => [type, (content, options) => showNotice(message, type, content, options)])
);

export default notices;
