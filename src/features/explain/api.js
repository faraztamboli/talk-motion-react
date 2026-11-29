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

/** A follow-up question, answered from the document's text only. */
export function askAboutDocument(documentText, question) {
  return apiFetch("/language/explain/ask", {
    method: "POST",
    body: { document_text: documentText, question },
    timeoutMs: EXPLAIN_TIMEOUT_MS,
  });
}
