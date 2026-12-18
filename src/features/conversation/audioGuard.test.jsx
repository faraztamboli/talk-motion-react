import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasWords, SELF_SPEECH_TAIL_MS, useSelfSpeechGuard } from "./audioGuard";

describe("useSelfSpeechGuard (AUDIO-INV-04)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("pauses while this device speaks and for the tail after", () => {
    const { result, rerender } = renderHook(({ speaking }) => useSelfSpeechGuard(speaking), {
      initialProps: { speaking: false },
    });
    expect(result.current).toBe(false);
    rerender({ speaking: true });
    expect(result.current).toBe(true);
    rerender({ speaking: false });
    expect(result.current).toBe(true); // echo tail
    act(() => vi.advanceTimersByTime(SELF_SPEECH_TAIL_MS - 1));
    expect(result.current).toBe(true);
    act(() => vi.advanceTimersByTime(2));
    expect(result.current).toBe(false);
  });

  it("a new utterance during the tail keeps it paused", () => {
    const { result, rerender } = renderHook(({ speaking }) => useSelfSpeechGuard(speaking), {
      initialProps: { speaking: true },
    });
    rerender({ speaking: false });
    act(() => vi.advanceTimersByTime(SELF_SPEECH_TAIL_MS / 2));
    rerender({ speaking: true });
    act(() => vi.advanceTimersByTime(SELF_SPEECH_TAIL_MS * 2));
    expect(result.current).toBe(true);
  });
});

describe("hasWords (AUDIO-INV-02)", () => {
  it.each([
    ["Hello", true],
    ["7", true],
    ["¿Qué?", true],
    ["こんにちは", true],
    ["…", false],
    ["♪ ♪", false],
    ["   ", false],
    ["", false],
    [null, false],
  ])("%j -> %s", (text, expected) => expect(hasWords(text)).toBe(expected));
});
