import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const api = {
  getUserNotifications: vi.fn(),
  markNotificationAsRead: vi.fn(() => Promise.resolve({})),
  markAllNotificationsAsRead: vi.fn(() => Promise.resolve({})),
  deleteNotification: vi.fn(() => Promise.resolve({})),
};
vi.mock("../../hooks/useNotifications", () => ({ default: () => api }));
vi.mock("../../hooks/useMessageApi", () => ({ default: () => ({ contextHolder: null, showMessage: vi.fn() }) }));

import NotificationsPanel from "./NotificationsPanel";

const NOTICES = [
  { id: 1, title: "Class starts soon", message: "ASL 101 at 3 pm", read: false, timestamp: new Date().toISOString() },
  { id: 2, title: "New video", message: "Week 2 is ready", read: true, timestamp: new Date().toISOString() },
];

function renderBell() {
  return render(
    <MemoryRouter>
      <NotificationsPanel />
      <button type="button">After the bell</button>
    </MemoryRouter>
  );
}

describe("NotificationsPanel (the Home bell)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getUserNotifications.mockResolvedValue({ notifications: NOTICES.map((n) => ({ ...n })), unreadCount: 1 });
  });

  it("is a disclosure: says whether it is open and which panel it controls", async () => {
    renderBell();
    const bell = await screen.findByRole("button", { name: "Notifications (1 unread)" });
    expect(bell).toHaveAttribute("aria-expanded", "false");
    const panel = document.getElementById(bell.getAttribute("aria-controls"));
    expect(panel).not.toBeNull();
    expect(panel).not.toBeVisible();
    fireEvent.click(bell);
    expect(bell).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: "Notifications" })).toBe(panel);
    expect(panel).toBeVisible();
  });

  it("puts the panel right after the bell, so Tab reaches its buttons next", async () => {
    renderBell();
    const bell = await screen.findByRole("button", { name: /Notifications/ });
    fireEvent.click(bell);
    const panel = screen.getByRole("region", { name: "Notifications" });
    // Next in document order after the bell, before the rest of the page.
    expect(bell.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const after = screen.getByRole("button", { name: "After the bell" });
    expect(panel.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "Mark all as read" })).toBeVisible());
    // Every control in it has a name.
    expect(screen.getByRole("button", { name: "Mark as read: Class starts soon" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Delete notification: Class starts soon" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Delete notification: New video" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Mark as read: New video" })).toBeNull();
  });

  it("Escape closes it and returns focus to the bell", async () => {
    renderBell();
    const bell = await screen.findByRole("button", { name: /Notifications/ });
    fireEvent.click(bell);
    const del = await screen.findByRole("button", { name: "Delete notification: New video" });
    del.focus();
    fireEvent.keyDown(del, { key: "Escape" });
    expect(bell).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(bell);
  });

  it("closes when focus moves past it, and on a click outside", async () => {
    renderBell();
    const bell = await screen.findByRole("button", { name: /Notifications/ });
    fireEvent.click(bell);
    const after = screen.getByRole("button", { name: "After the bell" });
    fireEvent.blur(bell, { relatedTarget: after });
    expect(bell).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(bell);
    expect(bell).toHaveAttribute("aria-expanded", "true");
    fireEvent.mouseDown(document.body);
    expect(bell).toHaveAttribute("aria-expanded", "false");
  });

  it("after Mark as read, focus moves to the same notice's Delete button, not the page (reviewer, 862cf60)", async () => {
    renderBell();
    fireEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    const mark = await screen.findByRole("button", { name: "Mark as read: Class starts soon" });
    mark.focus();
    fireEvent.click(mark);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark as read: Class starts soon" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete notification: Class starts soon" })));
    expect(screen.getByRole("button", { name: "Notifications" })).toHaveAttribute("aria-expanded", "true");
  });

  it("with two unread and a slow server, focus still moves to that notice's Delete button (reviewer, 3daca7e)", async () => {
    // The answer comes from the network a moment later, as in the browser: React renders the change
    // outside the click. 3daca7e cleared the pending focus on a timer that could run first.
    api.getUserNotifications.mockResolvedValue({
      notifications: [
        { id: 501, title: "Jo Park asked to join", message: "ASL 101", read: false, timestamp: new Date().toISOString() },
        { id: 502, title: "Class starts soon", message: "At 3 pm", read: false, timestamp: new Date().toISOString() },
      ],
      unreadCount: 2,
    });
    api.markNotificationAsRead.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({}), 30)));
    renderBell();
    fireEvent.click(await screen.findByRole("button", { name: "Notifications (2 unread)" }));
    const mark = await screen.findByRole("button", { name: "Mark as read: Jo Park asked to join" });
    mark.focus();
    fireEvent.click(mark);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark as read: Jo Park asked to join" })).toBeNull());
    await new Promise((r) => setTimeout(r, 100));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete notification: Jo Park asked to join" }));
    expect(screen.getByRole("button", { name: "Notifications (1 unread)" })).toHaveAttribute("aria-expanded", "true");
  });

  it("if marking fails, the button stays and a later refresh does not move focus", async () => {
    api.markNotificationAsRead.mockRejectedValueOnce(new Error("offline"));
    renderBell();
    fireEvent.click(await screen.findByRole("button", { name: /Notifications/ }));
    const mark = await screen.findByRole("button", { name: "Mark as read: Class starts soon" });
    mark.focus();
    fireEvent.click(mark);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole("button", { name: "Mark as read: Class starts soon" })).toBeVisible();
    const other = screen.getByRole("button", { name: "Delete notification: New video" });
    other.focus();
    // The server now says it is read (another device): focus stays where the person is.
    api.getUserNotifications.mockResolvedValue({ notifications: NOTICES.map((n) => ({ ...n, read: true })), unreadCount: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark as read: Class starts soon" })).toBeNull());
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "Delete notification: Class starts soon" }));
  });

  it("marks one read with its button, and keeps focus in the panel after a delete", async () => {
    renderBell();
    const bell = await screen.findByRole("button", { name: /Notifications/ });
    fireEvent.click(bell);
    fireEvent.click(await screen.findByRole("button", { name: "Mark as read: Class starts soon" }));
    expect(api.markNotificationAsRead).toHaveBeenCalledWith(1);
    await waitFor(() => expect(screen.getByRole("button", { name: "Notifications" })).toBeVisible());
    fireEvent.click(screen.getByRole("button", { name: "Delete notification: New video" }));
    expect(api.deleteNotification).toHaveBeenCalledWith(2);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Delete notification: New video" })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Notifications" }));
  });
});
