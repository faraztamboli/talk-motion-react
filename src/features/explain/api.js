import { apiFetch } from "../../api/http";

/** Explain a document (server/api/app/routers/language.py, doc 14). Nothing is stored. */

const EXPLAIN_TIMEOUT_MS = 60000;

export function explainText(text) {
  const form = new FormData();
  form.append("text", text);
  return apiFetch("/language/explain", { method: "POST", body: form, timeoutMs: EXPLAIN_TIMEOUT_MS });
}

/** `photo`: a Blob already shrunk by shrinkImage (the API takes up to 900 KB). */
export function explainPhoto(photo) {
  const form = new FormData();
  form.append("image", photo, photo.name || "document.jpg");
  return apiFetch("/language/explain", { method: "POST", body: form, timeoutMs: EXPLAIN_TIMEOUT_MS });
}

/**
 * Deaf-first WP14 (flag document_check; without it the server answers 404). Who a document is
 * sent to and what can be sent: { available, provider, outside, max_pages, max_page_bytes,
 * max_chars, checks }. The page shows it before anything leaves the device.
 */
export function getExplainInfo() {
  return apiFetch("/language/explain/info");
}

/**
 * One page of a document of several pages, copied out as text: { text, unreadable, model }.
 * `photo`: a Blob already shrunk by shrinkImage. Nothing is explained by this call.
 */
export function readPage(photo) {
  const form = new FormData();
  form.append("image", photo, photo.name || "document.jpg");
  return apiFetch("/language/explain/read", { method: "POST", body: form, timeoutMs: EXPLAIN_TIMEOUT_MS });
}

/** A follow-up question, answered from the document's text only. */
export function askAboutDocument(documentText, question) {
  return apiFetch("/language/explain/ask", {
    method: "POST",
    body: { document_text: documentText, question },
    timeoutMs: EXPLAIN_TIMEOUT_MS,
  });
}
