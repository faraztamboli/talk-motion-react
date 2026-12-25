/**
 * Presets for situations (Deaf-first WP12, TM-COMM-010, flag `situation_presets`).
 *
 * A person can say what a conversation is for when they start it: health care, a restaurant,
 * work, travel, education or shopping. A preset is data only. It can:
 *
 * - choose what the conversation opens with (captions, the typing box or the phrases);
 * - put ready sentences for the situation, and some of the built-in sets, first on the phrases;
 * - put the quick requests in an order that fits;
 * - show the reminder about interpreters whole at the start of the conversation;
 * - switch speaking by itself (hands-free speech from clear signs) OFF for the conversation.
 *
 * A preset can never switch speaking by itself on: `handsFree` is "own" (the person's own
 * setting decides) or "off", and anything else counts as "off". Health care is "off".
 *
 * The choice is kept on this device only (per conversation, tm_conv_situations). It is not sent
 * to the server and not remembered for the next conversation: where a person is, a health place
 * for example, is nobody else's business. So the person who joins on a second phone does not get
 * the preset, and neither does another device of the same person.
 *
 * The sentences are requests and questions, some with the reason for the request ("I will not
 * hear my name called", "I read what you say as captions on this phone"). None names an
 * identity, a condition, a medicine, an allergy or an account: a person adds those themselves,
 * as their own phrases. Whether people want the reasons said for them is for Deaf and Hard of
 * Hearing people to judge.
 */

export const HANDS_FREE_OWN = "own";
export const HANDS_FREE_OFF = "off";
export const NOTICE_USUAL = "usual";
export const NOTICE_EACH_TIME = "each_time";
/** What a preset may open with. Never signing: the camera view opens only from the person's own choice. */
export const PRESET_START_MODES = ["captions", "type", "phrases"];
/** The labels of the built-in quick requests (migration 0008), which `requests` puts in order. */
export const REQUEST_LABELS = ["Say it again", "Slower", "Face me", "Write it down", "One moment", "I want to answer", "Interpreter"];
/** The built-in phrase sets a preset may put first. */
export const BUILT_IN_SETS = ["general", "doctor", "pharmacy", "bank", "phone", "work"];

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

export const PRESETS = deepFreeze([
  {
    id: "healthcare",
    name: "Health care",
    where: "Doctor, hospital, dentist, pharmacy",
    startWith: "captions",
    phraseSets: ["doctor", "pharmacy"],
    phrases: [
      "I read what you say as captions on this phone. Please speak clearly and face me.",
      "I will not hear my name called. Please come and get me.",
      "Please write down the date and time.",
      "I did not understand. Please explain it another way.",
      "I need more time to read this before I answer.",
      "Please show me where to go.",
    ],
    requests: ["Interpreter", "Write it down", "Say it again", "Slower"],
    interpreterNotice: NOTICE_EACH_TIME,
    handsFree: HANDS_FREE_OFF,
  },
  {
    id: "restaurant",
    name: "Restaurant",
    where: "Restaurant, café, takeaway",
    startWith: "phrases",
    phraseSets: [],
    phrases: [
      "A table, please.",
      "Could I see the menu, please?",
      "I would like to order. I will point at the menu.",
      "Could I have some water, please?",
      "Could I have the bill, please?",
      "Could I pay by card?",
      "Please show me the total on the screen.",
    ],
    requests: ["Say it again", "Write it down", "One moment"],
    interpreterNotice: NOTICE_USUAL,
    handsFree: HANDS_FREE_OWN,
  },
  {
    id: "work",
    name: "Work",
    where: "Meetings, colleagues, customers",
    startWith: "captions",
    phraseSets: ["work"],
    phrases: [
      "Please speak one at a time.",
      "I would like to say something.",
      "Could you send me that in writing?",
      "Please switch on captions for this meeting.",
      "I need a moment to read the captions before I answer.",
      "Could you share your screen or your notes?",
    ],
    requests: ["I want to answer", "Say it again", "Slower", "One moment"],
    interpreterNotice: NOTICE_USUAL,
    handsFree: HANDS_FREE_OWN,
  },
  {
    id: "travel",
    name: "Travel",
    where: "Station, airport, bus, taxi, hotel",
    startWith: "phrases",
    phraseSets: [],
    phrases: [
      "I will not hear announcements. Has anything changed for my journey?",
      "Please write down the platform or gate number.",
      "What time does it leave? Please write it down.",
      "Could you show me on the map?",
      "Where do I go for this? I will show you my ticket.",
      "Is this seat free?",
    ],
    requests: ["Write it down", "Say it again", "Slower"],
    interpreterNotice: NOTICE_USUAL,
    handsFree: HANDS_FREE_OWN,
  },
  {
    id: "education",
    name: "Education",
    where: "School, college, a class or course",
    startWith: "captions",
    phraseSets: [],
    phrases: [
      "Please face the class when you speak.",
      "Please repeat the question that was asked.",
      "Could I have the notes or the slides?",
      "Please write the dates and the homework on the board.",
      "I need a moment to read before I answer.",
      "I would like to ask a question.",
    ],
    requests: ["I want to answer", "Say it again", "Slower", "Write it down"],
    interpreterNotice: NOTICE_USUAL,
    handsFree: HANDS_FREE_OWN,
  },
  {
    id: "shopping",
    name: "Shopping",
    where: "Shops, markets, the checkout",
    startWith: "phrases",
    phraseSets: [],
    phrases: [
      "How much is this?",
      "Please show me the total on the screen.",
      "Could I pay by card?",
      "Where can I find this? I will show you.",
      "Do you have this in another size?",
      "Could I have a receipt, please?",
    ],
    requests: ["Write it down", "Say it again", "One moment"],
    interpreterNotice: NOTICE_USUAL,
    handsFree: HANDS_FREE_OWN,
  },
]);

