import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const said = vi.hoisted(() => []);
vi.mock("./announcer", async (importOriginal) => ({
  ...(await importOriginal()),
  announce: (text, politeness) => said.push([text, politeness]),
}));

import { noticeSeconds, setNoticePolicy, showNotice, wrapMessageApi } from "./notices";
import { readingSeconds } from "./announcer";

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
});
