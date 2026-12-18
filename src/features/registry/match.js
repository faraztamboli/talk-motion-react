/**
 * Deterministic search over the feature registry: the same words always give the same results,
 * in the same order, with nothing sent anywhere. Used by the launcher (Ctrl/Cmd+K).
 *
 * Scoring, highest first:
 *   - the query says one of a feature's intents ("someone is talking to me"), or the start of one
 *     (two words or more);
 *   - the query is the feature's name;
 *   - word overlap: name words count most, then synonyms, intent words, the description;
 *     a word being typed (the last one) also matches the start of a longer word.
 * Ties keep registry order, so the list never jumps around between identical scores.
 *
 * A result found only through the start of a word ("mode" -> "model") is dropped when some
 * feature, offered or not, has one of the query's words in full: with screen colours not released,
 * "dark mode" gave Sign models (owner decision 2026-12-16). Only finished words count: the last
 * word is still being typed unless the query ends with a space, so "mode" on the way to "model"
 * keeps Sign models (reviewer, 2026-12-17). Hidden features are never shown or
 * hinted at (TM-INV-014); the list is just empty.
 */
import { FEATURES, availableFeatures } from "./features";

const STOP = new Set([
  "a", "an", "the", "i", "me", "my", "to", "for", "of", "in", "on", "is", "are", "am", "be", "do", "does",
  "can", "could", "would", "please", "want", "need", "how", "what", "where", "this", "that", "it", "and",
  "or", "with", "you", "your", "some", "someone", "somebody", "get", "go", "open", "show", "find",
]);

/** Lower case, apostrophes dropped (can't = cant), other punctuation as spaces. */
export function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Plural and -ing endings removed, so "captions" finds "caption" and "signing" finds "sign". */
function stem(word) {
  if (word.length > 4 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 3 && word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.length > 3 && word.endsWith("es") && /(sh|ch|x|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

function words(text) {
  return normalize(text).split(" ").filter((w) => w && !STOP.has(w)).map(stem);
}

const WEIGHTS = { name: 10, synonym: 8, intent: 5, description: 2 };

function indexFeature(f) {
  return {
    name: new Set(words(f.name)),
    synonym: new Set(f.synonyms.flatMap(words)),
    intent: new Set(f.intents.flatMap(words)),
    description: new Set(words(f.description)),
    intents: f.intents.map(normalize),
    normalName: normalize(f.name),
  };
}

const cache = new WeakMap();
function indexed(f) {
  if (!cache.has(f)) cache.set(f, indexFeature(f));
  return cache.get(f);
}

/** { score, full }: full counts only whole-word matches (no word being typed). */
function wordScore(qWords, idx, partialLast) {
  let score = 0;
  let full = 0;
  qWords.forEach((w, i) => {
    let best = 0;
    let bestFull = 0;
    for (const [field, weight] of Object.entries(WEIGHTS)) {
      const set = idx[field];
      if (set.has(w)) {
        best = Math.max(best, weight);
        bestFull = Math.max(bestFull, weight);
      } else if (partialLast && i === qWords.length - 1 && w.length >= 2) {
        for (const candidate of set) {
          if (candidate.startsWith(w)) {
            best = Math.max(best, weight / 2);
            break;
          }
        }
      }
    }
    score += best;
    full += bestFull;
  });
  return { score, full };
}

/** Does any feature in the registry (offered or not) have one of these words in full? */
function anyWholeWord(qWords) {
  return FEATURES.some((f) => wordScore(qWords, indexed(f), false).full > 0);
}

/**
 * Features that match the query, best first: [{ feature, score }].
 * flags: feature flags plus accountFlags; unavailable features are never returned.
 */
export function searchFeatures(query, flags = {}, { limit = 8 } = {}) {
  const q = normalize(query);
  const features = availableFeatures(flags);
  if (!q) return [];
  const qWords = words(q);
  const results = [];
  features.forEach((feature, order) => {
    const idx = indexed(feature);
    let score = 0;
    if (idx.intents.some((intent) => q === intent || q.includes(intent))) score += 100;
    // The start of a sentence being typed: two words at least, so one word never jumps the list.
    else if (q.includes(" ") && q.length >= 6 && idx.intents.some((intent) => intent.startsWith(q))) score += 60;
    if (q === idx.normalName) score += 80;
    const strong = score > 0;
    const ws = wordScore(qWords, idx, true);
    score += ws.score;
    if (score > 0) results.push({ feature, score, order, whole: strong || ws.full > 0 });
  });
  // Only the start of a word matched here, but the query has a whole word some feature knows:
  // the query is about that feature, not this one.
  const finished = /[\s.,!?;:]$/.test(query) ? qWords : qWords.slice(0, -1);
  if (results.some((r) => !r.whole) && finished.length && anyWholeWord(finished)) {
    for (let i = results.length - 1; i >= 0; i -= 1) if (!results[i].whole) results.splice(i, 1);
  }
  results.sort((a, b) => b.score - a.score || a.order - b.order);
  // When the query says a whole intent or a name, keep other results only if they share at least
  // a synonym-strength word, so "someone is talking to me" does not also offer "Contact us".
  const top = results[0]?.score || 0;
  const floor = top >= 60 ? WEIGHTS.synonym - 2 : 0;
  return results
    .filter((r) => r.score >= floor)
    .slice(0, limit)
    .map(({ feature, score }) => ({ feature, score }));
}
