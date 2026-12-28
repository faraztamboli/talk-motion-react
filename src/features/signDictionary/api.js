import { apiFetch } from "../../api/http";

/**
 * The sign dictionary and what a contributor allows (Deaf-first WP17, WP18; flag sign_dictionary).
 * What may be shown is decided on the server; nothing here works it out again.
 */
const send = (method, path, body) => apiFetch(`/signs${path}`, { method, body });

export const searchWords = (q = "", offset = 0) =>
  apiFetch(`/signs/words?q=${encodeURIComponent(q)}${offset ? `&offset=${offset}` : ""}`);
export const getWord = (id) => apiFetch(`/signs/words/${id}`);
export const addEntry = (entry) => send("POST", "/words", entry);
/** A way to sign it that was typed wrong. Refused once somebody has offered a recording for it. */
export const removeVariant = (id) => send("DELETE", `/variants/${id}`);

export const getPermissions = () => apiFetch("/signs/permissions");
export const listOwnVideos = () => apiFetch("/signs/videos");
export const listMine = () => apiFetch("/signs/mine");
export const contribute = (body) => send("POST", "/mine", body);
/** One answer about one use. `wording` is the version of the question that was on the screen. */
export const answerPermission = (id, permission, granted, wording) =>
  send("PUT", `/mine/${id}/permission`, { permission, granted, wording });
export const replaceVideo = (id, videoId) => send("PUT", `/mine/${id}/video`, { video_id: videoId, statement: true });
export const submitRecording = (id) => send("POST", `/mine/${id}/submit`);
export const withdrawRecording = (id) => send("POST", `/mine/${id}/withdraw`);

export const getDesk = () => apiFetch("/signs/review");
/** `version` is the one the reviewer looked at: a recording changed meanwhile is refused (409). */
export const reviewRecording = (id, version, decision, note = "") =>
  send("POST", `/recordings/${id}/review`, { version, decision, note });
export const closeReport = (id) => send("POST", `/reports/${id}/close`);

export const reportRecording = (id, reason, note) => send("POST", `/recordings/${id}/report`, { reason, note });
export const reportGenerated = (word, reason, note) => send("POST", "/reports", { generated_word: word, reason, note });

/** About a video of TalkMotion's older library, which no reviewer has checked. */
export const reportLibraryVideo = (word, video, reason, note) =>
  send("POST", "/reports", { generated_word: word, library_video: video, reason, note });

export const listReviewers = () => apiFetch("/signs/reviewers");
export const nameReviewer = (username, basis) => send("POST", "/reviewers", { username, basis });
export const removeReviewer = (id) => send("DELETE", `/reviewers/${id}`);
