import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const open = vi.fn();
vi.mock("antd", () => ({ message: { useMessage: () => [{ open }, null] } }));

import useMessageApi from "./useMessageApi";
import { ANNOUNCER_IDS, ANNOUNCE_DELAY_MS, ensureAnnouncer } from "../components/accessibility/announcer";

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = "";
  ensureAnnouncer();
  open.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("useMessageApi", () => {
  it("keeps a notice up long enough to read it, longer for errors", () => {
    const { result } = renderHook(() => useMessageApi());
    act(() => result.current.showMessage("success", "Saved."));
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ type: "success", content: "Saved.", duration: 4 }));
    act(() => result.current.showMessage("error", "We couldn't save that. Please try again."));
    expect(open.mock.lastCall[0].duration).toBe(8);
    const long = "Your video is saved, but the captions could not be uploaded because the connection dropped. They are kept on this device.";
    act(() => result.current.showMessage("warning", long));
    expect(open.mock.lastCall[0].duration).toBeGreaterThan(8);
  });

  it("tells screen readers through the lasting live regions, errors assertively", () => {
    const { result } = renderHook(() => useMessageApi());
    act(() => result.current.showMessage("error", "We couldn't save that."));
    act(() => vi.advanceTimersByTime(ANNOUNCE_DELAY_MS));
    expect(document.getElementById(ANNOUNCER_IDS.assertive).textContent).toBe("We couldn't save that.");
    act(() => result.current.showMessage("info", "Copied."));
    act(() => vi.advanceTimersByTime(ANNOUNCE_DELAY_MS));
    expect(document.getElementById(ANNOUNCER_IDS.polite).textContent).toBe("Copied.");
    expect(document.querySelectorAll("[aria-live]")).toHaveLength(2);
  });

  it("does not read a notice that is not text as [object Object]", () => {
    const { result } = renderHook(() => useMessageApi());
    act(() => result.current.showMessage("info", <span>Copied</span>));
    act(() => vi.advanceTimersByTime(ANNOUNCE_DELAY_MS));
    expect(document.getElementById(ANNOUNCER_IDS.polite).textContent).toBe("");
    expect(open).toHaveBeenCalledTimes(1);
  });
});
