import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import ThemeProvider, { RESOLVED_KEY, THEME_KEY, resolveTheme, useTheme } from "./ThemeProvider";

function storeWith(flags) {
  return configureStore({ reducer: { flags: () => ({ values: flags }) } });
}

function mockMedia(matches = {}) {
  window.matchMedia = vi.fn((query) => ({
    matches: Boolean(matches[query]),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

function Probe() {
  const { choice, theme, available, setChoice } = useTheme();
  return (
    <div>
      <span data-testid="state">{`${choice}|${theme}|${available}`}</span>
      <button type="button" onClick={() => setChoice("high-contrast")}>
        contrast
      </button>
    </div>
  );
}

function renderTheme(flags) {
  return render(
    <Provider store={storeWith(flags)}>
      <ThemeProvider direction="ltr">
        <Probe />
      </ThemeProvider>
    </Provider>
  );
}

describe("themes", () => {
  const original = window.matchMedia;
  beforeEach(() => mockMedia());
  afterEach(() => {
    window.matchMedia = original;
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it("resolve a choice, the device setting, or light while themes are not released", () => {
    expect(resolveTheme("dark", false)).toBe("light");
    expect(resolveTheme("dark", true)).toBe("dark");
    expect(resolveTheme("system", true, () => "high-contrast")).toBe("high-contrast");
    expect(resolveTheme("nonsense", true, () => "light")).toBe("light");
  });

  it("keep everyone on light until the theme_choice flag is on, whatever was chosen (no unreadable pages)", () => {
    localStorage.setItem(THEME_KEY, "dark");
    mockMedia({ "(prefers-color-scheme: dark)": true });
    renderTheme({ theme_choice: false });
    expect(screen.getByTestId("state")).toHaveTextContent("dark|light|false");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem(RESOLVED_KEY)).toBeNull(); // nothing for the first-paint script to restore
    expect(document.getElementById("tm-theme-tokens")).not.toBeNull();
  });

  it("follow the device when the person chose System", () => {
    mockMedia({ "(prefers-color-scheme: dark)": true });
    renderTheme({ theme_choice: true });
    expect(screen.getByTestId("state")).toHaveTextContent("system|dark|true");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem(RESOLVED_KEY)).toBe("dark");
  });

  it("prefer high contrast over dark when the device asks for more contrast", () => {
    mockMedia({ "(prefers-color-scheme: dark)": true, "(prefers-contrast: more)": true });
    renderTheme({ theme_choice: true });
    expect(document.documentElement.dataset.theme).toBe("high-contrast");
  });

  it("remember an explicit choice for the next visit", () => {
    renderTheme({ theme_choice: true });
    act(() => screen.getByRole("button", { name: "contrast" }).click());
    expect(localStorage.getItem(THEME_KEY)).toBe("high-contrast");
    expect(localStorage.getItem(RESOLVED_KEY)).toBe("high-contrast");
    expect(document.documentElement.dataset.theme).toBe("high-contrast");
  });
});
