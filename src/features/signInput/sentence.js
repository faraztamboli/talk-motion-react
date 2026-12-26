/**
 * The sentence being signed, as a reducer.
 *
 * Each prediction for a segment becomes a word: "firm" at or above the firm threshold,
 * "tentative" between the two thresholds (shown with a "?" and kept, so the signer decides),
 * and below that it is reported as a miss instead of disappearing silently. Repeats are kept
 * (a real "very very"); the segmenter no longer cuts one held sign into two.
 *
 * With `keepUnknown` (flag sign_screen) a sign that was not recognised, or whose answer never
 * came, keeps its place in the sentence as a word of status "unknown" with no word of its own: a
 * sentence that lost its NOT says the opposite. The signer picks one of the close guesses, signs it
 * again ("again": the next sign takes this place) or leaves it out. It is never part of the gloss.
 * The sentence remembers both: `unrecognised` (there was one, whatever became of it) and `dropped`
 * (how many were left out), because such a sentence is never spoken without a tap.
 *
 * Predictions in flight are tracked by request id within a generation: Clear, Send and Reset
 * start a new generation, so a late answer from before can never land in the next sentence and
 * the pending count can't go negative or get stuck.
 */

export const CONFIDENCE_FIRM = 0.65;
export const CONFIDENCE_TENTATIVE = 0.35;

/**
 * A recognized sentence clear enough to be spoken without a tap, for people who turned on
 * hands-free speech: every sign (meta.minConfidence, else the mean meta.confidence) was at or
 * above CONFIDENCE_FIRM. Unknown confidence is not clear (TM-INV-003): it waits for a tap.
 * The one rule for Conversation Mode's sign tray and the Translator.
 */
export function clearEnough(meta) {
  // A sign was not recognised: also when it was then guessed, signed again or left out, only the
  // person can say that the sentence is right now.
  if (meta?.leftOut > 0 || meta?.hadUnrecognised) return false;
  const value = typeof meta?.minConfidence === "number" ? meta.minConfidence : meta?.confidence;
  // A model may ask for more than the usual threshold (its registry entry), never for less.
  const firm = Math.max(CONFIDENCE_FIRM, typeof meta?.firm === "number" ? meta.firm : 0);
  return typeof value === "number" && value >= firm;
}

export const initialSentence = {
  generation: 0,
  words: [], // { id, word, confidence, status: "firm" | "tentative", alternatives: [{word, confidence}] }
  pending: [], // request ids in flight for this generation
  lastMiss: null, // { at, best } when a segment was too uncertain to show
  error: null, // last prediction error message, cleared by the next success
  nextId: 1,
  again: null, // { id, not }: the next sign takes the place of word `id`; `not`: requests made before that
  unrecognised: false, // a sign of this sentence was not recognised
  dropped: 0, // signs that were not recognised and were taken out of the sentence
};

function cleanPredictions(predictions) {
  if (!Array.isArray(predictions)) return [];
  return predictions
    .filter((p) => p && typeof p.word === "string" && p.word && Number.isFinite(Number(p.confidence)))
    .map((p) => ({ word: p.word, confidence: Number(p.confidence) }))
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 3);
}

/** Puts a new word in: in the place it was signed again for, else in the order the signs were made. */
function place(state, word, requestId) {
  const again = state.again && !state.again.not.includes(requestId) ? state.words.find((w) => w.id === state.again.id) : null;
  if (again) {
    return { ...state, again: null, words: state.words.map((w) => (w === again ? { ...word, order: again.order } : w)), nextId: state.nextId + 1 };
  }
  const at = state.words.findIndex((w) => w.order > requestId);
  const placed = { ...word, order: requestId };
  const words = at < 0 ? [...state.words, placed] : [...state.words.slice(0, at), placed, ...state.words.slice(at)];
  return { ...state, words, nextId: state.nextId + 1 };
}

const unknownWord = (state, alternatives) => ({ id: state.nextId, word: null, confidence: 0, status: "unknown", alternatives });

/** "again" belongs to one word: without it there is nothing to sign again. */
const stillThere = (state) => (state.again && !state.words.some((w) => w.id === state.again.id) ? { ...state, again: null } : state);

/** Takes a word out; one that was not recognised is counted, because something signed is missing then. */
const without = (state, id) => stillThere({
  ...state,
  words: state.words.filter((w) => w.id !== id),
  dropped: state.dropped + (state.words.some((w) => w.id === id && w.status === "unknown") ? 1 : 0),
});

export function sentenceReducer(state, action) {
  switch (action.type) {
    case "requested": {
      if (action.generation !== state.generation) return state;
      return { ...state, pending: [...state.pending, action.requestId] };
    }
    case "predicted": {
      if (action.generation !== state.generation) return state;
      const pending = state.pending.filter((id) => id !== action.requestId);
      const ranked = cleanPredictions(action.predictions);
      const top = ranked[0];
      const thresholds = { firm: action.firm ?? CONFIDENCE_FIRM, tentative: action.tentative ?? CONFIDENCE_TENTATIVE };
      if (!top || top.confidence < thresholds.tentative) {
        const missed = { ...state, pending, error: null, lastMiss: { at: action.at ?? Date.now(), best: top || null } };
        return action.keepUnknown ? place({ ...missed, unrecognised: true }, unknownWord(state, ranked), action.requestId) : missed;
      }
      const word = {
        id: state.nextId,
        word: top.word,
        confidence: top.confidence,
        status: top.confidence >= thresholds.firm ? "firm" : "tentative",
        alternatives: ranked.slice(1),
      };
      return place({ ...state, pending, error: null }, word, action.requestId);
    }
    case "failed": {
      if (action.generation !== state.generation) return state;
      const failed = { ...state, pending: state.pending.filter((id) => id !== action.requestId), error: action.message || "Recognition failed" };
      return action.keepUnknown ? place({ ...failed, unrecognised: true }, unknownWord(state, []), action.requestId) : failed;
    }
    case "undo":
      return state.words.length ? without(state, state.words.at(-1).id) : state;
    case "remove":
      return without(state, action.id);
    case "again":
      // Chosen a second time: the next sign goes to the end as usual.
      return { ...state, again: state.again?.id === action.id ? null : { id: action.id, not: state.pending } };
    case "choose": {
      // Replace a word with one of its alternatives; the chosen word is now certain.
      return {
        ...state,
        again: state.again?.id === action.id ? null : state.again,
        words: state.words.map((w) => {
          if (w.id !== action.id) return w;
          const others = [{ word: w.word, confidence: w.confidence }, ...w.alternatives].filter((a) => a.word && a.word !== action.word);
          const picked = w.alternatives.find((a) => a.word === action.word);
          return { ...w, word: action.word, confidence: picked?.confidence ?? w.confidence, status: "firm", alternatives: others.slice(0, 2) };
        }),
      };
    }
    case "confirm":
      return { ...state, words: state.words.map((w) => (w.id === action.id ? { ...w, status: "firm" } : w)) };
    case "clear":
    case "sent":
      return { ...initialSentence, generation: state.generation + 1, nextId: state.nextId };
    case "dismissError":
      return { ...state, error: null };
    default:
      return state;
  }
}

/** The words that say something: not the places of signs that were not recognised. */
export const knownWords = (state) => state.words.filter((w) => w.status !== "unknown");

/** The gloss to send: every word the signer kept, tentative ones included. */
export const glossOf = (state) => knownWords(state).map((w) => w.word);
