/**
 * Preferences (Deaf-first WP3): one document for how the app looks and reads, how conversations
 * start, what Home shows and onboarding. The API keeps it per person (GET/PUT/PATCH
 * /me/preferences, server/api/app/services/preferences.py); this file mirrors its shape and
 * defaults. store.js decides which copy is in use (this device's or the signed-in account's).
 *
 * The device copy is seeded once from the older keys each screen kept on its own (tm_theme,
 * tm_conv_text_size, tm_signer_layout, ...), so a choice someone already made is kept
 * (TM-INV-020). Those keys are only read, never changed or removed.
 *
 * Three settings keep "not chosen" apart from any value (null): caption_size (each screen keeps
 * its own default), playback.signing (the recorded signer first) and auto_speak_signs (never on
 * unless the person turned it on).
 *
 * No health, identity or hearing fields: the server refuses unknown fields, and normalize()
 * drops them here too.
 */

export const PREFS_KEY = "tm_prefs";
export const MAX_FAVOURITES = 8;
// Suggestions a person dismissed (WP4-R4): ids only; the API keeps at most 50.
export const MAX_DISMISSED = 50;
export const SIZES = ["s", "m", "l", "xl"];

export const CHOICES = {
  accessibility: {
    theme: ["system", "light", "dark"],
    contrast: ["standard", "high"],
    text_size: SIZES,
    line_spacing: ["normal", "relaxed", "loose"],
    reduced_motion: ["system", "on"],
    caption_position: ["bottom", "top"],
    notices: ["auto", "until_closed"],
  },
  signer_window: { mode: ["pip", "side"], size: ["s", "m", "l"], corner: ["br", "bl", "tl", "tr"] },
  playback: { signing: ["signer", "avatar", "off"] },
  communication: {
    start_mode: ["captions", "type", "phrases", "signs"],
    their_words: ["captions", "avatar"],
  },
  onboarding: { state: ["not_started", "done", "skipped"] },
};
const GOALS = ["communicate", "learn", "create", "teach"];
export const INTERESTS = ["communicate", "learn", "create", "teach", "community"];
const FEATURE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

export function defaultPrefs() {
  return {
    version: 1,
    accessibility: {
      theme: "system",
      contrast: "standard",
      text_size: "m",
      line_spacing: "normal",
      reduced_motion: "system",
      // null: not chosen, so each screen keeps its own default (students get larger captions).
      caption_size: null,
      caption_position: "bottom",
      captions_on_videos: true,
      signer_window: { mode: "pip", size: "m", corner: "br", visible: true },
      // signing null: not chosen, so a video's recorded signer plays first.
      playback: { signing: null, avatar_keep_up: true },
      notices: "auto",
      // Off unless chosen, so turning preferences on changes nothing anyone sees.
      visual_alerts: false,
      vibration: false,
    },
    communication: {
      start_mode: "captions",
      their_words: "captions",
      plain_language: false,
      // null: never chosen. Only true speaks by itself (§10.3).
      auto_speak_signs: null,
      voice_id: null,
    },
    favourites: [],
    interests: [],
    onboarding: { state: "not_started", goals: [], dismissed: [] },
  };
}

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
const bool = (value, fallback) => (typeof value === "boolean" ? value : fallback);
const uniq = (list) => [...new Set(list)];
const obj = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});

/** Any object -> a valid document: known fields only, each value checked, defaults elsewhere. */
export function normalize(raw) {
  const d = defaultPrefs();
  const src = obj(raw);
  const a = obj(src.accessibility);
  const sw = obj(a.signer_window);
  const pb = obj(a.playback);
  const c = obj(src.communication);
  const o = obj(src.onboarding);
  for (const [key, allowed] of Object.entries(CHOICES.accessibility)) d.accessibility[key] = pick(a[key], allowed, d.accessibility[key]);
  d.accessibility.caption_size = pick(a.caption_size, SIZES, null);
  for (const key of ["captions_on_videos", "visual_alerts", "vibration"]) d.accessibility[key] = bool(a[key], d.accessibility[key]);
  for (const [key, allowed] of Object.entries(CHOICES.signer_window)) d.accessibility.signer_window[key] = pick(sw[key], allowed, d.accessibility.signer_window[key]);
  d.accessibility.signer_window.visible = bool(sw.visible, true);
  d.accessibility.playback.signing = pick(pb.signing, CHOICES.playback.signing, null);
  d.accessibility.playback.avatar_keep_up = bool(pb.avatar_keep_up, true);
  for (const [key, allowed] of Object.entries(CHOICES.communication)) d.communication[key] = pick(c[key], allowed, d.communication[key]);
  d.communication.plain_language = bool(c.plain_language, false);
  d.communication.auto_speak_signs = typeof c.auto_speak_signs === "boolean" ? c.auto_speak_signs : null;
  d.communication.voice_id = typeof c.voice_id === "string" && c.voice_id.length <= 100 ? c.voice_id : null;
  d.favourites = Array.isArray(src.favourites)
    ? uniq(src.favourites.filter((x) => typeof x === "string" && FEATURE_ID.test(x))).slice(0, MAX_FAVOURITES)
    : [];
  d.interests = Array.isArray(src.interests) ? uniq(src.interests.filter((x) => INTERESTS.includes(x))).slice(0, 5) : [];
  d.onboarding.state = pick(o.state, CHOICES.onboarding.state, "not_started");
  d.onboarding.goals = Array.isArray(o.goals) ? uniq(o.goals.filter((x) => GOALS.includes(x))).slice(0, 4) : [];
  d.onboarding.dismissed = Array.isArray(o.dismissed)
    ? uniq(o.dismissed.filter((x) => typeof x === "string" && FEATURE_ID.test(x))).slice(0, MAX_DISMISSED)
    : [];
  return d;
}

