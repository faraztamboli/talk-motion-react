import { rpc, sessionToken } from "../../api/rpc";

/**
 * "Get help" messages from the app.
 *
 * The person's message goes to an inbox through EmailJS, the same service and template the
 * public site's contact and feedback forms use (listed in the privacy policy). A copy is also
 * kept in the classic server's contact_us_message table. Only the e-mail reaches a person, so
 * the page reports success only when the e-mail went out.
 */
export const SUPPORT_EMAIL = "info@talk-motion.com";

const EJ_URL = "https://api.emailjs.com/api/v1.0/email/send";
const EJ_SERVICE = import.meta.env.VITE_EMAILJS_SERVICE_ID ?? "service_tc4ncd4";
const EJ_TEMPLATE = import.meta.env.VITE_EMAILJS_TEMPLATE_ID ?? "template_8vwlwpg";
const EJ_PUBLIC = import.meta.env.VITE_EMAILJS_PUBLIC_KEY ?? "KS80dVx4DYpL3XfBD";
const SERVER_TIMEOUT_MS = 8000;

/** What the message is about, in the person's words. Keys are stable; labels are copy. */
export const TOPICS = [
  { value: "login", label: "I can't log in" },
  { value: "broken", label: "Something isn't working" },
  { value: "question", label: "A question" },
  { value: "pilot", label: "A pilot or pricing" },
  { value: "other", label: "Something else" },
];

export function topicLabel(value) {
  return (TOPICS.find((t) => t.value === value) || TOPICS[TOPICS.length - 1]).label;
}

/** The contact template's four fields: first_name, last_name, email, message. */
export function toContactFields({ name, email, topic, message }, { page } = {}) {
  const label = topicLabel(topic);
  const lines = [`Topic: ${label}`, page ? `Sent from: ${page}` : null, "", String(message || "").trim()];
  return {
    first_name: String(name || "").trim(),
    last_name: `[App: ${label}]`,
    email: String(email || "").trim(),
    message: lines.filter((line) => line !== null).join("\n"),
  };
}

async function viaEmail(fields, fetchImpl) {
  const res = await fetchImpl(EJ_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      service_id: EJ_SERVICE,
      template_id: EJ_TEMPLATE,
      user_id: EJ_PUBLIC,
      template_params: fields,
    }),
  });
  return Boolean(res && res.ok);
}

async function viaServer(fields) {
  // Classic signature: addContactUsMessage(sessionid, first_name, last_name, email, message).
  const res = await rpc(
    "addContactUsMessage",
    [sessionToken() || "", fields.first_name, fields.last_name, fields.email, fields.message],
    { raw: true, timeoutMs: SERVER_TIMEOUT_MS }
  );
  return Boolean(res) && res.status !== "fail" && !res.error;
}

/**
 * Sends the message by e-mail and records a copy, in parallel.
 * Resolves to { emailed, recorded }; it never rejects.
 */
export async function sendContactMessage(values, { fetchImpl = globalThis.fetch, page } = {}) {
  const fields = toContactFields(values, { page });
  const [mail, record] = await Promise.allSettled([viaEmail(fields, fetchImpl), viaServer(fields)]);
  return {
    emailed: mail.status === "fulfilled" && mail.value === true,
    recorded: record.status === "fulfilled" && record.value === true,
  };
}