/** The preset with this id, or null (no situation, or one this version does not know). */
export function presetById(id) {
  return (typeof id === "string" && PRESETS.find((p) => p.id === id)) || null;
}

/**
 * May a clear sign be spoken by itself in a conversation with this preset? Without a preset the
 * person's own setting decides. With one, only "own" leaves it to the person: a preset has no
 * value that switches it on, and a missing or unknown value switches it off.
 */
export function handsFreeAllowed(preset) {
  return !preset || preset.handsFree === HANDS_FREE_OWN;
}

/** Is the reminder about interpreters shown whole at the start of each conversation with this preset? */
export function noticeEachTime(preset) {
  return Boolean(preset) && preset.interpreterNotice === NOTICE_EACH_TIME;
}

/** What a conversation with this preset opens with, or null (as the person otherwise chose). */
export function presetStartMode(preset) {
  return preset && PRESET_START_MODES.includes(preset.startWith) ? preset.startWith : null;
}

const same = (text) =>
  String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The id of a ready sentence on the board. It is this device's, so it is never sent as a phrase id. */
export const situationPhraseId = (preset, index) => `situation:${preset.id}:${index}`;

/**
 * The phrases as the board shows them in a conversation with this preset: the situation's set
 * first (the person's own phrases in a set of the same name, then the ready sentences nobody
 * has on the board already), then the built-in sets the preset names, then everything else in
 * the order it came. Nothing is taken away. Without a preset the list is returned as it is.
 */
export function boardForPreset(items = [], preset = null) {
  if (!preset) return items;
  const names = [same(preset.name), same(preset.id)];
  const isTheirs = (p) => p.own === true && names.includes(same(p.phrase_set));
  const theirs = items.filter(isTheirs).map((p) => ({ ...p, phrase_set: preset.name }));
  const onBoard = new Set(items.map((p) => same(p.text)));
  const ready = preset.phrases
    .map((text, index) => ({
      id: situationPhraseId(preset, index),
      phrase_set: preset.name,
      text,
      label: null,
      own: false,
      favourite: false,
      situation: true,
    }))
    .filter((p) => !onBoard.has(same(p.text)));
  const named = preset.phraseSets.flatMap((set) => items.filter((p) => p.phrase_set === set && !isTheirs(p)));
  const moved = new Set(named);
  const rest = items.filter((p) => !isTheirs(p) && !moved.has(p));
  return [...theirs, ...ready, ...named, ...rest];
}

/**
 * The quick requests in the preset's order: the person's own requests stay first, then the
 * built-in ones the preset names, in its order, then the others as they were.
 */
