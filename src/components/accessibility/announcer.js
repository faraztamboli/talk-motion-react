/**
 * One place that tells screen readers about things that change on the page (Deaf-first WP2,
 * shared accessible components).
 *
 * Screen readers read a live region when its text changes, not when a region arrives already
 * holding text. So the two regions (polite and assertive) are created once, empty, when the app
 * starts, and every announcement changes their text. The text is cleared first so that the same
 * sentence twice in a row ("Saved.") is read twice.
 *
 * Announcements are for screen-reader users. Anything a Deaf person needs to know is also shown
 * on the page: an announcement never replaces visible text.
 */

export const ANNOUNCER_IDS = { polite: "tm-announcer-polite", assertive: "tm-announcer-assertive" };

/** How long after clearing a region its new text is written (long enough for screen readers). */
export const ANNOUNCE_DELAY_MS = 60;

const pending = new Map();

function region(doc, priority) {
  let el = doc.getElementById(ANNOUNCER_IDS[priority]);
  if (!el) {
    el = doc.createElement("div");
    el.id = ANNOUNCER_IDS[priority];
    // aria-live="assertive" interrupts, "polite" waits for a pause. The assertive region has no
    // role="alert": browsers raise an alert event when such an element is created, even empty,
    // so every page load announced an empty alert (review finding P3-10). role="status" raises
    // nothing on creation.
    if (priority !== "assertive") el.setAttribute("role", "status");
    el.setAttribute("aria-live", priority);
    el.setAttribute("aria-atomic", "true");
    el.className = "sr-only";
    doc.body.appendChild(el);
  }
  return el;
}

/** Create both regions, empty. Call once at start-up, before anything is announced. */
export function ensureAnnouncer(doc = globalThis.document) {
  if (!doc?.body) return;
  region(doc, "polite");
  region(doc, "assertive");
}

/**
 * Tell screen readers `message`. Errors and anything that needs action now are "assertive";
 * everything else is "polite".
 */
export function announce(message, priority = "polite", doc = globalThis.document) {
  const text = message == null ? "" : String(message).trim();
  if (!text || !doc?.body) return;
  const level = priority === "assertive" ? "assertive" : "polite";
  const el = region(doc, level);
  clearTimeout(pending.get(level));
  el.textContent = "";
  pending.set(
    level,
    setTimeout(() => {
      el.textContent = text;
      pending.delete(level);
    }, ANNOUNCE_DELAY_MS)
  );
}

/**
 * Seconds a short notice stays on screen: long enough to read it, not a fixed 2.5 s. About
 * 150 words a minute plus time to notice it; at least 4 s (8 s for errors and warnings, which
 * often need a second look), at most 20 s.
 */
export function readingSeconds(text, type = "info") {
  const words = String(text ?? "").trim().split(/\s+/).filter(Boolean).length;
  const floor = type === "error" || type === "warning" ? 8 : 4;
  return Math.min(20, Math.max(floor, Math.round(2 + words * 0.4)));
}
