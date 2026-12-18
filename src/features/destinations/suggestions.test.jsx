import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import Suggestion from "./Suggestion";
import { SUGGESTIONS, suggestionFor } from "../registry/suggestions";
import { featureById } from "../registry/features";
import { getPreferences, resetPreferencesForTests, setPreference } from "../preferences/store";

vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));

const ON = { destinations: true, conversation_v2: true };
const render = (id, flags = ON) => renderWithProviders(<Suggestion id={id} />, { preloadedState: { flags: flagsState(flags) } });

beforeEach(() => {
  localStorage.clear();
  resetPreferencesForTests();
});
afterEach(() => localStorage.clear());

describe("suggestions at natural moments (WP4-R4)", () => {
  it("each names its moment and points at a registry feature, with an id the API accepts", () => {
    for (const [id, s] of Object.entries(SUGGESTIONS)) {
      expect(id).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/);
      expect(featureById(s.feature), id).not.toBeNull();
      for (const key of ["moment", "title", "text", "link"]) expect(s[key], `${id}.${key}`).toBeTruthy();
    }
  });

  it("is not offered once dismissed, or when its feature cannot be opened (TM-INV-014)", () => {
    expect(suggestionFor("save-phrases", { flags: ON })).toMatchObject({ to: "/conversation/speaking" });
    expect(suggestionFor("save-phrases", { flags: ON, dismissed: ["save-phrases"] })).toBeNull();
    expect(suggestionFor("save-phrases", { flags: { destinations: true } })).toBeNull(); // conversation_v2 off
    expect(suggestionFor("made-up", { flags: ON })).toBeNull();
  });

  it("renders nothing with the destinations flag off", () => {
    const { container } = render("save-phrases", { conversation_v2: true, destinations: false });
    expect(container).toBeEmptyDOMElement();
  });

  it("shows a named tip with its link, and Don't show again stores it, keeps focus and never shows it again", () => {
    const first = render("save-phrases");
    const tip = screen.getByRole("complementary", { name: "Save the phrases you say often" });
    expect(screen.getByRole("link", { name: "Open my saved phrases" })).toHaveAttribute("href", "/conversation/speaking");
    const dismiss = screen.getByRole("button", { name: "Don't show again: Save the phrases you say often" });
    expect(tip).toContainElement(dismiss);
    fireEvent.click(dismiss);
    expect(getPreferences().onboarding.dismissed).toEqual(["save-phrases"]);
    const done = screen.getByRole("status");
    expect(done).toHaveTextContent("will not be shown again");
    expect(document.activeElement).toBe(done);
    first.unmount();
    // The next conversation, or another device that reads the same document: nothing.
    const again = render("save-phrases");
    expect(again.container).toBeEmptyDOMElement();
  });

  it("follows a dismissal made elsewhere (another tab or device) while on screen", () => {
    render("watch-signed-videos");
    expect(screen.getByRole("complementary", { name: "See signs used in real videos" })).toBeInTheDocument();
    act(() => setPreference("onboarding.dismissed", ["watch-signed-videos"]));
    expect(screen.queryByRole("complementary")).toBeNull();
  });
});
