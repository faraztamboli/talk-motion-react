import { apiFetch } from "../../api/http";

/** REST calls for "Speaking for me" (server/api/app/routers/phrases.py and voices.py). */

/**
 * Built-in phrases, plus your own when signed in:
 * { items: [{ id, phrase_set, text, own, label, favourite }] }. `repair` also asks for the
 * built-in quick requests (WP9), which a page from before does not get.
 */
export function listPhrases({ signedIn = true, repair = false } = {}) {
  return apiFetch(repair ? "/phrases?repair=true" : "/phrases", { auth: signedIn });
}

export function addPhrase(text, phraseSet) {
  return apiFetch("/phrases", { method: "POST", body: { text, ...(phraseSet ? { phrase_set: phraseSet } : {}) } });
}

/** Changes the words (a string), or `{ text, phraseSet }` for the words, the category, or both. */
export function editPhrase(id, change) {
  const body =
    typeof change === "string"
      ? { text: change }
      : {
          ...(change?.text !== undefined ? { text: change.text } : {}),
          ...(change?.phraseSet !== undefined ? { phrase_set: change.phraseSet } : {}),
        };
  return apiFetch(`/phrases/${id}`, { method: "PATCH", body });
}

/** Marks one of your phrases or a built-in one as a favourite, for you only (WP9). */
export function setFavourite(id, on) {
  return apiFetch(`/phrases/${id}/favourite`, { method: on ? "PUT" : "DELETE" });
}

/** Puts one set's phrases in this order on your board (WP9). */
export function orderPhrases(ids) {
  return apiFetch("/phrases/order", { method: "PUT", body: { ids } });
}

/** Back to the usual order everywhere on your board. Favourites stay. */
export function usualOrder() {
  return apiFetch("/phrases/order", { method: "DELETE" });
}

/** Moves your own phrases from one category to another. */
export function renameSet(old, next) {
  return apiFetch("/phrases/sets/rename", { method: "POST", body: { old, new: next } });
}

/** Deletes your own phrase, or hides a built-in one from your board. */
export function removePhrase(id) {
  return apiFetch(`/phrases/${id}`, { method: "DELETE" });
}

/** Shows every built-in phrase you hid. */
export function restorePhrases() {
  return apiFetch("/phrases/restore", { method: "POST" });
}

export function getAbout() {
  return apiFetch("/me/about");
}

export function saveAbout({ aboutMe, useInSuggestions }) {
  return apiFetch("/me/about", {
    method: "PUT",
    body: { about_me: aboutMe, use_in_suggestions: useInSuggestions },
  });
}

/** Voices you can pick, your personal ones first, and whether you may make one. */
export function listVoices({ provider, signedIn = true } = {}) {
  const query = provider ? `?provider=${encodeURIComponent(provider)}` : "";
  return apiFetch(`/voices${query}`, { auth: signedIn });
}

/**
 * Makes a personal voice from your recordings. `consentText` must be the exact statement the
 * server sent (listVoices().consent_text), which the person agreed to.
 */
export function createPersonalVoice({ name, consentText, files, provider }) {
  const form = new FormData();
  form.append("name", name);
  form.append("consent", "true");
  form.append("consent_text", consentText);
  if (provider) form.append("provider", provider);
  files.forEach((file, i) => form.append("files", file, file.name || `recording-${i + 1}.webm`));
  return apiFetch("/voices/personal", { method: "POST", body: form, timeoutMs: 120000 });
}

export function deletePersonalVoice(profileId) {
  return apiFetch(`/voices/personal/${profileId}`, { method: "DELETE" });
}
