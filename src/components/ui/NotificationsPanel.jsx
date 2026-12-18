import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Badge, List, Button, Empty, Space, Tag, Typography, theme } from "antd";
import { BellOutlined, CheckOutlined, DeleteOutlined } from "@ant-design/icons";
import { Link } from "react-router-dom";
import useNotifications from "../../hooks/useNotifications";
import useMessageApi from "../../hooks/useMessageApi";
import { formatDistanceToNow } from "../../utils/dateUtils";

const { Text } = Typography;

/**
 * The bell on Home and its list of notifications.
 *
 * A disclosure (Deaf-first closure, reviewer's keyboard run on #78 4f2d6b7, 2026-12-17): the bell
 * says whether the list is open (aria-expanded) and which panel it opens (aria-controls). The panel
 * sits right after the bell in the page, so Tab goes from the bell into it. It used to be an antd
 * Dropdown: the panel was a portal at the end of the page, Tab skipped it, and it closed as soon as
 * focus left the bell. Its delete buttons had no name, and the only way to mark one notice read was
 * a mouse click on it.
 *
 * Escape closes the panel and returns to the bell; so does a click outside. Every notice has a named
 * Delete button and, while unread, a named "Mark as read" button. That button goes away once the
 * notice is read, so focus moves to the same notice's Delete button (reviewer, on 862cf60).
 */
