import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import HubPage from "./HubPage";
import PinnedRow from "./PinnedRow";
import { FAVOURITES_KEY, MAX_FAVOURITES, moved, pinned, readFavourites, unpinned } from "./favourites";

vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("../../components/ui/LanguageSelector", () => ({ default: () => <select aria-label="Language" /> }));

const stored = () => JSON.parse(localStorage.getItem(FAVOURITES_KEY) || "[]");

function renderPage(ui, flags = {}, route = "/") {
  return renderWithProviders(ui, { route, preloadedState: { flags: flagsState({ destinations: true, ...flags }) } });
}

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe("favourites list", () => {
  it("keeps only known features, once each, in order", () => {
    localStorage.setItem(FAVOURITES_KEY, JSON.stringify(["translate", "nope", "translate", 7, "explain"]));
    expect(readFavourites()).toEqual(["translate", "explain"]);
    localStorage.setItem(FAVOURITES_KEY, "not json");
    expect(readFavourites()).toEqual([]);
    localStorage.setItem(FAVOURITES_KEY, JSON.stringify({ a: 1 }));
    expect(readFavourites()).toEqual([]);
  });

  it("pins at the end, never twice, never unknown ids, at most the limit", () => {
    expect(pinned([], "translate")).toEqual(["translate"]);
    expect(pinned(["translate"], "translate")).toEqual(["translate"]);
    expect(pinned([], "made-up")).toEqual([]);
    const full = Array.from({ length: MAX_FAVOURITES }, (_, i) => `x${i}`);
    expect(pinned(full, "translate")).toBe(full);
    expect(unpinned(["a", "b"], "a")).toEqual(["b"]);
  });

  it("moves among the pins the person can see, leaving hidden ones in place", () => {
    expect(moved(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
    expect(moved(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(moved(["a", "b", "c"], "c", 1)).toEqual(["a", "b", "c"]);
    // b is hidden (its flag is off): moving c up swaps it with a
    expect(moved(["a", "b", "c"], "c", -1, ["a", "c"])).toEqual(["c", "b", "a"]);
  });
});

describe("hub pages", () => {
  it("list only what this person can open (TM-INV-014)", () => {
    renderPage(<HubPage destination="communicate" />);
    const list = screen.getByRole("list");
    expect(within(list).getByRole("link", { name: /Translate signs and speech/ })).toHaveAttribute("href", "/converter");
    expect(within(list).queryByText("Talk with someone")).toBeNull();
    expect(within(list).queryByText("Understand a letter or form")).toBeNull();
  });

  it("include settings and help with where to find them when the feature is on", () => {
    renderPage(<HubPage destination="communicate" />, { conversation_v2: true });
    expect(screen.getByRole("link", { name: /Talk with someone/ })).toHaveAttribute("href", "/conversation");
    expect(screen.getByText(/use Text size at the top/)).toBeInTheDocument();
    expect(screen.getByText(/TalkMotion does not book interpreters/)).toBeInTheDocument();
  });

  it("pin and unpin with a labelled toggle button", () => {
    renderPage(<HubPage destination="learn" />);
    const pin = screen.getByRole("button", { name: "Pin to Home: My classrooms" });
    expect(pin).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(pin);
    expect(stored()).toEqual(["classrooms"]);
    const unpin = screen.getByRole("button", { name: "Pinned: My classrooms" });
    expect(unpin).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(unpin);
    expect(stored()).toEqual([]);
  });

  it("Me: reorder with buttons, unpin, and unpin everything", () => {
    localStorage.setItem(FAVOURITES_KEY, JSON.stringify(["translate", "classrooms", "find-videos"]));
    renderPage(<HubPage destination="me" />);
    expect(screen.getByRole("button", { name: "Move up: Translate signs and speech" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move down: Find videos" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Move up: Find videos" }));
    expect(stored()).toEqual(["translate", "find-videos", "classrooms"]);
    fireEvent.click(screen.getByRole("button", { name: "Move down: Translate signs and speech" }));
    expect(stored()).toEqual(["find-videos", "translate", "classrooms"]);
    fireEvent.click(screen.getByRole("button", { name: "Unpin: Translate signs and speech" }));
    expect(stored()).toEqual(["find-videos", "classrooms"]);
    fireEvent.click(screen.getByRole("button", { name: "Unpin everything" }));
    expect(stored()).toEqual([]);
    expect(screen.getByText(/Nothing pinned yet/)).toBeInTheDocument();
  });

  it("Me holds the account, language and nothing from other places", () => {
    renderPage(<HubPage destination="me" />);
    expect(screen.getByRole("link", { name: /My account/ })).toHaveAttribute("href", "/profile");
    expect(screen.getByRole("combobox", { name: "Language" })).toBeInTheDocument();
    expect(screen.queryByText("Find videos")).toBeNull();
  });
});

describe("Home's pinned row", () => {
  it("shows nothing while nothing is pinned or the flag is off", () => {
    const { container } = renderPage(<PinnedRow />);
    expect(container).toBeEmptyDOMElement();
    localStorage.setItem(FAVOURITES_KEY, JSON.stringify(["translate"]));
    const off = renderWithProviders(<PinnedRow />, { preloadedState: { flags: flagsState({ destinations: false }) } });
    expect(off.container).toBeEmptyDOMElement();
  });

  it("lists pins in order, one link each, and hides pins this person cannot open", () => {
    localStorage.setItem(FAVOURITES_KEY, JSON.stringify(["find-videos", "conversation", "translate"]));
    renderPage(<PinnedRow />);
    const links = within(screen.getByRole("list")).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(["Find videos", "Translate signs and speech"]);
    expect(screen.getByRole("link", { name: "Change what is pinned" })).toHaveAttribute("href", "/me");
    // the hidden pin is kept for when its feature is turned on
    expect(stored()).toContain("conversation");
  });
});