function get(store, key) {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function readJson(store, key) {
  try {
    return JSON.parse(get(store, key) || "null");
  } catch {
    return null;
  }
}

export function writeJson(store, key, value) {
  try {
    if (value === null) store?.removeItem(key);
    else store?.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // storage unavailable (private mode): kept for this visit
  }
}

/**
 * A first document from the keys screens kept before preferences existed. Only choices the
 * person made are taken; anything else keeps the default.
 */
export function seedFromLegacy(store) {
  const d = defaultPrefs();
  const theme = get(store, "tm_theme");
  if (theme === "high-contrast") d.accessibility.contrast = "high";
  else if (CHOICES.accessibility.theme.includes(theme)) d.accessibility.theme = theme;
  const caption = get(store, "tm_conv_text_size");
  if (SIZES.includes(caption)) d.accessibility.caption_size = caption;
  const layout = readJson(store, "tm_signer_layout");
  if (layout && typeof layout === "object") {
    d.accessibility.signer_window = normalize({ accessibility: { signer_window: layout } }).accessibility.signer_window;
    if (layout.captions === false) d.accessibility.captions_on_videos = false;
  }
  const signing = get(store, "tm_signing_source");
  if (CHOICES.playback.signing.includes(signing)) d.accessibility.playback.signing = signing;
  if (get(store, "tm_avatar_keep_up") === "0") d.accessibility.playback.avatar_keep_up = false;
  // Auto-speak: "1" and "0" were written only when someone flipped the switch, so both are their
  // choice. A missing key is not a choice: it stays null, which never speaks by itself.
  const autoSpeak = get(store, "tm_conv_sign_autospeak");
  if (autoSpeak === "1") d.communication.auto_speak_signs = true;
  else if (autoSpeak === "0") d.communication.auto_speak_signs = false;
  if (get(store, "tm_plain_language") === "1") d.communication.plain_language = true;
  if (get(store, "tm_conv_their_words") === "avatar") d.communication.their_words = "avatar";
  const voice = get(store, "tm_voice_id");
  if (voice && voice.length <= 100) d.communication.voice_id = voice;
  const pins = readJson(store, "tm_favourites");
  if (Array.isArray(pins)) d.favourites = normalize({ favourites: pins }).favourites;
  return d;
}

/** The document on this device: tm_prefs, else a seed from the older keys. */
export function readLocal(store) {
  const saved = readJson(store, PREFS_KEY);
  return saved ? normalize(saved) : seedFromLegacy(store);
}

export function writeLocal(doc, store) {
  return writeJson(store, PREFS_KEY, normalize(doc));
}

/** The value at "accessibility.signer_window.size" (or any shorter path). */
export function getPath(doc, path) {
  return path.split(".").reduce((at, part) => (at && typeof at === "object" ? at[part] : undefined), doc);
}

/** A copy of `doc` with `path` set to `value`, normalised. */
export function withChange(doc, path, value) {
  const next = JSON.parse(JSON.stringify(doc));
  const parts = path.split(".");
  let at = next;
  for (const part of parts.slice(0, -1)) {
    if (!at[part] || typeof at[part] !== "object") at[part] = {};
    at = at[part];
  }
  at[parts[parts.length - 1]] = value;
  return normalize(next);
}

/** `doc` with every change applied, shorter paths first (a section, then one of its settings). */
export function withChanges(doc, changes) {
  return Object.keys(changes)
    .sort((a, b) => a.split(".").length - b.split(".").length)
    .reduce((acc, path) => withChange(acc, path, changes[path]), normalize(doc));
}

export const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Every setting (leaf path) whose value differs between two documents: { path: valueInB }. */
export function diff(a, b, prefix = "") {
  const out = {};
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const key of keys) {
    if (!prefix && key === "version") continue;
    const path = prefix ? `${prefix}.${key}` : key;
    const x = a?.[key];
    const y = b?.[key];
    const nested = x && y && typeof x === "object" && typeof y === "object" && !Array.isArray(x) && !Array.isArray(y);
    if (nested) Object.assign(out, diff(x, y, path));
    else if (!sameValue(x, y)) out[path] = y;
  }
  return out;
}

/** The theme choice the ThemeProvider understands: high contrast wins over the colours. */
export function themeChoice(doc) {
  return doc.accessibility.contrast === "high" ? "high-contrast" : doc.accessibility.theme;
}

/** The two settings behind a ThemeProvider choice ("system" | "light" | "dark" | "high-contrast"). */
export function themeChanges(choice) {
  if (choice === "high-contrast") return { "accessibility.contrast": "high" };
  return { "accessibility.theme": choice, "accessibility.contrast": "standard" };
}

/** Speak a clear signed draft by itself only when the person turned it on. */
export const autoSpeakOn = (doc) => doc.communication.auto_speak_signs === true;
