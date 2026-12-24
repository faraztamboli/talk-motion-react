import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const said = vi.hoisted(() => []);
vi.mock("./announcer", async (importOriginal) => ({
  ...(await importOriginal()),
  announce: (text, politeness) => said.push([text, politeness]),
}));

import {
  REPEAT_MS,
  getNoticeHistory,
  getUnreadNotices,
  markNoticesRead,
  noticeSeconds,
  notices,
  resetNoticesForTests,
  setNoticePolicy,
  showNotice,
  wrapMessageApi,
} from "./notices";
import { message } from "antd";
import { readingSeconds } from "./announcer";
import NoticeHistory from "./NoticeHistory";

function fakeApi() {
  const open = [];
  return {
    open: vi.fn((cfg) => {
      const i = open.findIndex((o) => cfg.key && o.key === cfg.key);
      if (i >= 0) open[i] = cfg;
      else open.push(cfg);
    }),
    destroy: vi.fn((key) => {
      const i = open.findIndex((o) => o.key === key);
      if (i >= 0) open.splice(i, 1);
    }),
    shown: open,
  };
}

beforeEach(() => {
  said.length = 0;
  resetNoticesForTests();
});
afterEach(() => setNoticePolicy({ keep: false, untilClosed: false }));

describe("notices without the preferences flag", () => {
  it("behave exactly as before: antd's own timing, no extra buttons", () => {
    const api = fakeApi();
    showNotice(api, "error", "We couldn't save that.");
    expect(api.open).toHaveBeenCalledWith({ type: "error", content: "We couldn't save that." });
    showNotice(api, "success", "Saved.", { fallback: 4 });
    expect(api.open).toHaveBeenLastCalledWith({ type: "success", content: "Saved.", duration: 4 });
    expect(said).toEqual([]);
  });
});

describe("screens with their own message.useMessage() (useNotices)", () => {
  function rawApi() {
    const calls = [];
    const api = fakeApi();
    for (const type of ["success", "info", "warning", "error"]) api[type] = (...args) => calls.push([type, ...args]);
    return { api, calls };
  }

  it("pass every call to antd unchanged without the flag", () => {
    const { api, calls } = rawApi();
    const wrapped = wrapMessageApi(api);
    wrapped.error("Could not save.", 6);
    wrapped.open({ type: "warning", content: "Careful", duration: 2 });
    expect(calls).toEqual([["error", "Could not save.", 6]]);
    expect(api.open).toHaveBeenCalledWith({ type: "warning", content: "Careful", duration: 2 });
    expect(said).toEqual([]);
  });

  it("follow the notice policy with the flag: errors stay until closed, and are read out", () => {
    setNoticePolicy({ keep: true, untilClosed: false });
    const { api, calls } = rawApi();
    const wrapped = wrapMessageApi(api);
    wrapped.error("Could not save.", 3);
    wrapped.open({ type: "warning", content: "Signed out", duration: 2 });
    wrapped.success({ content: "Saved.", key: "k" });
    expect(calls).toEqual([]);
    const [err, warn, ok] = api.shown;
    expect(err.duration).toBe(0);
    expect(warn.duration).toBe(0);
    expect(ok.duration).toBeGreaterThan(0);
    expect(said.map(([text]) => text)).toEqual(["Could not save.", "Signed out", "Saved."]);
  });
});

