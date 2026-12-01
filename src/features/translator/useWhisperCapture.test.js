import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import useWhisperCapture, { NO_VOICE_WARN_MS } from "./useWhisperCapture";

// A fake microphone whose loudness (RMS, 0..1) the test sets.
const mic = { level: 0 };

class FakeMediaRecorder {
  static isTypeSupported = () => true;
  constructor() {
    this.state = "inactive";
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.onstop?.();
  }
}

class FakeAudioContext {
  state = "running";
  createAnalyser() {
    return {
      fftSize: 2048,
      getByteTimeDomainData(data) {
        // A square wave of amplitude `level` has RMS `level`.
        const a = Math.round(mic.level * 128);
        for (let i = 0; i < data.length; i++) data[i] = 128 + (i % 2 ? a : -a);
      },
    };
  }
  createMediaStreamSource() {
    return { connect() {} };
  }
  close() {
    return Promise.resolve();
  }
}

const stream = { getTracks: () => [{ stop: vi.fn() }] };

beforeEach(() => {
  vi.useFakeTimers();
  mic.level = 0;
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
  vi.stubGlobal("AudioContext", FakeAudioContext);
  window.AudioContext = FakeAudioContext;
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: vi.fn(async () => stream) },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete window.AudioContext;
});

async function listen(props = {}) {
  const hook = renderHook((p) => useWhisperCapture({ onUtterance: vi.fn(), ...p }), { initialProps: props });
  await act(async () => hook.result.current.start());
  return hook;
}

const wait = (ms) => act(() => vi.advanceTimersByTime(ms));

describe("useWhisperCapture: can it hear you?", () => {
  it("says the microphone is silent when no sound arrives at all", async () => {
    const { result } = await listen();
    wait(NO_VOICE_WARN_MS - 500);
    expect(result.current.hearing).toBe("ok");
    wait(1000);
    expect(result.current.hearing).toBe("silent");
  });

  it("says the microphone is quiet when there is sound but never a voice", async () => {
    mic.level = 0.01;
    const { result } = await listen();
    wait(NO_VOICE_WARN_MS + 500);
    expect(result.current.hearing).toBe("quiet");
  });

  it("clears the warning as soon as a voice is heard", async () => {
    const { result } = await listen();
    wait(NO_VOICE_WARN_MS + 500);
    expect(result.current.hearing).toBe("silent");
    mic.level = 0.2;
    wait(300);
    expect(result.current.hearing).toBe("ok");
  });

  it("never warns during pauses once a voice has been heard", async () => {
    const { result } = await listen();
    mic.level = 0.2;
    wait(1000);
    mic.level = 0;
    wait(NO_VOICE_WARN_MS * 3);
    expect(result.current.hearing).toBe("ok");
  });

  it("doesn't count time paused for text-to-speech", async () => {
    const { result, rerender } = await listen({ suspended: false });
    wait(NO_VOICE_WARN_MS / 2);
    rerender({ suspended: true });
    wait(NO_VOICE_WARN_MS * 2);
    expect(result.current.hearing).toBe("ok");
    rerender({ suspended: false });
    wait(NO_VOICE_WARN_MS / 2 - 1000);
    expect(result.current.hearing).toBe("ok");
    wait(2000);
    expect(result.current.hearing).toBe("silent");
  });

  it("resets when listening stops", async () => {
    const { result } = await listen();
    wait(NO_VOICE_WARN_MS + 500);
    expect(result.current.hearing).toBe("silent");
    act(() => result.current.stop());
    expect(result.current.hearing).toBe("ok");
  });
});
