import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_LISTEN_MODE,
  LISTEN_MODE_KEY,
  micState,
  micText,
  otherMicText,
  readListenMode,
  saveListenMode,
  serverListeningState,
} from "./channels";

const base = { available: true, wanted: true, mode: "together", listenAnyway: false, signing: false, selfSpeaking: false, blocked: false, ended: false };

describe("communication channels (AUD-3)", () => {
  afterEach(() => localStorage.clear());

  it.each([
    ["listening", {}, { state: "listening", reason: null }],
    ["switch off", { wanted: false }, { state: "off", reason: "user" }],
    ["ended", { ended: true }, { state: "off", reason: "ended" }],
    ["no recogniser", { available: false }, { state: "off", reason: "unavailable" }],
    ["browser refused", { blocked: true }, { state: "off", reason: "blocked" }],
    ["own speech", { selfSpeaking: true }, { state: "paused", reason: "self_speech" }],
    ["together while signing", { signing: true }, { state: "listening", reason: null }],
    ["turns while signing", { mode: "turns", signing: true }, { state: "paused", reason: "signing" }],
    ["turns, not signing", { mode: "turns" }, { state: "listening", reason: null }],
    ["signing only", { mode: "signing_only" }, { state: "off", reason: "signing_only" }],
    ["signing only, switch on", { mode: "signing_only", wanted: true }, { state: "off", reason: "signing_only" }],
    ["signing only, listen anyway", { mode: "signing_only", listenAnyway: true }, { state: "listening", reason: null }],
    ["own speech beats signing", { mode: "turns", signing: true, selfSpeaking: true }, { state: "paused", reason: "self_speech" }],
  ])("%s", (_name, change, expected) => {
    expect(micState({ ...base, ...change })).toEqual(expected);
  });

  it("tells the server only reasons it knows", () => {
    expect(serverListeningState({ state: "paused", reason: "signing" })).toEqual({ state: "paused", reason: "signing" });
    expect(serverListeningState({ state: "off", reason: "blocked" })).toEqual({ state: "off" });
    expect(serverListeningState({ state: "listening", reason: null })).toEqual({ state: "listening" });
  });

  it("D-27: a device that never chose listens turn by turn", () => {
    expect(DEFAULT_LISTEN_MODE).toBe("turns");
    expect(readListenMode()).toBe("turns");
  });

  it("remembers the mode on this device, and only known modes", () => {
    expect(readListenMode()).toBe(DEFAULT_LISTEN_MODE);
    saveListenMode("together");
    expect(readListenMode()).toBe("together");
    saveListenMode("deaf");
    expect(readListenMode()).toBe("together");
    localStorage.setItem(LISTEN_MODE_KEY, "nonsense");
    expect(readListenMode()).toBe(DEFAULT_LISTEN_MODE);
  });

  it("says every state in words", () => {
    expect(micText({ state: "listening" })).toBe("Listening");
    expect(micText({ state: "paused", reason: "signing" })).toBe("Paused while you sign");
    expect(micText({ state: "paused", reason: "self_speech" })).toBe("Paused while this device speaks");
    expect(micText({ state: "off", reason: "signing_only" })).toBe("Off: signing only");
    expect(micText({ state: "off", reason: "blocked" })).toBe("Blocked by the browser");
    expect(micText({ state: "off", reason: "user" })).toBe("Off");
    expect(otherMicText({ state: "paused", reason: "signing" })).toBe("paused while they sign");
    expect(otherMicText(undefined)).toBeNull();
  });
});

describe("micState for the screen (A-3)", () => {
  const base = { available: true, wanted: true, mode: "turns", listenAnyway: false, signing: false, selfSpeaking: false, blocked: false, ended: false };
  it("says when recognition fails or the connection is down", () => {
    expect(micState({ ...base, failed: true })).toEqual({ state: "off", reason: "failed" });
    expect(micState({ ...base, connected: false })).toEqual({ state: "paused", reason: "connection" });
    expect(micState(base)).toEqual({ state: "listening", reason: null });
  });
  it("a person's own choice still comes first", () => {
    expect(micState({ ...base, wanted: false, failed: true, connected: false }).reason).toBe("user");
    expect(micState({ ...base, mode: "signing_only", connected: false }).reason).toBe("signing_only");
  });
});
