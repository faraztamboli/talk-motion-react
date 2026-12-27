/**
 * Feature flags.
 *
 * Resolution order (later wins):
 *   1. build-time defaults from VITE_FLAG_* env vars (fallbacks below)
 *   2. the signed-in user's flags from the TalkMotion API (GET /api/v1/me)
 *   3. local developer overrides in localStorage["tm_flags"]
 *      (only in dev builds, or when VITE_FLAG_OVERRIDES=true)
 *
 * `legacy_models_visible` falls back to TRUE so that, until the API answers for a user,
 * the v1 models/store/trainer stay exactly as they are today. Set
 * VITE_FLAG_LEGACY_MODELS_VISIBLE=false to hide them for everyone without an API session.
 */

export const FLAG_NAMES = [
  "legacy_models_visible",
  "conversation_v2",
  "voice_clone",
  "assemblyai_asr",
  "fingerspelling",
  "sign_input",
  // Deaf-first WP2: dark and high-contrast themes. Off until every surface reads the theme
  // tokens (src/theme/DESIGN_AUDIT.md); until then everyone sees the light theme.
  "theme_choice",
  // Deaf-first WP4: "What do you want to do?" (Ctrl/Cmd+K) over the feature registry.
  "launcher",
  // Deaf-first WP4 part 2: five destinations (Home, Communicate, Learn, Community, Me) in the
  // sidebar and phone tab bar, their hub pages, and pinned favourites on Home.
  "destinations",
  // Deaf-first WP3: preferences kept in the account (text size, captions, signer window,
  // colours, motion, notices), the Accessibility settings page and the header button to it.
  "preferences",
  // Deaf-first AUD-3/AUD-4: listening modes (together, take turns, signing only), the
  // what-this-device-is-doing strip, and the check that keeps sounds, unclear speech and
  // TalkMotion's own voice from being signed. In Conversation Mode every device follows the
  // conversation owner's flag (hello.ack audio_intent); in the Translator, the person's own.
  "audio_intent",
  // Deaf-first WP7: the conversation workspace. Setup asks what the person will do, not who they
  // are, and opens on the last choices; one row switches between captions, typing, phrases and
  // signs without losing what was typed; unfinished captions are labelled; connection and
  // microphone state are always in words.
  "workspace",
  // Deaf-first WP8: the Show text page (/show): type words and show them large on this screen.
  // Nothing is sent, stored or spoken. (Inside a conversation, Show is part of `workspace`.)
  "show_text",
  // Deaf-first WP9: quick requests in a conversation (say it again, slower, face me, ...), the
  // phrase board with large tiles, favourites, categories, order and search, and its own page
  // (/phrases). In a conversation every device follows the flag of the person who started it.
  "phrase_board",
  // Deaf-first WP10: the Communication Pass (/pass), a card a person writes to show someone how
  // to communicate with them; and the code of a new conversation as a QR code to scan.
  "communication_pass",
  // Deaf-first WP11: group conversations (people list with a number and a colour each, raise
  // hand, the host can remove someone). In a conversation every device follows the flag of the
  // person who started it (hello.ack `group`); this flag is the host's own, for the share dialog.
  "group_conversation",
  // Deaf-first WP12: presets for situations (health care, restaurant, work, travel, education,
  // shopping), chosen when a conversation is started. Data only (features/conversation/presets.js);
  // the choice stays on the device. A preset can switch speaking by itself off, never on.
  "situation_presets",
  // Deaf-first WP13: history and privacy. The list of conversations with search, dates, a
  // person's own titles, notes and bookmarks, and deleting several at once; "do not keep this
  // conversation" when starting one; the privacy page (/me/privacy: how long conversations are
  // kept, a copy of my data, asking for the account to be deleted).
  "history_privacy",
  // Deaf-first WP14: "Understand a document" (/explain). Several pages or a PDF, a notice that
  // names who the document is sent to before anything is sent, the original beside the
  // explanation, and "Check the original" on the dates, times, amounts of money and long numbers
  // that the server's comparison reports as not in the document's text. That comparison is of
  // those details only; it does not show that an explanation is right or complete.
  "document_check",
  // Deaf-first WP15: without a connection. A notice in words that says what still works; Show
  // text, the phrase board and the Communication Pass open with no connection (a small service
  // worker keeps the app's own files on the device); the reply being written in a conversation
  // survives a reload; and words that could not be sent can be said by the device's own voice.
  // In a conversation every device follows the flag of the person who started it.
  "offline_mode",
  // Deaf-first AI-15: "Facts about me" under Speaking for me. Short sentences the person wrote and
  // confirmed, the only thing offered as a fact about them in a conversation, word for word and
  // labelled. With the flag, a line of the About me note is no longer offered as a reply.
  "confirmed_facts",
  // Deaf-first WP16: signing to the camera. A sign that was not recognised keeps its place in the
  // sentence, with close guesses to choose from, "Sign it again" and "Leave it out", and the
  // sentence is not sent by itself while one is there. Words instead of percentages; the model
  // choice and the drawn hand points are out of the way. What is recognised does not change.
  "sign_screen",
  // Deaf-first WP17 and WP18: the sign dictionary (/learn/dictionary). Words, meanings, ways to sign
  // them, and recordings a named sign reviewer has checked; a person's own recordings with a
  // separate answer for each use; the reviewers' page; and "Report a wrong sign", also beside the
  // signing avatar. Without named reviewers nothing can be checked, so nothing is shown as checked.
  "sign_dictionary",
  // Deaf-first WP19: the sets of "Learn signs at home" as lessons (/learn/lesson/...): one sign at a
  // time, played again, slowly or large; the server keeps the sign the person was at.
  "lesson_player",
  // Deaf-first WP20: /learn/games: guess the sign, and read what the avatar spells. No clock, no
  // score, and nothing is kept.
  "games",
  // Deaf-first WP21: who may watch a video, in four choices (only me, my classes, anyone with the
  // link, everyone) instead of public or not; what a video has (a signer, captions) in words, that
  // TalkMotion has not checked the signing, and showing only videos with a signer or captions.
  // The server decides who may watch, whatever this flag says; opening a link does not need it.
  "video_visibility",
  // Deaf-first WP22: /community/posts: posts and answers in words or signed video, with reporting,
  // blocking and a page for moderators. Nobody can write until the owner has agreed to the rules and
  // moderators are named: the server decides that. There are no private messages.
  "community",
];

