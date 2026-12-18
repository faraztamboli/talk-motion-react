import { describe, expect, it } from "vitest";
import {
  PREFS_KEY,
  autoSpeakOn,
  defaultPrefs,
  diff,
  normalize,
  readLocal,
  seedFromLegacy,
  themeChanges,
  themeChoice,
  withChange,
  withChanges,
  writeLocal,
} from "./prefs";

function memoryStore(entries = {}) {
  const data = new Map(Object.entries(entries));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    data,
  };
}

describe("preferences document", () => {
  it("defaults match the server's and change nothing for anyone", () => {
    const d = defaultPrefs();
    expect(d.version).toBe(1);
    expect(d.accessibility.theme).toBe("system");
    expect(d.accessibility.contrast).toBe("standard");
    expect(d.accessibility.caption_size).toBeNull();
    expect(d.accessibility.playback).toEqual({ signing: null, avatar_keep_up: true });
    expect(d.accessibility.visual_alerts).toBe(false);
    expect(d.accessibility.vibration).toBe(false);
    // Auto-speak: never chosen, which is not "on".
    expect(d.communication.auto_speak_signs).toBeNull();
    expect(autoSpeakOn(d)).toBe(false);
    expect(d.favourites).toEqual([]);
  });

  it("keeps only known fields and valid values", () => {
    const d = normalize({
      hearing_level: "profound",
      accessibility: { theme: "neon", caption_size: "xl", diagnosis: "x", signer_window: { size: "huge", corner: "tl" } },
      communication: { start_mode: "phrases", allergies: "penicillin", voice_id: "v".repeat(101), auto_speak_signs: "yes" },
      favourites: ["conversation", "conversation", "Bad Id", 7, "translate"],
      interests: ["learn", "astrology"],
      onboarding: { state: "done", goals: ["teach", "teach"], dismissed: ["save-phrases", "Bad Id", "save-phrases", 3] },
    });
    expect(d).not.toHaveProperty("hearing_level");
    expect(d.accessibility).not.toHaveProperty("diagnosis");
    expect(d.communication).not.toHaveProperty("allergies");
    expect(d.accessibility.theme).toBe("system");
    expect(d.accessibility.caption_size).toBe("xl");
    expect(d.accessibility.signer_window).toEqual({ mode: "pip", size: "m", corner: "tl", visible: true });
    expect(d.communication.start_mode).toBe("phrases");
    expect(d.communication.voice_id).toBeNull();
    expect(d.communication.auto_speak_signs).toBeNull(); // not a yes/no: not a choice
    expect(d.favourites).toEqual(["conversation", "translate"]);
    expect(d.interests).toEqual(["learn"]);
    expect(d.onboarding).toEqual({ state: "done", goals: ["teach"], dismissed: ["save-phrases"] });
  });

  it("changes one setting without touching the others", () => {
    const d = withChange(defaultPrefs(), "accessibility.caption_size", "l");
    expect(d.accessibility.caption_size).toBe("l");
    expect(d.accessibility.theme).toBe("system");
    expect(withChange(d, "accessibility.caption_size", "giant").accessibility.caption_size).toBeNull();
    const nested = withChange(d, "accessibility.signer_window.corner", "tl");
    expect(nested.accessibility.signer_window).toEqual({ mode: "pip", size: "m", corner: "tl", visible: true });
  });

  it("applies a section before one of its settings", () => {
    const d = withChanges(defaultPrefs(), {
      "accessibility.signer_window.size": "l",
      "accessibility.signer_window": { mode: "side", size: "s", corner: "bl", visible: true },
    });
    expect(d.accessibility.signer_window).toEqual({ mode: "side", size: "l", corner: "bl", visible: true });
  });

  it("lists exactly the settings that differ", () => {
    const a = defaultPrefs();
    const b = withChanges(a, { "accessibility.text_size": "xl", "accessibility.signer_window.corner": "tl", favourites: ["learn"] });
    expect(diff(a, b)).toEqual({
      "accessibility.text_size": "xl",
      "accessibility.signer_window.corner": "tl",
      favourites: ["learn"],
    });
    expect(diff(a, a)).toEqual({});
  });

  it("keeps colours and contrast as two settings; high contrast wins", () => {
    const d = defaultPrefs();
    expect(themeChoice(withChanges(d, themeChanges("dark")))).toBe("dark");
    const hc = withChanges(withChanges(d, themeChanges("dark")), themeChanges("high-contrast"));
    expect(themeChoice(hc)).toBe("high-contrast");
    expect(hc.accessibility.theme).toBe("dark"); // back to dark when contrast is turned down
    expect(themeChoice(withChanges(hc, themeChanges("light")))).toBe("light");
  });
});