export function orderRequests(requests = [], preset = null) {
  if (!preset || !Array.isArray(preset.requests) || preset.requests.length === 0) return requests;
  const rank = (p) => {
    if (p.own === true) return -1;
    const at = preset.requests.indexOf(p.label);
    return at === -1 ? preset.requests.length : at;
  };
  return requests
    .map((p, index) => ({ p, index, rank: rank(p) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.p);
}

/** What is wrong with a preset, as sentences; none when it can be used. For the data test. */
export function presetProblems(preset) {
  const problems = [];
  const text = (value) => typeof value === "string" && value.trim().length > 0;
  if (!preset || typeof preset !== "object") return ["not a preset"];
  if (!/^[a-z]+$/.test(String(preset.id || ""))) problems.push("id must be lower-case letters");
  if (!text(preset.name)) problems.push("name is missing");
  if (!text(preset.where)) problems.push("where is missing");
  if (!PRESET_START_MODES.includes(preset.startWith)) problems.push(`startWith must be one of ${PRESET_START_MODES.join(", ")}`);
  if (![HANDS_FREE_OWN, HANDS_FREE_OFF].includes(preset.handsFree)) problems.push("handsFree must be own or off: a preset cannot switch it on");
  if (![NOTICE_USUAL, NOTICE_EACH_TIME].includes(preset.interpreterNotice)) problems.push("interpreterNotice must be usual or each_time");
  if (!Array.isArray(preset.phraseSets) || preset.phraseSets.some((set) => !BUILT_IN_SETS.includes(set))) problems.push("phraseSets must name built-in sets");
  if (!Array.isArray(preset.requests) || preset.requests.some((label) => !REQUEST_LABELS.includes(label))) problems.push("requests must name built-in quick requests");
  if (new Set(preset.requests || []).size !== (preset.requests || []).length) problems.push("a quick request is named twice");
  if (!Array.isArray(preset.phrases) || preset.phrases.length === 0) problems.push("phrases are missing");
  (Array.isArray(preset.phrases) ? preset.phrases : []).forEach((phrase) => {
    if (!text(phrase)) problems.push("an empty phrase");
    else if (phrase.length > 120) problems.push(`too long to read at a glance: ${phrase}`);
  });
  const seen = new Set((preset.phrases || []).map(same));
  if (seen.size !== (preset.phrases || []).length) problems.push("a phrase is there twice");
  return problems;
}

// ---------------------------------------------------------------------------------------------
// Which situation a conversation was started with, on this device only.

export const SITUATIONS_KEY = "tm_conv_situations";
export const SITUATIONS_KEPT = 20;

function storage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function readAll(store) {
  try {
    const raw = JSON.parse(store?.getItem(SITUATIONS_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (entry) => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string" && entry[0] && Boolean(presetById(entry[1]))
    );
  } catch {
    return [];
  }
}

function writeAll(store, entries) {
  try {
    if (entries.length === 0) store?.removeItem(SITUATIONS_KEY);
    else store?.setItem(SITUATIONS_KEY, JSON.stringify(entries.slice(-SITUATIONS_KEPT)));
  } catch {
    // storage unavailable (private browsing): the situation holds for this visit only
  }
}

/** Keep the situation of a conversation that was just started. Only the two ids are kept. */
export function rememberSituation(conversationId, presetId, store = storage()) {
  if (typeof conversationId !== "string" || !conversationId || !presetById(presetId)) return;
  writeAll(store, [...readAll(store).filter(([id]) => id !== conversationId), [conversationId, presetId]]);
}

/** The id of the preset this conversation was started with on this device, or null. */
export function situationOf(conversationId, store = storage()) {
  const found = readAll(store).find(([id]) => id === conversationId);
  return found ? found[1] : null;
}

/**
 * The conversations the server just listed for this person: the situation of every one that has
 * ended is not kept any longer (R57-W3: one that ended on another device, or by itself, and was
 * never opened here again). Only what the list says has ended is dropped: a conversation that is
 * not in the list (the list is the newest ones) keeps its situation, and with it its rule.
 */
export function forgetEndedSituations(conversations, store = storage()) {
  const ended = new Set(
    (Array.isArray(conversations) ? conversations : []).filter((c) => c && c.status === "ended").map((c) => String(c.id))
  );
  if (ended.size === 0) return;
  const all = readAll(store);
  const left = all.filter(([id]) => !ended.has(id));
  if (left.length !== all.length) writeAll(store, left);
}

/** The conversation is over: its situation is not kept any longer. */
export function forgetSituation(conversationId, store = storage()) {
  const all = readAll(store);
  const left = all.filter(([id]) => id !== conversationId);
  if (left.length !== all.length) writeAll(store, left);
}
