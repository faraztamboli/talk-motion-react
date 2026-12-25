import { apiFetch } from "../../api/http";

/** REST calls for the privacy page (Deaf-first WP13, server/api/app/routers/privacy.py). */

/**
 * { keep_conversations_days, keep_choices, covered, older_than, backup_days, not_kept_minutes,
 *   not_kept_idle_minutes, deletion_answer_days, deletion_request } for the signed-in person.
 */
export function getPrivacy() {
  return apiFetch("/me/privacy");
}

/** `days` is one of the server's keep_choices, or null for "until I delete them". */
export function setKeepDays(days) {
  return apiFetch("/me/privacy", { method: "PUT", body: { keep_conversations_days: days } });
}

/** Records the request; a person at TalkMotion carries it out. */
export function requestAccountDeletion() {
  return apiFetch("/me/privacy/deletion-request", { method: "POST" });
}

export function withdrawAccountDeletion() {
  return apiFetch("/me/privacy/deletion-request", { method: "DELETE" });
}

/** The copy of the person's data, as the server built it just now. Not stored anywhere. */
export function fetchMyData() {
  return apiFetch("/me/privacy/export", { timeoutMs: 60000 });
}

/**
 * Saves the copy as a file on this device. Returns { conversations, leftOut }: how many
 * conversations are in it, and whether the server left older ones out because there are too many
 * for one file (the file says so itself).
 */
export async function downloadMyData() {
  const copy = await fetchMyData();
  const blob = new Blob([JSON.stringify(copy, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `talkmotion-my-data-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  return {
    conversations: Array.isArray(copy?.conversations) ? copy.conversations.length : 0,
    leftOut: Boolean(copy?.conversations_left_out_because_there_are_too_many),
  };
}