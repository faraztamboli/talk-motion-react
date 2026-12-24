import React, { useState, useSyncExternalStore } from "react";
import PropTypes from "prop-types";
import { Button, Drawer, Empty } from "antd";
import { BellOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { clearNoticeHistory, getNoticeHistory, getUnreadNotices, markNoticesRead, subscribeNoticeHistory } from "./notices";

/**
 * The Notices button in the header (Deaf-first WP3, flag `preferences`; review finding P2-5).
 *
 * Notices appear for a while at the top of the page. Someone may look away, read slowly or close
 * one by mistake, and antd only pauses a notice under the mouse. This button lists the last
 * notices of this visit, newest first, with what kind each one is in words (not only a colour or
 * icon), how long ago, and how many times it came. It is a normal button, so it is reached with
 * Tab, and the list opens in a panel that closes with Escape.
 *
 * Nothing is stored: the list is in memory and goes when the page is closed.
 */

const KIND = {
  error: ["notices.kind.error", "Problem"],
  warning: ["notices.kind.warning", "Check"],
  success: ["notices.kind.success", "Done"],
  info: ["notices.kind.info", "Note"],
};

/** Fill {{name}} placeholders the translation left (it does when no translations are loaded). */
const fill = (text, vars) => String(text).replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

function useHistory() {
  const items = useSyncExternalStore(subscribeNoticeHistory, getNoticeHistory, getNoticeHistory);
  const unread = useSyncExternalStore(subscribeNoticeHistory, getUnreadNotices, getUnreadNotices);
  return [items, unread];
}

function ago(t, at, now) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return t("notices.justNow", "just now");
  const m = Math.round(s / 60);
  if (m < 60) return fill(t("notices.minutesAgo", "{{count}} min ago", { count: m }), { count: m });
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function NoticeHistory({ compact = false }) {
  const { t } = useTranslation();
  const [items, unread] = useHistory();
  const [open, setOpen] = useState(false);
  const name = unread
    ? fill(t("notices.buttonUnread", "Notices, {{count}} new", { count: unread }), { count: unread })
    : t("notices.button", "Notices");

  const show = () => {
    setOpen(true);
    markNoticesRead();
  };
  const now = Date.now();

  return (
    <>
      <Button
        className={`tm-launcher-btn tm-notices-btn${compact ? " tm-launcher-btn--compact" : ""}`}
        icon={<BellOutlined aria-hidden="true" />}
        onClick={show}
        aria-label={name}
        title={name}
      >
        {/* The space keeps the words on the button ("Notices 2") inside its name ("Notices, 2 new"). */}
        {compact ? null : <span className="tm-launcher-btn__label">{t("notices.button", "Notices")} </span>}
        {unread ? (
          <span className="tm-notices-count" aria-hidden="true">
            {unread}
          </span>
        ) : null}
      </Button>
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={t("notices.title", "Recent notices")}
        placement="right"
        width={380}
        extra={
          items.length ? (
            <Button onClick={clearNoticeHistory}>{t("notices.clear", "Clear the list")}</Button>
          ) : null
        }
      >
        {items.length === 0 ? (
          <Empty description={t("notices.empty", "No notices yet. Messages such as \"Saved.\" or a problem will be listed here.")} />
        ) : (
          <ol className="tm-notices-list">
            {items.map((n) => {
              const [key, fallback] = KIND[n.type] || KIND.info;
              return (
                <li key={n.id} className={`tm-notices-item tm-notices-item--${n.type}`}>
                  <span className="tm-notices-kind">{t(key, fallback)}</span>
                  <span className="tm-notices-text">{n.text}</span>
                  <span className="tm-notices-meta">
                    {ago(t, n.at, now)}
                    {n.count > 1 ? ` · ${fill(t("notices.times", "{{count}} times", { count: n.count }), { count: n.count })}` : ""}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </Drawer>
    </>
  );
}

NoticeHistory.propTypes = {
  compact: PropTypes.bool,
};
