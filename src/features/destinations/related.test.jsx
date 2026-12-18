import React from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import RelatedActions from "./RelatedActions";
import { RELATED, relatedActions } from "../registry/related";
import { featureById } from "../registry/features";

vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));

const ALL_ON = { destinations: true, preferences: true, conversation_v2: true };
const ACCESSIBILITY_PAGE = readFileSync(join(__dirname, "../preferences/AccessibilityPage.jsx"), "utf8");

describe("related actions (WP4-R3)", () => {
  it("every action is a registry feature, and a deep link stays inside that feature", () => {
    for (const [screenName, entries] of Object.entries(RELATED)) {
      expect(entries.length, screenName).toBeGreaterThan(0);
      for (const entry of entries) {
        const feature = featureById(entry.feature);
        expect(feature, `${screenName}: ${entry.feature}`).not.toBeNull();
        if (entry.to) {
          const [path, anchor] = entry.to.split("#");
          expect(path, entry.to).toBe(feature.route);
          expect(entry.label, entry.to).toBeTruthy();
          // The section exists on the page it opens.
          if (anchor) expect(ACCESSIBILITY_PAGE, entry.to).toContain(`settingProps("${anchor}"`);
        }
      }
    }
  });

  it("offers only what this person can open (TM-INV-014)", () => {
    const labels = (flags) => relatedActions("video", flags).map((a) => a.label);
    expect(labels(ALL_ON)).toEqual(["Caption size", "Signer window", "Make a captioned video", "Learn signs at home"]);
    expect(labels({ destinations: true })).toEqual(["Make a captioned video"]);
    expect(relatedActions("nope", ALL_ON)).toEqual([]);
  });

  it("renders nothing with the destinations flag off, so the screens are unchanged", () => {
    const { container } = renderWithProviders(<RelatedActions screen="video" />, {
      preloadedState: { flags: flagsState({ ...ALL_ON, destinations: false }) },
    });
    expect(container).toBeEmptyDOMElement();
  });

  it("is a named list of links with the flag on", () => {
    renderWithProviders(<RelatedActions screen="course" />, { preloadedState: { flags: flagsState(ALL_ON) } });
    const nav = screen.getByRole("navigation", { name: "Related" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Caption size", "/me/accessibility#caption-size"],
      ["Signer window", "/me/accessibility#signer-visible"],
      ["Find videos", "/video-subtitles/library"],
    ]);
  });
});
