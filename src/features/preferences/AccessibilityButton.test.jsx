import "../videoSubtitles/testI18n";
import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AccessibilityButton from "./AccessibilityButton";

describe("Accessibility button in the header (WP3)", () => {
  it("opens the settings in one press, with its name in words on a computer", () => {
    render(
      <MemoryRouter>
        <AccessibilityButton />
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: "Accessibility" });
    expect(link).toHaveAttribute("href", "/me/accessibility");
  });

  it("is a named icon on a phone", () => {
    render(
      <MemoryRouter>
        <AccessibilityButton compact />
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: "Accessibility settings" });
    expect(link).toHaveAttribute("href", "/me/accessibility");
    expect(link).toHaveClass("tm-launcher-btn--compact");
  });
});