export const NotificationsPanel = () => {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const { getUserNotifications, markNotificationAsRead, markAllNotificationsAsRead, deleteNotification } =
    useNotifications();
  const { contextHolder, showMessage } = useMessageApi();
  const { token } = theme.useToken();
  const panelId = `tm-notifications-${useId()}`;
  const headingId = `${panelId}-title`;
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  // A notice whose "Mark as read" button had focus: focus its Delete button once it is read.
  const focusDeleteOf = useRef(null);

  useEffect(() => {
    loadNotifications();
    // Refresh notifications every 30 seconds
    const interval = setInterval(loadNotifications, 30000);
    return () => clearInterval(interval);
  }, []);

  // During the commit that shows the notice as read (a layout effect: no timer can clear the
  // request first; with two unread, 3daca7e's timer did, in Chrome).
  useLayoutEffect(() => {
    const id = focusDeleteOf.current;
    if (id == null) return;
    const target = panelRef.current?.querySelector(`[data-delete-id="${id}"]`);
    if (target && notifications.some((n) => n.id === id && n.read)) {
      focusDeleteOf.current = null;
      target.focus();
    }
  }, [notifications]);

  const close = useCallback((refocus) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  }, []);

  // A click anywhere outside closes the panel (focus stays where the person clicked).
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) close(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, close]);

  const onKeyDown = (e) => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      close(true);
    }
  };

  // Tabbing past the last control (or back before the bell) closes the panel.
  const onBlur = (e) => {
    if (open && e.relatedTarget && !wrapRef.current?.contains(e.relatedTarget)) close(false);
  };

  const loadNotifications = async () => {
    try {
      const res = await getUserNotifications(false, 10);
      setNotifications(res.notifications || []);
      setUnreadCount(res.unreadCount || 0);
    } catch (err) {
      console.error("Error loading notifications:", err);
    } finally {
      setLoading(false);
    }
  };

  // Resolves true once the notice is read, false if marking failed.
  const handleMarkAsRead = async (notificationId) => {
    try {
      await markNotificationAsRead(notificationId);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      return true;
    } catch (err) {
      console.error("Error marking notification as read:", err);
      return false;
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      await markAllNotificationsAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
      showMessage("success", "All notifications marked as read");
      // The button that was pressed is gone now: keep focus in the panel.
      panelRef.current?.focus();
    } catch (err) {
      console.error("Error marking all as read:", err);
      showMessage("error", "Failed to mark all as read");
    }
  };

  const handleDelete = async (notificationId, e) => {
    e.stopPropagation();
    try {
      await deleteNotification(notificationId);
      setNotifications((prev) => prev.filter((n) => n.id !== notificationId));
      showMessage("success", "Notification deleted");
      // The deleted notice's button is gone: keep focus in the panel, not on the page body.
      panelRef.current?.focus();
    } catch (err) {
      console.error("Error deleting notification:", err);
      showMessage("error", "Failed to delete notification");
    }
  };

  const handleNotificationClick = (notification) => {
    if (!notification.read) {
      handleMarkAsRead(notification.id);
    }
  };

  const formatTime = (timestamp) => {
    try {
      return formatDistanceToNow(timestamp, { addSuffix: true });
    } catch {
      return timestamp;
    }
  };

  const panel = (
    <div
      id={panelId}
      ref={panelRef}
      role="region"
      aria-labelledby={headingId}
      tabIndex={-1}
      hidden={!open}
      className="tm-notifications__panel"
      style={{
        position: "absolute",
        top: "100%",
        right: 0,
        zIndex: 1050,
        marginTop: 4,
        width: "min(320px, calc(100vw - 24px))",
        background: token.colorBgElevated,
        borderRadius: token.borderRadiusLG,
        boxShadow: token.boxShadowSecondary,
        textAlign: "start",
      }}
    >
      <div
        style={{
          padding: "12px 16px",
          borderBottom: `1px solid ${token.colorSplit}`,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <Text strong id={headingId}>
          Notifications
        </Text>
        {unreadCount > 0 && (
          <Button type="link" size="small" onClick={handleMarkAllAsRead}>
            Mark all as read
          </Button>
        )}
      </div>
      <div style={{ maxHeight: "350px", overflowY: "auto" }}>
        {loading ? (
          <div style={{ padding: "20px", textAlign: "center" }}>
            <Text type="secondary">Loading...</Text>
          </div>
        ) : notifications.length === 0 ? (
          <Empty
            description="No notifications"
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            style={{ padding: "20px" }}
          />
        ) : (
          <List
            dataSource={notifications}
            renderItem={(notification) => (
              <List.Item
                style={{
                  padding: "12px 16px",
                  backgroundColor: notification.read ? "transparent" : token.colorSuccessBg,
                }}
                onClick={() => handleNotificationClick(notification)}
              >
                <List.Item.Meta
                  title={
                    <Space wrap>
                      <Text strong={!notification.read}>{notification.title}</Text>
                      {!notification.read && <Tag color="green">New</Tag>}
                    </Space>
                  }
                  description={
                    <div>
                      <div style={{ marginBottom: "4px" }}>{notification.message}</div>
                      <div style={{ fontSize: "var(--tm-font-11)", color: token.colorTextDescription }}>
                        {formatTime(notification.timestamp)}
                      </div>
                    </div>
                  }
                />
                <Space size={0}>
                  {!notification.read && (
                    <Button
                      type="text"
                      size="small"
                      icon={<CheckOutlined />}
                      aria-label={`Mark as read: ${notification.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        focusDeleteOf.current = notification.id;
                        // If marking failed, the button stays and a later refresh must not move focus.
                        handleMarkAsRead(notification.id).then((ok) => {
                          if (!ok && focusDeleteOf.current === notification.id) focusDeleteOf.current = null;
                        });
                      }}
                    />
                  )}
                  <Button
                    type="text"
                    size="small"
                    icon={<DeleteOutlined />}
                    aria-label={`Delete notification: ${notification.title}`}
                    data-delete-id={notification.id}
                    onClick={(e) => handleDelete(notification.id, e)}
                    danger
                  />
                </Space>
              </List.Item>
            )}
          />
        )}
      </div>
      {notifications.length > 0 && (
        <div style={{ padding: "8px 16px", borderTop: `1px solid ${token.colorSplit}`, textAlign: "center" }}>
          <Link to="/notifications" style={{ fontSize: "var(--tm-font-12)" }}>
            View all notifications
          </Link>
        </div>
      )}
    </div>
  );

  return (
    <>
      {contextHolder}
      <div
        ref={wrapRef}
        className="tm-notifications"
        style={{ position: "relative", display: "inline-block" }}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      >
        <Badge count={unreadCount} offset={[-5, 5]}>
          <Button
            ref={buttonRef}
            type="text"
            icon={<BellOutlined style={{ fontSize: "20px" }} />}
            style={{ fontSize: "20px" }}
            aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
          />
        </Badge>
        {panel}
      </div>
    </>
  );
};

export default NotificationsPanel;
