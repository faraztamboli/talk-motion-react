import { apiFetch } from "../../api/http";

/**
 * The community (Deaf-first WP22, flag community). Who may read, write and decide is worked out on the
 * server; nothing here protects anything. There are no private messages.
 */
const send = (method, path, body) => apiFetch(`/community${path}`, { method, body });

export const getMe = () => apiFetch("/community/me");
/** Joining, another name, and agreeing to new rules. `rulesVersion`: the rules that were on the screen. */
export const join = (name, rulesVersion) => send("PUT", "/me", { name, adult: true, rules_version: rulesVersion });
export const leave = () => send("DELETE", "/me");

export const listPosts = (after) => apiFetch(`/community/posts${after ? `?after=${encodeURIComponent(after)}` : ""}`);
export const getThread = (id) => apiFetch(`/community/posts/${id}`);
export const writePost = (text, videoId) => send("POST", "/posts", { text, video_id: videoId || null });
export const writeAnswer = (postId, text, videoId) => send("POST", `/posts/${postId}/answers`, { text, video_id: videoId || null });
export const deletePost = (id) => send("DELETE", `/posts/${id}`);

export const reportPost = (id, reason, note) => send("POST", `/posts/${id}/report`, { reason, note });
export const blockPerson = (id) => send("PUT", `/people/${id}/block`);
export const unblockPerson = (id) => send("DELETE", `/people/${id}/block`);

export const getDesk = () => apiFetch("/community/desk");
export const decide = (body) => send("POST", "/desk/decide", body);
/** `what`: "show_again" or "end_suspension"; one decision can have both, and each is taken back by itself. */
export const undoAction = (id, what) => send("POST", `/desk/actions/${id}/undo`, { what, note: "" });

export const listModerators = () => apiFetch("/community/moderators");
export const nameModerator = (username, basis) => send("POST", "/moderators", { username, basis });
export const removeModerator = (id) => send("DELETE", `/moderators/${id}`);
