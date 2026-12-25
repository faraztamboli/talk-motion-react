import { apiFetch, getAccessToken } from "../../api/http";

/** REST calls for Conversation Mode (server/api/app/routers/conversations.py). */

export function createConversation(body) {
  return apiFetch("/conversations", { method: "POST", body });
}

/** Start a captioned lesson (settings.kind="lesson"): students join one code as readers. */
export function createLesson(classroomName) {
  return createConversation({
    title: `${classroomName} lesson`,
    mode: "two_device",
    owner_role: "partner",
    settings: { kind: "lesson", plain_language: true },
  });
}

/** Conversations this account owns or joined, newest first (at most 50). */
export function listConversations() {
  return apiFetch("/conversations");
}

/** Owner only: deletes the conversation and everything said in it. */
export function deleteConversation(conversationId) {
  return apiFetch(`/conversations/${conversationId}`, { method: "DELETE" });
}

export function getConversation(conversationId, token) {
  return apiFetch(`/conversations/${conversationId}`, { token });
}

/** Owner: issue a fresh 30-minute join code so a second device can join. */
export function shareConversation(conversationId) {
  return apiFetch(`/conversations/${conversationId}/join-code`, { method: "POST" });
}

/**
 * The host removes a person (WP11). Their token stops working and the join code is withdrawn:
 * the answer is the conversation, without a code.
 */
export function removeParticipant(conversationId, participantId) {
  return apiFetch(`/conversations/${conversationId}/participants/${participantId}`, { method: "DELETE" });
}

export function endConversation(conversationId) {
  return apiFetch(`/conversations/${conversationId}/end`, { method: "POST" });
}

/** Anyone with a code can join; a signed-in user is linked to their account. */
export function joinConversation({ joinCode, displayName, role }) {
  return apiFetch("/conversations/join", {
    method: "POST",
    body: { join_code: joinCode, display_name: displayName, role },
    auth: Boolean(getAccessToken()),
  });
}

export function listUtterances(conversationId, { afterId = 0, token } = {}) {
  return apiFetch(`/conversations/${conversationId}/utterances?after_id=${afterId}`, { token });
}

/** Transcript cues: [{ start_ms, end_ms, speaker, text, gloss, plain_text, source }]. */
export function fetchTranscript(conversationId, { token } = {}) {
  return apiFetch(`/conversations/${conversationId}/transcript?format=json`, { token });
}

/** Plain-text transcript a person can read or save. */
export function transcriptToText(cues) {
  const stamp = (ms) => {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  };
  return cues.map((c) => `[${stamp(c.start_ms)}] ${c.speaker}: ${c.text}`).join("\n");
}

/** Saves the transcript as a .txt file on this device. */
export async function downloadTranscript(conversationId, { token, startedAt } = {}) {
  const res = await fetchTranscript(conversationId, { token });
  if (res.words_deleted) throw new Error("The words of this conversation have been deleted.");
  const blob = new Blob([transcriptToText(res.cues)], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `conversation-${String(startedAt || new Date().toISOString()).slice(0, 10)}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

// --------------------------------------------------------------------------------------------
// Deaf-first WP13 (flag history_privacy): a person's own list of conversations.

/**
 * One page of the caller's conversations, newest first: { items, next_cursor }. Each item is
 * { conversation, mine: { title, note, bookmarked }, is_owner, match }. `q` (two characters or
 * more) looks in the caller's own titles and notes, the other people's names and the words said.
 * `from` and `before` are Dates on when a conversation started.
 */
export function listHistory({ q = "", from = null, before = null, bookmarked = false, cursor = null, limit = 20 } = {}) {
  const params = new URLSearchParams();
  if (q.trim().length >= 2) params.set("q", q.trim().slice(0, 100));
  if (from) params.set("from", from.toISOString());
  if (before) params.set("before", before.toISOString());
  if (bookmarked) params.set("bookmarked", "true");
  if (cursor) params.set("cursor", cursor);
  params.set("limit", String(limit));
  return apiFetch(`/conversations/history?${params.toString()}`);
}

/** The caller's own title, note and bookmark for a conversation; only the fields given change. */
export function setConversationMark(conversationId, changes) {
  return apiFetch(`/conversations/${conversationId}/mark`, { method: "PUT", body: changes });
}

/**
 * Delete several conversations: { deleted, removed_from_list, not_found }. One the caller
 * started is deleted for everyone; one someone else started is only taken out of the caller's list.
 */
export function deleteConversations(ids) {
  return apiFetch("/conversations/history/delete", { method: "POST", body: { ids } });
}
