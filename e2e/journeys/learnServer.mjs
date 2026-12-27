/* eslint-env node */
// Learn signs at home for the browser journeys: two sets, the practice, and the place in a lesson
// (Deaf-first WP19). A small stand-in for the API's rules; the real ones are tested there
// (test_learn.py).
import { CLIP_URL } from "./signsServer.mjs";

const sign = (word, has = true) => ({ word, tip: `When to sign ${word}: every day.`, videos: has ? [{ url: `${CLIP_URL}?sign=${word}`, concept: word }] : [] });
const SETS = [
  { key: "mealtime", title: "Mealtime", intro: "Meals happen every day.", words: [sign("milk"), sign("more"), sign("cookie", false), sign("hot")] },
  { key: "family", title: "Family and people", intro: "The people your child sees.", words: [sign("mom"), sign("dad")] },
];

/** { places, practised, handle }: what was kept for this person, and the answers. */
export function lessons() {
  const state = { places: [], practised: [] };
  state.handle = ({ method, path, body, json, empty }) => {
    if (path === "/learn/sets") return json({ sets: SETS, tips: ["Sign while you talk."] });
    if (path === "/learn/practice") {
      state.practised.push([body.word, body.result]);
      return json({ word: body.word, box: body.result === "got_it" ? 1 : 0, due_at: "2026-12-27T10:00:00Z", times_practiced: 1, times_got_it: 0, learned: false });
    }
    if (path === "/learn/progress" && method === "DELETE") {
      state.places = [];
      state.practised = [];
      return empty();
    }
    if (path === "/learn/progress") return json({ items: [] });
    if (path === "/learn/lessons") return json({ items: state.places });
    const key = path.split("/")[3];
    if (!SETS.find((s) => s.key === key)?.words.some((w) => w.word === body.word)) return json({ detail: "Not a sign of this lesson" }, 404);
    const place = { lesson: key, word: body.word, finished: body.finished, updated_at: "2026-12-26T10:00:00Z" };
    state.places = [place, ...state.places.filter((p) => p.lesson !== key)];
    return json(place);
  };
  return state;
}
