/**
 * What a Communication Pass says (Deaf-first WP10). The card holds choices from two fixed lists
 * and a few lines in the person's own words (server/api/app/services/comm_pass.py); the sentences
 * for the choices live here, so a card reads the same on the page, large on the screen, as copied
 * text and in the picture.
 *
 * There is no health field: nothing here asks about hearing, a diagnosis or anything medical,
 * and no sentence says why the person communicates the way they do.
 */
export const LIMITS = { name: 60, lines: 6, line: 140 };

/** How the person communicates, in the order the page offers them. */
export const METHODS = [
  { id: "typing", text: "I type on my phone." },
  { id: "captions", text: "I read captions of what you say." },
  { id: "signing", text: "I use sign language." },
  { id: "lip_reading", text: "I lip-read." },
  { id: "writing", text: "I write things down." },
  { id: "speech", text: "I use my voice." },
  { id: "interpreter", text: "I use a sign language interpreter." },
];

/** What helps. */
export const REQUESTS = [
  { id: "face_me", text: "Please face me when you speak." },
  { id: "speak_clearly", text: "Please speak clearly. There is no need to shout." },
  { id: "slower", text: "Please speak a little slower." },
  { id: "one_at_a_time", text: "Please speak one at a time." },
  { id: "get_attention", text: "Wave or tap my shoulder to get my attention." },
  { id: "write_it_down", text: "Please write down what is important." },
  { id: "quiet_place", text: "A quiet place with good light helps." },
  { id: "be_patient", text: "Please be patient. I may need a moment to answer." },
];

export const emptyCard = () => ({ version: 1, name: "", methods: [], requests: [], lines: [] });

// As the server: no control characters, none of the marks that change the direction of the text
// after them (the Arabic letter mark is one), no byte-order mark; one line is one line.
const notText = (code) =>
  code <= 0x1f ||
  (code >= 0x7f && code <= 0x9f) ||
  code === 0x061c ||
  code === 0x200e ||
  code === 0x200f ||
  (code >= 0x202a && code <= 0x202e) ||
  (code >= 0x2066 && code <= 0x2069) ||
  code === 0xfeff;

// Characters that are text but show nothing by themselves (soft hyphen, zero-width space and
// joiners, word joiner). They stay inside a word, where some scripts need them; a line made only
// of them is no line (R51-A1).
const SHOWS_NOTHING = /[\u00ad\u200b-\u200d\u2060]/g;

/** One line of plain text: single spaces, no characters that are not text, at most `limit`. */
export function tidy(value, limit) {
  if (typeof value !== "string") return "";
  const text = Array.from(value, (char) => (notText(char.codePointAt(0)) ? " " : char))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  if (!text.replace(SHOWS_NOTHING, "").trim()) return "";
  return Array.from(text).slice(0, limit).join("");
}

const known = (list, values) => {
  const ids = Array.isArray(values) ? values : [];
  return list.map((item) => item.id).filter((id) => ids.includes(id));
};

/**
 * A card with only what the schema names, whatever was given (a reply from the server, the copy
 * kept on this device, the form). Choices come out in the page's order.
 */
export function cleanCard(raw) {
  const card = raw && typeof raw === "object" ? raw : {};
  return {
    version: 1,
    name: tidy(card.name, LIMITS.name),
    methods: known(METHODS, card.methods),
    requests: known(REQUESTS, card.requests),
    lines: (Array.isArray(card.lines) ? card.lines : [])
      .map((line) => tidy(line, LIMITS.line))
      .filter(Boolean)
      .slice(0, LIMITS.lines),
  };
}

export function isEmptyCard(card) {
  const c = cleanCard(card);
  return !(c.name || c.methods.length || c.requests.length || c.lines.length);
}

const say = (t, key, fallback) => (typeof t === "function" ? t(key, fallback) : fallback);

/** The card in sentences: what every way of showing it is made from. */
export function cardSections(raw, t) {
  const card = cleanCard(raw);
  return {
    title: say(t, "pass.card.title", "How to communicate with me"),
    // The name is put after the words here, not into them, so it is never read as a template;
    // a name that ends a sentence itself ("Dana R.") gets no second full stop.
    name: card.name ? `${say(t, "pass.card.name", "My name is")} ${card.name}${/[.!?]$/.test(card.name) ? "" : "."}` : "",
    methodsTitle: say(t, "pass.card.methods", "How I communicate"),
    methods: METHODS.filter((m) => card.methods.includes(m.id)).map((m) => say(t, `pass.method.${m.id}`, m.text)),
    requestsTitle: say(t, "pass.card.requests", "What helps me"),
    requests: REQUESTS.filter((r) => card.requests.includes(r.id)).map((r) => say(t, `pass.request.${r.id}`, r.text)),
    lines: card.lines,
  };
}

/** For Copy: plain text with headings, to paste into a message or a note. */
export function cardText(raw, t) {
  const s = cardSections(raw, t);
  const parts = [[s.title, s.name].filter(Boolean).join("\n")];
  if (s.methods.length) parts.push([`${s.methodsTitle}:`, ...s.methods.map((line) => `- ${line}`)].join("\n"));
  if (s.requests.length) parts.push([`${s.requestsTitle}:`, ...s.requests.map((line) => `- ${line}`)].join("\n"));
  if (s.lines.length) parts.push(s.lines.join("\n"));
  return parts.join("\n\n");
}

/** For showing large: the sentences only, a blank line between the groups. */
export function cardShowText(raw, t) {
  const s = cardSections(raw, t);
  return [[s.name], s.methods, s.requests, s.lines]
    .map((group) => group.filter(Boolean).join("\n"))
    .filter(Boolean)
    .join("\n\n");
}