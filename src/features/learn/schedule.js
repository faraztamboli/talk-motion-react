/**
 * Which signs to practice now. Signs that are due come first (oldest first), then new signs in
 * the order the sets list them, a few at a time so a session stays short.
 */
export const NEW_PER_SESSION = 5;
export const MAX_SESSION = 12;

/** Words that have a sign video; the others cannot be practiced yet. */
export function playableWords(set) {
  return (set?.words || []).filter((w) => w.videos?.length > 0);
}

export function progressByWord(items = []) {
  return Object.fromEntries(items.map((p) => [p.word, p]));
}

export function buildSession(sets, progressItems, { now = Date.now(), setKey = null, newCount = NEW_PER_SESSION } = {}) {
  const progress = progressByWord(progressItems);
  const chosen = setKey ? sets.filter((s) => s.key === setKey) : sets;
  const words = chosen.flatMap(playableWords);
  const due = words
    .filter((w) => progress[w.word] && new Date(progress[w.word].due_at).getTime() <= now)
    .sort((a, b) => new Date(progress[a.word].due_at) - new Date(progress[b.word].due_at));
  const fresh = words.filter((w) => !progress[w.word]).slice(0, newCount);
  return [...due, ...fresh].slice(0, MAX_SESSION);
}

export function setStats(set, progressItems) {
  const progress = progressByWord(progressItems);
  const words = playableWords(set);
  return {
    total: words.length,
    learned: words.filter((w) => progress[w.word]?.learned).length,
    started: words.filter((w) => progress[w.word]).length,
  };
}

export function dueCount(sets, progressItems, now = Date.now()) {
  return buildSession(sets, progressItems, { now, newCount: 0 }).length;
}