describe("carrying over the older keys (TM-INV-020)", () => {
  it("takes the choices people already made", () => {
    const store = memoryStore({
      tm_theme: "dark",
      tm_conv_text_size: "xl",
      tm_signer_layout: JSON.stringify({ mode: "side", size: "l", corner: "tl", visible: true, captions: false, pos: { x: 1, y: 2 } }),
      tm_signing_source: "avatar",
      tm_avatar_keep_up: "0",
      tm_plain_language: "1",
      tm_conv_their_words: "avatar",
      tm_voice_id: "voice-9",
      tm_favourites: JSON.stringify(["translate", "conversation"]),
    });
    const d = seedFromLegacy(store);
    expect(d.accessibility.theme).toBe("dark");
    expect(d.accessibility.caption_size).toBe("xl");
    expect(d.accessibility.signer_window).toEqual({ mode: "side", size: "l", corner: "tl", visible: true });
    expect(d.accessibility.captions_on_videos).toBe(false);
    expect(d.accessibility.playback).toEqual({ signing: "avatar", avatar_keep_up: false });
    expect(d.communication.plain_language).toBe(true);
    expect(d.communication.their_words).toBe("avatar");
    expect(d.communication.voice_id).toBe("voice-9");
    expect(d.favourites).toEqual(["translate", "conversation"]);
  });

  it("turns the older high-contrast theme into the contrast setting", () => {
    const d = seedFromLegacy(memoryStore({ tm_theme: "high-contrast" }));
    expect(d.accessibility.contrast).toBe("high");
    expect(d.accessibility.theme).toBe("system");
    expect(themeChoice(d)).toBe("high-contrast");
  });

  it("keeps auto-speak as each person chose it, and never turns it on for a missing setting", () => {
    expect(seedFromLegacy(memoryStore({ tm_conv_sign_autospeak: "1" })).communication.auto_speak_signs).toBe(true);
    // Switched off on purpose: a choice, kept as false.
    expect(seedFromLegacy(memoryStore({ tm_conv_sign_autospeak: "0" })).communication.auto_speak_signs).toBe(false);
    // Never touched (the old default was on): not a choice, so not on.
    const untouched = seedFromLegacy(memoryStore({}));
    expect(untouched.communication.auto_speak_signs).toBeNull();
    expect(autoSpeakOn(untouched)).toBe(false);
  });

  it("never changes or removes the older keys", () => {
    const store = memoryStore({ tm_theme: "dark", tm_conv_text_size: "l" });
    writeLocal(readLocal(store), store);
    expect(store.getItem("tm_theme")).toBe("dark");
    expect(store.getItem("tm_conv_text_size")).toBe("l");
    expect(JSON.parse(store.getItem(PREFS_KEY)).accessibility.caption_size).toBe("l");
  });

  it("uses tm_prefs once it exists, not the older keys", () => {
    const store = memoryStore({ tm_theme: "dark", [PREFS_KEY]: JSON.stringify({ accessibility: { theme: "light" } }) });
    expect(readLocal(store).accessibility.theme).toBe("light");
  });

  it("ignores broken stored values", () => {
    const store = memoryStore({ tm_signer_layout: "{not json", tm_favourites: "nope", [PREFS_KEY]: "" });
    expect(readLocal(store)).toEqual(defaultPrefs());
  });
});
