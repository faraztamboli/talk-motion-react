import { apiFetch } from "../../api/http";

/** REST calls for the Communication Pass (server/api/app/routers/comm_pass.py). */

/** { card: { version, name, methods, requests, lines }, updated_at, saved } */
export function getPass() {
  return apiFetch("/me/pass");
}

/** Replaces the whole card. An empty card removes what was stored. */
export function savePass(card) {
  return apiFetch("/me/pass", { method: "PUT", body: card });
}

export function deletePass() {
  return apiFetch("/me/pass", { method: "DELETE" });
}