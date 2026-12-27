import { apiFetch } from "../../api/http";

/** Learn signs at home (server/api/app/routers/learn.py, doc 14). */

/** { sets: [{ key, title, intro, words: [{ word, tip, videos: [{ url }] }] }], tips: [] } */
export function getSets() {
  return apiFetch("/learn/sets");
}

/** { items: [{ word, box, due_at, times_practiced, times_got_it, learned }] } */
export function getProgress() {
  return apiFetch("/learn/progress");
}

/** result: "got_it" | "again" — the person's own rating. */
export function recordPractice(word, result) {
  return apiFetch("/learn/practice", { method: "POST", body: { word, result } });
}

/** WP19: { items: [{ lesson, word, finished, updated_at }] }, the lesson opened last first. */
export function getPlaces() {
  return apiFetch("/learn/lessons");
}

/** The sign now on the screen of a lesson. */
export function keepPlace(lesson, word, finished = false) {
  return apiFetch(`/learn/lessons/${encodeURIComponent(lesson)}`, { method: "PUT", body: { word, finished } });
}

export function resetProgress() {
  return apiFetch("/learn/progress", { method: "DELETE" });
}