export const OVERRIDES_STORAGE_KEY = "tm_flags";

function envBool(value, fallback) {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return fallback;
}

export function envDefaults(env = import.meta.env) {
  return {
    legacy_models_visible: envBool(env.VITE_FLAG_LEGACY_MODELS_VISIBLE, true),
    conversation_v2: envBool(env.VITE_FLAG_CONVERSATION_V2, false),
    voice_clone: envBool(env.VITE_FLAG_VOICE_CLONE, false),
    assemblyai_asr: envBool(env.VITE_FLAG_ASSEMBLYAI_ASR, false),
    fingerspelling: envBool(env.VITE_FLAG_FINGERSPELLING, false),
    sign_input: envBool(env.VITE_FLAG_SIGN_INPUT, false),
    theme_choice: envBool(env.VITE_FLAG_THEME_CHOICE, false),
    launcher: envBool(env.VITE_FLAG_LAUNCHER, false),
    destinations: envBool(env.VITE_FLAG_DESTINATIONS, false),
    preferences: envBool(env.VITE_FLAG_PREFERENCES, false),
    audio_intent: envBool(env.VITE_FLAG_AUDIO_INTENT, false),
    workspace: envBool(env.VITE_FLAG_WORKSPACE, false),
    show_text: envBool(env.VITE_FLAG_SHOW_TEXT, false),
    phrase_board: envBool(env.VITE_FLAG_PHRASE_BOARD, false),
    communication_pass: envBool(env.VITE_FLAG_COMMUNICATION_PASS, false),
    group_conversation: envBool(env.VITE_FLAG_GROUP_CONVERSATION, false),
    situation_presets: envBool(env.VITE_FLAG_SITUATION_PRESETS, false),
    history_privacy: envBool(env.VITE_FLAG_HISTORY_PRIVACY, false),
    document_check: envBool(env.VITE_FLAG_DOCUMENT_CHECK, false),
    offline_mode: envBool(env.VITE_FLAG_OFFLINE_MODE, false),
    confirmed_facts: envBool(env.VITE_FLAG_CONFIRMED_FACTS, false),
    sign_screen: envBool(env.VITE_FLAG_SIGN_SCREEN, false),
    sign_dictionary: envBool(env.VITE_FLAG_SIGN_DICTIONARY, false),
    lesson_player: envBool(env.VITE_FLAG_LESSON_PLAYER, false),
    games: envBool(env.VITE_FLAG_GAMES, false),
    video_visibility: envBool(env.VITE_FLAG_VIDEO_VISIBILITY, false),
    community: envBool(env.VITE_FLAG_COMMUNITY, false),
  };
}

export function overridesEnabled(env = import.meta.env) {
  return Boolean(env.DEV) || env.VITE_FLAG_OVERRIDES === "true";
}

/** Keep only known flags with boolean values. */
function sanitize(flags) {
  const out = {};
  if (!flags || typeof flags !== "object") return out;
  for (const name of FLAG_NAMES) {
    if (typeof flags[name] === "boolean") out[name] = flags[name];
  }
  return out;
}

export function readLocalOverrides(storage = globalThis.localStorage, env = import.meta.env) {
  if (!overridesEnabled(env)) return {};
  try {
    return sanitize(JSON.parse(storage?.getItem(OVERRIDES_STORAGE_KEY) || "{}"));
  } catch {
    return {};
  }
}

export function saveLocalOverrides(overrides, storage = globalThis.localStorage) {
  const clean = sanitize(overrides);
  try {
    if (Object.keys(clean).length) storage.setItem(OVERRIDES_STORAGE_KEY, JSON.stringify(clean));
    else storage.removeItem(OVERRIDES_STORAGE_KEY);
  } catch {
    // storage unavailable (private mode); overrides just won't persist
  }
  return clean;
}

export function resolveFlags({ server = null, overrides = {}, env = import.meta.env } = {}) {
  return { ...envDefaults(env), ...sanitize(server), ...sanitize(overrides) };
}
