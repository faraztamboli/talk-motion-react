/**
 * Private mode must speak with an on-device voice even when private mode is learned after the
 * first render (hello.ack) and the language does not change.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import useTTSPlayer from "./hooks/useTTSPlayer";

describe("useTTSPlayer in private mode", () => {
  let spoken;
  let voices;
  const original = { synth: globalThis.speechSynthesis, Utt: globalThis.SpeechSynthesisUtterance };

  beforeEach(() => {
    spoken = [];
    voices = [
      { name: "Google US English", lang: "en-US", localService: false, default: true },
      { name: "Samantha", lang: "en-US", localService: true, default: false },
    ];
    globalThis.SpeechSynthesisUtterance = function Utterance(text) {
      this.text = text;
    };
    globalThis.speechSynthesis = {
      speaking: false,
      getVoices: () => voices,
      speak: vi.fn((u) => {
        spoken.push(u);
        u.onend?.();
      }),
      cancel: vi.fn(),
    };
  });

  afterEach(() => {
    globalThis.speechSynthesis = original.synth;
    globalThis.SpeechSynthesisUtterance = original.Utt;
  });

  it("uses a local voice once private mode turns on, with the same language", () => {
    const { result, rerender } = renderHook((props) => useTTSPlayer(props), {
      initialProps: { lang: "en-US", localVoiceOnly: false },
    });
    rerender({ lang: "en-US", localVoiceOnly: true });
    act(() => result.current.speakText({ text: "Thank you", utterance_id: 1 }));
    expect(spoken).toHaveLength(1);
    expect(spoken[0].voice.name).toBe("Samantha");
  });

  it("stays silent rather than use a network voice", () => {
    voices = [{ name: "Google US English", lang: "en-US", localService: false, default: true }];
    const { result } = renderHook(() => useTTSPlayer({ lang: "en-US", localVoiceOnly: true }));
    act(() => result.current.speakText({ text: "Thank you", utterance_id: 2 }));
    expect(spoken).toHaveLength(0);
  });
});

// Deaf-first WP15: words said by the device itself while there is no connection.
describe("useTTSPlayer saying words on the device", () => {
  let spoken;
  let voices;
  let fail;
  const original = { synth: globalThis.speechSynthesis, Utt: globalThis.SpeechSynthesisUtterance };

  beforeEach(() => {
    spoken = [];
    fail = false;
    voices = [
      { name: "Google US English", lang: "en-US", localService: false, default: true },
      { name: "Samantha", lang: "en-US", localService: true, default: false },
    ];
    globalThis.SpeechSynthesisUtterance = function Utterance(text) {
      this.text = text;
    };
    globalThis.speechSynthesis = {
      speaking: false,
      getVoices: () => voices,
      speak: vi.fn((u) => {
        spoken.push(u);
        if (fail) {
          u.onerror?.();
          u.onend?.(); // some voices report both
        } else u.onend?.();
      }),
      cancel: vi.fn(),
    };
  });
  afterEach(() => {
    globalThis.speechSynthesis = original.synth;
    globalThis.SpeechSynthesisUtterance = original.Utt;
  });

  it("uses a voice that runs on the device, also outside private mode, and says when it has finished", () => {
    const { result } = renderHook(() => useTTSPlayer({ lang: "en-US", localVoiceOnly: false }));
    const results = [];
    act(() => result.current.sayOnDevice("Where is platform four?", (said) => results.push(said)));
    expect(spoken.map((u) => [u.text, u.voice?.name])).toEqual([["Where is platform four?", "Samantha"]]);
    expect(results).toEqual([true]);
  });

  it("with only a network voice it says nothing, and says so: the words would go to the browser's maker", () => {
    voices = [{ name: "Google US English", lang: "en-US", localService: false, default: true }];
    const { result } = renderHook(() => useTTSPlayer({ lang: "en-US", localVoiceOnly: false }));
    const results = [];
    act(() => result.current.sayOnDevice("Where is platform four?", (said) => results.push(said)));
    expect(spoken).toHaveLength(0);
    expect(results).toEqual([false]);
  });

  it("a voice that fails is reported once, as not said", () => {
    fail = true;
    const { result } = renderHook(() => useTTSPlayer({ lang: "en-US" }));
    const results = [];
    act(() => result.current.sayOnDevice("Where is platform four?", (said) => results.push(said)));
    expect(results).toEqual([false]);
  });

  it("words the server sends to be spoken are not held to a device voice by this", () => {
    const { result } = renderHook(() => useTTSPlayer({ lang: "en-US", localVoiceOnly: false }));
    act(() => result.current.speakText({ text: "Thank you", utterance_id: 3 }));
    expect(spoken).toHaveLength(1);
    expect(spoken[0].voice).toBeUndefined();
  });
});
