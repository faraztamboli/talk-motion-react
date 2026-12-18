import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANNOUNCER_IDS, ANNOUNCE_DELAY_MS, announce, ensureAnnouncer, readingSeconds } from "./announcer";
import { announceToScreenReader } from "../../utils/accessibility";

const polite = () => document.getElementById(ANNOUNCER_IDS.polite);
const assertive = () => document.getElementById(ANNOUNCER_IDS.assertive);

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = "";
});
afterEach(() => {
  vi.useRealTimers();
});

describe("announcer", () => {
  it("creates both live regions empty, before anything is said", () => {
    ensureAnnouncer();
    expect(polite().textContent).toBe("");
    expect(polite().getAttribute("aria-live")).toBe("polite");
    expect(polite().getAttribute("role")).toBe("status");
    expect(assertive().getAttribute("aria-live")).toBe("assertive");
    // No role="alert" on the empty region: it would raise an empty alert on every page load.
    expect(assertive().getAttribute("role")).toBeNull();
    expect(assertive().getAttribute("aria-live")).toBe("assertive");
    ensureAnnouncer();
    expect(document.querySelectorAll(`#${ANNOUNCER_IDS.polite}`)).toHaveLength(1);
  });

  it("changes the text of the existing region instead of adding a new one", () => {
    ensureAnnouncer();
    const region = polite();
    announce("Saved.");
    expect(region.textContent).toBe("");
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(region.textContent).toBe("Saved.");
    expect(polite()).toBe(region);
    expect(document.querySelectorAll("[aria-live]")).toHaveLength(2);
  });

  it("says the same sentence again by clearing it first", () => {
    ensureAnnouncer();
    announce("Saved.");
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    announce("Saved.");
    expect(polite().textContent).toBe("");
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(polite().textContent).toBe("Saved.");
  });

  it("keeps only the latest of two quick announcements", () => {
    ensureAnnouncer();
    announce("Connecting");
    announce("Connected");
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(polite().textContent).toBe("Connected");
  });

  it("sends errors to the assertive region", () => {
    ensureAnnouncer();
    announce("We couldn't save that.", "assertive");
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(assertive().textContent).toBe("We couldn't save that.");
    expect(polite().textContent).toBe("");
  });

  it("ignores empty messages", () => {
    ensureAnnouncer();
    announce("   ");
    announce(null);
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(polite().textContent).toBe("");
  });

  it("is what the older announceToScreenReader helper uses now", () => {
    ensureAnnouncer();
    announceToScreenReader("Model saved", "polite");
    vi.advanceTimersByTime(ANNOUNCE_DELAY_MS);
    expect(polite().textContent).toBe("Model saved");
    // No throwaway region that would be removed a second later.
    vi.advanceTimersByTime(2000);
    expect(polite().textContent).toBe("Model saved");
    expect(document.querySelectorAll("[aria-live]")).toHaveLength(2);
  });
});

describe("readingSeconds", () => {
  it("gives short notices at least 4 s and errors at least 8 s", () => {
    expect(readingSeconds("Saved.", "success")).toBe(4);
    expect(readingSeconds("Saved.", "error")).toBe(8);
    expect(readingSeconds("Check the name.", "warning")).toBe(8);
  });

  it("grows with the length of the text, up to 20 s", () => {
    const sentence = "We couldn't reach the server, so these signs didn't play. Check your connection and try again.";
    expect(readingSeconds(sentence, "info")).toBe(Math.round(2 + 16 * 0.4));
    expect(readingSeconds("word ".repeat(200), "info")).toBe(20);
  });
});
