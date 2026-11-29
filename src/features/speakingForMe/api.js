import { apiFetch } from "../../api/http";

/** REST calls for "Speaking for me" (server/api/app/routers/phrases.py and voices.py). */

/** Built-in phrases, plus your own when signed in: { items: [{ id, phrase_set, text, own }] }. */
export function listPhrases({ signedIn = true } = {}) {
  return apiFetch("/phrases", { auth: signedIn });
}

export function addPhrase(text, phraseSet) {
  return apiFetch("/phrases", { method: "POST", body: { text, ...(phraseSet ? { phrase_set: phraseSet } : {}) } });
}

export function editPhrase(id, text) {
  return apiFetch(`/phrases/${id}`, { method: "PATCH", body: { text } });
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
