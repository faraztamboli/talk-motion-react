/**
 * Lessons (Deaf-first WP19, flag lesson_player): a set of signs, one sign at a time. The server
 * keeps the word a person was at, not its number, so a set that changes does not move them.
 */
import { playableWords } from "./schedule";

/** Where the person is in `set`: { words, index, state }. state: "new" | "open" | "finished". */
export function placeIn(set, places = []) {
  const words = playableWords(set);
  const place = places.find((p) => p.lesson === set?.key);
  if (!place) return { words, index: 0, state: "new" };
  if (place.finished) return { words, index: 0, state: "finished" };
  const at = words.findIndex((w) => w.word === place.word);
  if (at >= 0) return { words, index: at, state: "open" };
  // The sign has no video any more: the next one of the set that has, or the last one before it.
  const all = set.words.map((w) => w.word);
  const from = all.indexOf(place.word);
  const next = words.findIndex((w) => all.indexOf(w.word) > from);
  return { words, index: next >= 0 ? next : Math.max(words.length - 1, 0), state: "open" };
}

/** The lesson to go on with: the one gone on with last that is not finished, or null. `places` come latest first. */
export function lessonToGoOnWith(sets, places = []) {
  for (const p of places) {
    const set = sets.find((s) => s.key === p.lesson);
    if (set && !p.finished) {
      const place = placeIn(set, places);
      if (place.words.length) return { set, ...place };
    }
  }
  return null;
}

/**
 * Sends the person's place, one request at a time and only the latest: somebody who presses Next
 * quickly must not end up at an earlier sign because two answers crossed.
 * `onResult(true | false)` says whether the last one was kept.
 */
export function placeKeeper(send, onResult = () => {}) {
  let waiting = null;
  let busy = false;
  const go = async () => {
    if (busy) return;
    busy = true;
    while (waiting) {
      const place = waiting;
      waiting = null;
      let kept = true;
      try {
        await send(place);
      } catch {
        kept = false;
      }
      if (!waiting) onResult(kept);
    }
    busy = false;
  };
  return (place) => {
    waiting = place;
    go();
  };
}
