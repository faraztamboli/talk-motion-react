/**
 * Show text (Deaf-first WP8, TM-COMM-007): the person's words, large, on this screen. It only
 * shows: nothing is sent, stored or spoken.
 */
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ShowText from "./ShowText";
import ShowTextPage from "./ShowTextPage";
import { MAX_SIZE, MIN_SIZE, largestFit, stepSize } from "./fit";
import { SHOW_PREFS_KEY, readShowPrefs, saveShowPrefs } from "./showPrefs";
import { FEATURES } from "../registry/features";
import { noAuthLayoutPages, isRemotePyOptionalPath } from "../../config/layoutConfig";
import { envDefaults } from "../../config/flags";

const WORDS = "Where is platform 4, please?";

function Holder({ start = "", onClose = () => {}, notice = null }) {
  const [text, setText] = useState(start);
  return (
    <>
      <button type="button">before</button>
      <ShowText text={text} onTextChange={setText} onClose={onClose} closeLabel="Back" notice={notice} />
    </>
  );
}

describe("sizes", () => {
  it("finds the largest size that fits", () => {
    expect(largestFit((size) => size <= 137)).toBe(137);
    expect(largestFit((size) => size <= 24)).toBe(24);
    expect(largestFit(() => true)).toBe(MAX_SIZE);
  });

  it("never goes below the smallest size: the screen scrolls instead", () => {
    expect(largestFit(() => false)).toBe(MIN_SIZE);
    expect(largestFit((size) => size <= 10)).toBe(MIN_SIZE);
  });

  it("asks only a handful of times", () => {
    const fits = vi.fn((size) => size <= 200);
    largestFit(fits);
    expect(fits.mock.calls.length).toBeLessThanOrEqual(12);
  });

  it("Bigger and Smaller move by a step and stop at the ends", () => {
    expect(stepSize(100, 1)).toBe(120);
    expect(stepSize(120, -1)).toBe(100);
    expect(stepSize(MAX_SIZE, 1)).toBe(MAX_SIZE);
    expect(stepSize(MIN_SIZE, -1)).toBe(MIN_SIZE);
  });
});

describe("what is remembered", () => {
  beforeEach(() => localStorage.clear());

  it("only whether the colours are swapped", () => {
    expect(readShowPrefs()).toEqual({ swapped: false });
    saveShowPrefs({ swapped: true, text: WORDS });
    expect(localStorage.getItem(SHOW_PREFS_KEY)).toBe('{"swapped":true}');
    expect(readShowPrefs()).toEqual({ swapped: true });
    saveShowPrefs({ swapped: false });
    expect(localStorage.getItem(SHOW_PREFS_KEY)).toBeNull();
  });

  it("survives storage that is broken or blocked", () => {
    localStorage.setItem(SHOW_PREFS_KEY, "{not json");
    expect(readShowPrefs()).toEqual({ swapped: false });
    const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
    expect(readShowPrefs(blocked)).toEqual({ swapped: false });
    expect(() => saveShowPrefs({ swapped: true }, blocked)).not.toThrow();
  });
});

