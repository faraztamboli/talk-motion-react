/**
 * How a conversation is set up (who uses this phone, one phone or two, plain language, location),
 * shared by the setup page (/conversation) and Home's one-tap start (Deaf-first WP5-5,
 * TM-HOME-004).
 *
 * The last setup someone started with is kept on this device (tm_conv_last_setup): whether a
 * conversation uses one phone or two depends on the device in hand, so it does not follow the
 * account. Only the choices are stored, never anything said.
 */
import { createConversation } from "./api";
import { presetById, presetStartMode, rememberSituation } from "./presets";

export const LAST_SETUP_KEY = "tm_conv_last_setup";
export const PERSONAL = "personal";

const ROLES = ["primary", "partner"];
const MODES = ["same_device", "two_device"];

/** What the setup page starts with when nothing was saved. */
export const DEFAULT_SETUP = { role: "primary", mode: "same_device", plainLanguage: false, location: null };

/** The saved setup, or null when this device never started a conversation. */
export function readLastSetup(store = globalThis.localStorage) {
  let raw;
  try {
    raw = JSON.parse(store?.getItem(LAST_SETUP_KEY) || "null");
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || !ROLES.includes(raw.role) || !MODES.includes(raw.mode)) return null;
  return {
    role: raw.role,
    mode: raw.mode,
    plainLanguage: raw.plainLanguage === true,
    location: typeof raw.location === "string" && raw.location ? raw.location : null,
  };
}

export function saveLastSetup({ role, mode, plainLanguage, location }, store = globalThis.localStorage) {
  try {
    store?.setItem(
      LAST_SETUP_KEY,
      JSON.stringify({ role, mode, plainLanguage: Boolean(plainLanguage), location: location || null })
    );
  } catch {
    // storage unavailable (private browsing): the next start asks again
  }
}

/** The person's places that can hold conversations (venues), from /me. */
export function venueLocations(orgs) {
  return (orgs || []).filter((o) => o.kind === "venue");
}

/**
 * The location a conversation is for: the chosen one if this person still belongs to it, else
 * their first location (staff start conversations for their location unless they choose
 * otherwise), else none.
 */
export function chosenLocationValue(location, locations) {
  if (location === PERSONAL) return PERSONAL;
  if (location && locations.some((l) => l.id === location)) return location;
  return locations.length ? locations[0].id : PERSONAL;
}

/** Private mode is on for a location unless the location turned it off. */
export function isPrivate(locationValue, locations) {
  const chosen = locations.find((l) => l.id === locationValue);
  return Boolean(chosen) && chosen.private_mode !== false;
}

/**
 * The POST /conversations body for a setup. Private mode leaves out plain language. `notKept`
 * (WP13, flag history_privacy) asks for a conversation that is deleted shortly after it ends.
 */
export function conversationRequest({ role, mode, plainLanguage, partnerLabel = "", location, notKept = false }, locations = []) {
  const locationValue = chosenLocationValue(location, locations);
  const settings = isPrivate(locationValue, locations) ? {} : { plain_language: Boolean(plainLanguage) };
  if (mode === "same_device" && partnerLabel.trim()) settings.partner_label = partnerLabel.trim();
  return {
    mode,
    owner_role: role,
    // No asr_provider: the server picks its default (self-hosted Kyutai when deployed,
    // otherwise the browser's own recognition). The screen adapts after hello.ack.
    settings,
    ...(locationValue !== PERSONAL ? { location_id: locationValue } : {}),
    // WP13: "do not keep this conversation". Never for a location (it counts its conversations;
    // the server refuses it), and never from the remembered setup: saveLastSetup does not store it.
    ...(notKept && locationValue === PERSONAL ? { temporary: true } : {}),
  };
}

/**
 * Create the conversation and say where to go: its page, with the join code for a second phone
 * and, when given, what to show first (`startWith`, one of the preferences' start modes).
 *
 * `situation` (WP12, flag situation_presets) is the id of a preset for this conversation. It is
 * kept on this device for this conversation and goes to the conversation's page; it is not in
 * the request to the server and not in the remembered setup. A preset says what to show first
 * unless `startWith` was given.
 *
 * `stillHere`: whether the page that asked is still open when the server has answered. If not,
 * nothing is kept on this device and null is returned: there is nowhere to go. The conversation is
 * in the person's own list.
 */
export async function startConversation(setup, { locations = [], startWith = null, remember = false, situation = null, stillHere = () => true } = {}) {
  const preset = presetById(situation);
  const conversation = await createConversation(conversationRequest(setup, locations));
  if (!stillHere()) return null;
  // Kept for Home's one tap, which exists only with `destinations`; with it off nothing is written (R-7).
  if (remember) saveLastSetup({ ...setup, location: chosenLocationValue(setup.location, locations) });
  const state = {};
  if (conversation.join_code) {
    state.joinCode = conversation.join_code;
    state.expiresAt = conversation.join_code_expires_at;
  }
  const first = startWith || presetStartMode(preset);
  if (first) state.startWith = first;
  if (preset) {
    state.situation = preset.id;
    rememberSituation(String(conversation.id), preset.id);
  }
  return { path: `/conversation/${conversation.id}`, state: Object.keys(state).length ? state : null };
}