describe("notices with the preferences flag (WP3)", () => {
  beforeEach(() => setNoticePolicy({ keep: true, untilClosed: false }));

  it("keeps errors and warnings until the person closes them", () => {
    const api = fakeApi();
    showNotice(api, "error", "We couldn't save that.");
    const [cfg] = api.shown;
    expect(cfg.duration).toBe(0);
    render(<>{cfg.content}</>);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(api.destroy).toHaveBeenCalledWith(cfg.key);
    expect(api.shown).toEqual([]);
    expect(said).toEqual([["We couldn't save that.", "assertive"]]);
  });

  it("replaces an open error with the same one instead of stacking copies", () => {
    const api = fakeApi();
    showNotice(api, "warning", "You're offline.");
    showNotice(api, "warning", "You're offline.");
    expect(api.shown).toHaveLength(1);
  });

  it("keeps a notice with an action until the action is used", () => {
    const api = fakeApi();
    const retry = vi.fn();
    showNotice(api, "info", "Not sent.", { action: { label: "Try again", onClick: retry } });
    const [cfg] = api.shown;
    expect(cfg.duration).toBe(0);
    render(<>{cfg.content}</>);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
    expect(api.shown).toEqual([]);
  });

  it("gives other notices time to read them, or keeps them when the person chose that", () => {
    const text = "Your settings are saved on this device and your account.";
    expect(noticeSeconds("success", text)).toBe(readingSeconds(text, "success"));
    expect(noticeSeconds("success", text)).toBeGreaterThan(3);
    setNoticePolicy({ untilClosed: true });
    expect(noticeSeconds("success", text)).toBe(0);
    const api = fakeApi();
    showNotice(api, "success", "Saved.");
    render(<>{api.shown[0].content}</>);
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("reads every text notice out, politely unless it is an error", () => {
    showNotice(fakeApi(), "success", "Saved.");
    showNotice(fakeApi(), "error", "Not saved.");
    expect(said).toEqual([["Saved.", "polite"], ["Not saved.", "assertive"]]);
  });

  it("reads the same notice once when two parts of a screen report it together, and again later", () => {
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(1_000_000);
    showNotice(fakeApi(), "error", "Not saved.");
    showNotice(fakeApi(), "error", "Not saved.");
    expect(said).toEqual([["Not saved.", "assertive"]]);
    now.mockReturnValue(1_000_000 + REPEAT_MS + 1); // a retry that failed again is news
    showNotice(fakeApi(), "error", "Not saved.");
    expect(said).toHaveLength(2);
    now.mockRestore();
  });

  it("keeps the recent notices for this visit, newest first, a repeat counted on its entry", () => {
    showNotice(fakeApi(), "success", "Saved.");
    showNotice(fakeApi(), "error", "Not sent.");
    showNotice(fakeApi(), "error", "Not sent.");
    const [first, second] = getNoticeHistory();
    expect(first).toMatchObject({ type: "error", text: "Not sent.", count: 2 });
    expect(second).toMatchObject({ type: "success", text: "Saved.", count: 1 });
    expect(getNoticeHistory()).toHaveLength(2);
    expect(getUnreadNotices()).toBe(2); // entries not yet seen, not notices shown
  });

  it("counts a notice repeated after the list was read as new again", () => {
    showNotice(fakeApi(), "success", "Request sent.");
    showNotice(fakeApi(), "success", "Request sent.");
    expect(getUnreadNotices()).toBe(1);
    markNoticesRead();
    expect(getUnreadNotices()).toBe(0);
    showNotice(fakeApi(), "success", "Request sent.");
    expect(getUnreadNotices()).toBe(1);
    expect(getNoticeHistory()[0]).toMatchObject({ count: 3 });
  });

  it("replaces an open notice with the same words instead of stacking a copy (browser check)", () => {
    const api = fakeApi();
    showNotice(api, "success", "Request sent to the teacher.");
    showNotice(api, "success", "Request sent to the teacher.");
    const keys = () => api.open.mock.calls.map(([cfg]) => cfg.key);
    expect(keys()[0]).toBe(keys()[1]);
    expect(api.shown).toHaveLength(1);
    showNotice(api, "success", "Something else.");
    expect(keys()[2]).not.toBe(keys()[0]);
    expect(api.shown).toHaveLength(2);
  });
});

describe("the Notices button: notices can be read again with the keyboard (review P2-5)", () => {
  beforeEach(() => setNoticePolicy({ keep: true, untilClosed: false }));

  it("lists the recent notices with their kind in words; Escape closes the list", async () => {
    render(<NoticeHistory />);
    showNotice(fakeApi(), "error", "We couldn't send that.");
    showNotice(fakeApi(), "success", "Saved.");
    const button = await screen.findByRole("button", { name: "Notices, 2 new" });
    button.focus();
    expect(document.activeElement).toBe(button); // a plain button: reached with Tab
    fireEvent.click(button);
    const items = await screen.findAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Done");
    expect(items[0]).toHaveTextContent("Saved.");
    expect(items[1]).toHaveTextContent("Problem");
    expect(items[1]).toHaveTextContent("We couldn't send that.");
    expect(screen.getByRole("button", { name: "Notices" })).toBeInTheDocument(); // read now
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape", keyCode: 27 });
    await vi.waitFor(() => expect(document.querySelector(".ant-drawer-open")).toBeNull());
  });

  it("after a notice's Close button, focus goes to the Notices button (review: it fell to the page)", async () => {
    render(<NoticeHistory />);
    const api = fakeApi();
    showNotice(api, "error", "We couldn't send that.");
    render(<>{api.shown[0].content}</>);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(api.destroy).toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Notices/ }));
  });

  it("keeps nothing without the preferences flag", () => {
    setNoticePolicy({ keep: false });
    showNotice(fakeApi(), "error", "Not saved.");
    expect(getNoticeHistory()).toEqual([]);
  });
});

describe("static notices (notices.info and the others)", () => {
  it("take a config object like antd's, so the search's hint is shown (WP6, Journey K)", () => {
    const open = vi.spyOn(message, "open").mockImplementation(() => {});
    try {
      notices.info({ content: "Use Text size at the top.", duration: 8 });
      expect(open).toHaveBeenLastCalledWith({ type: "info", content: "Use Text size at the top.", duration: 8 });
      setNoticePolicy({ keep: true, untilClosed: false });
      notices.info({ content: "Use Text size at the top.", duration: 8 });
      expect(open.mock.lastCall[0]).toMatchObject({ type: "info", content: "Use Text size at the top." });
      expect(getNoticeHistory()[0].text).toBe("Use Text size at the top.");
    } finally {
      open.mockRestore();
    }
  });
});