describe("the large view", () => {
  let speak;
  let fetchSpy;
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    speak = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn(), getVoices: () => [] });
    fetchSpy = vi.fn(() => Promise.reject(new Error("no network in Show text")));
    vi.stubGlobal("fetch", fetchSpy);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("opens on a box when there are no words, and shows them only when asked", () => {
    renderWithProviders(<Holder />);
    const dialog = screen.getByRole("dialog", { name: "Show text" });
    const box = within(dialog).getByRole("textbox", { name: "What do you want to show?" });
    expect(document.activeElement).toBe(box);
    const showButton = within(dialog).getByRole("button", { name: "Show it large" });
    expect(showButton.disabled).toBe(true);
    expect(within(dialog).getByText("Shown on this screen only. Nothing is sent, saved or spoken.")).toBeTruthy();
    fireEvent.change(box, { target: { value: "   " } });
    expect(showButton.disabled).toBe(true); // blanks are not words
    fireEvent.change(box, { target: { value: WORDS } });
    expect(within(dialog).queryByRole("group", { name: "The words you are showing" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Show it large" }));
    expect(within(dialog).getByRole("group", { name: "The words you are showing" }).textContent).toBe(WORDS);
    expect(within(dialog).queryByRole("textbox")).toBeNull();
  });

  it("opens on the words when there are some, with line breaks kept", () => {
    renderWithProviders(<Holder start={"Table for two?\nBy the window."} />);
    const stage = screen.getByRole("group", { name: "The words you are showing" });
    expect(stage.textContent).toBe("Table for two?\nBy the window.");
    expect(stage.querySelector(".tm-show__words").style.getPropertyValue("--show-size")).toMatch(/^\d+px$/);
  });

  it("Change the words goes back to the box with the words in it", () => {
    renderWithProviders(<Holder start={WORDS} />);
    fireEvent.click(screen.getByRole("button", { name: "Change the words" }));
    const box = screen.getByRole("textbox", { name: "What do you want to show?" });
    expect(box.value).toBe(WORDS);
    expect(document.activeElement).toBe(box);
    // Enter is a new line; Ctrl with Enter shows
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.queryByRole("group", { name: "The words you are showing" })).toBeNull();
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    expect(screen.getByRole("group", { name: "The words you are showing" })).toBeTruthy();
  });

  it("Bigger and Smaller set a size by hand; Fit the screen goes back", () => {
    renderWithProviders(<Holder start={WORDS} />);
    const size = () => parseInt(document.querySelector(".tm-show__words").style.getPropertyValue("--show-size"), 10);
    const fitted = size(); // no layout in the test: everything "fits", so the largest size
    expect(fitted).toBe(MAX_SIZE);
    // at the largest size Bigger says it is unavailable, stays where the focus can be, and does
    // nothing (R43-W3: a button that goes away under the focus drops it behind the dialog)
    const bigger = screen.getByRole("button", { name: "Bigger" });
    expect(bigger.getAttribute("aria-disabled")).toBe("true");
    expect(bigger.disabled).toBe(false);
    bigger.focus();
    fireEvent.click(bigger);
    expect(size()).toBe(MAX_SIZE);
    expect(document.activeElement).toBe(bigger);
    expect(screen.getByRole("button", { name: "Smaller" }).getAttribute("aria-disabled")).toBe("false");
    expect(screen.queryByRole("button", { name: "Fit the screen" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Smaller" }));
    expect(size()).toBe(stepSize(MAX_SIZE, -1));
    fireEvent.click(screen.getByRole("button", { name: "Smaller" }));
    expect(size()).toBe(stepSize(stepSize(MAX_SIZE, -1), -1));
    fireEvent.click(screen.getByRole("button", { name: "Fit the screen" }));
    expect(size()).toBe(MAX_SIZE);
    expect(screen.queryByRole("button", { name: "Fit the screen" })).toBeNull();
  });

  it("on a small screen the words come first: size, colours and direction wait behind Options", () => {
    const original = window.matchMedia;
    window.matchMedia = (query) => ({ matches: /max-width: 899px/.test(query), media: query, addEventListener() {}, removeEventListener() {} });
    try {
      renderWithProviders(<Holder start={WORDS} />);
      const names = () => within(screen.getByRole("dialog")).getAllByRole("button").map((b) => b.textContent);
      expect(names()).toEqual(["Back", "Change the words", "Options"]);
      const options = screen.getByRole("button", { name: "Options" });
      expect(options.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(options);
      expect(options.getAttribute("aria-expanded")).toBe("true");
      expect(names()).toEqual(["Back", "Change the words", "Options", "Smaller", "Bigger", "Swap colours", "Turn it round"]);
      fireEvent.click(screen.getByRole("button", { name: "Smaller" }));
      fireEvent.click(options);
      // closed again: the size chosen by hand stays
      expect(names()).toEqual(["Back", "Change the words", "Options"]);
      expect(parseInt(document.querySelector(".tm-show__words").style.getPropertyValue("--show-size"), 10)).toBe(stepSize(MAX_SIZE, -1));
      // Tab stays inside with the shorter row too
      const stage = screen.getByRole("group", { name: "The words you are showing" });
      stage.focus();
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Tab" });
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Back" }));
    } finally {
      window.matchMedia = original;
    }
  });

  it("on a large screen every button is there and there is no Options button", () => {
    renderWithProviders(<Holder start={WORDS} />);
    expect(screen.queryByRole("button", { name: "Options" })).toBeNull();
    expect(screen.getByRole("button", { name: "Smaller" })).toBeTruthy();
  });

  it("the close button can say more to a screen reader than it shows", () => {
    renderWithProviders(<ShowText text={WORDS} onTextChange={() => {}} onClose={() => {}} closeLabel="Back" closeMore="to the conversation" />);
    const back = screen.getByRole("button", { name: "Back to the conversation" });
    expect(back.querySelector(".tm-visually-hidden").textContent).toBe(" to the conversation");
  });

  it("pressing Show it large does not take the focus out of the box first", () => {
    renderWithProviders(<Holder />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: WORDS } });
    const pressed = fireEvent.mouseDown(screen.getByRole("button", { name: "Show it large" }));
    expect(pressed).toBe(false); // the default (moving the focus) was prevented
  });

  it("Swap colours and Turn it round say whether they are on; only the colours are remembered", () => {
    const first = renderWithProviders(<Holder start={WORDS} />);
    const swap = screen.getByRole("button", { name: "Swap colours" });
    expect(swap.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(swap);
    expect(swap.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("dialog").className).toContain("tm-show--swapped");
    const turn = screen.getByRole("button", { name: "Turn it round" });
    fireEvent.click(turn);
    expect(turn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("group", { name: "The words you are showing" }).className).toContain("tm-show__stage--turned");
    first.unmount();
    renderWithProviders(<Holder start={WORDS} />);
    expect(screen.getByRole("button", { name: "Swap colours" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Turn it round" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("Back and Escape close it; focus goes back to where it was", () => {
    const onClose = vi.fn();
    const before = document.createElement("button");
    document.body.appendChild(before);
    before.focus();
    const view = renderWithProviders(<Holder start={WORDS} onClose={onClose} />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Back" }));
    expect(document.body.classList.contains("tm-show-open")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(document.activeElement).toBe(before);
    expect(document.body.classList.contains("tm-show-open")).toBe(false);
    before.remove();
  });

  it("keeps Tab inside it", () => {
    renderWithProviders(<Holder start={WORDS} />);
    const dialog = screen.getByRole("dialog");
    const stage = screen.getByRole("group", { name: "The words you are showing" });
    const back = screen.getByRole("button", { name: "Back" });
    stage.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(back);
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(stage);
  });

  it("says a notice in words when it is given one", () => {
    renderWithProviders(<Holder start={WORDS} notice="New captions came in (2). Go back to read them." />);
    expect(screen.getByRole("status").textContent).toBe("New captions came in (2). Go back to read them.");
  });

  it("sends nothing, stores no words and speaks nothing (TM-COMM-007)", () => {
    const sockets = vi.fn();
    vi.stubGlobal("WebSocket", sockets);
    const beacon = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, sendBeacon: beacon });
    renderWithProviders(<Holder />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: WORDS } });
    fireEvent.click(screen.getByRole("button", { name: "Show it large" }));
    fireEvent.click(screen.getByRole("button", { name: "Swap colours" }));
    fireEvent.click(screen.getByRole("button", { name: "Smaller" }));
    fireEvent.click(screen.getByRole("button", { name: "Change the words" }));
    expect(speak).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(sockets).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
    const kept = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(kept).not.toContain("platform");
    expect(Object.keys(localStorage)).toEqual([SHOW_PREFS_KEY]);
  });

  it("asks the screen to stay on while the words are shown, and lets it go after", async () => {
    const release = vi.fn();
    const request = vi.fn(() => Promise.resolve({ release }));
    vi.stubGlobal("navigator", { ...navigator, wakeLock: { request } });
    const view = renderWithProviders(<Holder start={WORDS} />);
    await waitFor(() => expect(request).toHaveBeenCalledWith("screen"));
    await act(async () => {});
    view.unmount();
    expect(release).toHaveBeenCalled();
  });

  it("works where the screen cannot be kept on", () => {
    vi.stubGlobal("navigator", { ...navigator, wakeLock: { request: () => Promise.reject(new Error("not allowed")) } });
    expect(() => renderWithProviders(<Holder start={WORDS} />)).not.toThrow();
    expect(screen.getByRole("group", { name: "The words you are showing" }).textContent).toBe(WORDS);
  });
});

describe("the Show text page (/show)", () => {
  beforeEach(() => localStorage.clear());

  it("is the 404 page while the flag is off", () => {
    renderWithProviders(<ShowTextPage />, { preloadedState: { flags: flagsState({ show_text: false }) } });
    expect(screen.queryByRole("heading", { level: 1, name: "Show text" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("needs no account: a box, a promise in words, and the words large on one press", async () => {
    renderWithProviders(<ShowTextPage />, { preloadedState: { flags: flagsState({ show_text: true }) } });
    expect(screen.getByRole("heading", { level: 1, name: "Show text" })).toBeTruthy();
    expect(screen.getByText(/It stays on this screen: nothing is sent, saved or spoken\./)).toBeTruthy();
    const box = screen.getByRole("textbox", { name: "What do you want to show?" });
    const show = screen.getByRole("button", { name: "Show it large" });
    expect(show.disabled).toBe(true);
    fireEvent.change(box, { target: { value: WORDS } });
    fireEvent.click(show);
    const stage = await screen.findByRole("group", { name: "The words you are showing" });
    expect(stage.textContent).toBe(WORDS);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // the words are still in the page's box
    expect(screen.getByRole("textbox", { name: "What do you want to show?" }).value).toBe(WORDS);
  });

  it("is off by default, has its page chrome, and does not wait for the classic server", () => {
    expect(envDefaults({}).show_text).toBe(false);
    expect(noAuthLayoutPages).toContain("show");
    expect(isRemotePyOptionalPath("/show")).toBe(true);
  });

  it("is in the registry behind its flag, so search and the menus offer it only when it is on", () => {
    const feature = FEATURES.find((f) => f.id === "show-text");
    expect(feature).toMatchObject({ route: "/show", flag: "show_text", destination: "communicate", kind: "feature" });
    expect(feature.description).toMatch(/Nothing is sent, saved or spoken/);
  });
});
