import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import ThemeProvider, { RESOLVED_KEY, THEME_KEY, readingTokens, resolveTheme, useTheme } from "./ThemeProvider";
import { getPreferences, resetPreferencesForTests, setPreference, setPreferencesEnabled } from "../features/preferences/store";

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

describe("themes and reading settings from saved preferences (WP3)", () => {
  const original = window.matchMedia;
  const root = document.documentElement;
  beforeEach(() => {
    mockMedia();
    localStorage.clear();
    resetPreferencesForTests();
    setPreferencesEnabled(true);
  });
  afterEach(() => {
    window.matchMedia = original;
    setPreferencesEnabled(false);
    resetPreferencesForTests();
    localStorage.clear();
    ["data-theme", "data-text-scale", "data-line-spacing", "data-motion"].forEach((n) => root.removeAttribute(n));
  });

  it("start from the old theme choice, so nobody's screen changes when the flag turns on", () => {
    localStorage.setItem(THEME_KEY, "high-contrast");
    resetPreferencesForTests();
    setPreferencesEnabled(true);
    renderTheme({ theme_choice: true, preferences: true });
    expect(root.dataset.theme).toBe("high-contrast");
    expect(getPreferences().accessibility).toMatchObject({ contrast: "high" });
  });

  it("save a choice in the preferences, not the old key", () => {
    renderTheme({ theme_choice: true, preferences: true });
    act(() => screen.getByRole("button", { name: "contrast" }).click());
    expect(getPreferences().accessibility.contrast).toBe("high");
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(root.dataset.theme).toBe("high-contrast");
  });

  it("put text size, line spacing and motion on the page, and leave the defaults off it", () => {
    renderTheme({ preferences: true });
    expect(root.hasAttribute("data-text-scale")).toBe(false);
    act(() => {
      setPreference("accessibility.text_size", "xl");
      setPreference("accessibility.line_spacing", "loose");
      setPreference("accessibility.reduced_motion", "on");
    });
    expect(root.getAttribute("data-text-scale")).toBe("xl");
    expect(root.getAttribute("data-line-spacing")).toBe("loose");
    expect(root.getAttribute("data-motion")).toBe("on");
    act(() => setPreference("accessibility.text_size", "m"));
    expect(root.hasAttribute("data-text-scale")).toBe(false);
  });

  it("never rebuild the app when a reading setting changes (an unsaved preview would be lost)", () => {
    let mounts = 0;
    function Child() {
      React.useEffect(() => {
        mounts += 1;
      }, []);
      return null;
    }
    render(
      <Provider store={storeWith({ preferences: true })}>
        <ThemeProvider direction="ltr">
          <Child />
        </ThemeProvider>
      </Provider>
    );
    act(() => setPreference("accessibility.text_size", "xl"));
    act(() => setPreference("accessibility.text_size", "m"));
    expect(mounts).toBe(1);
  });

  it("leave the page alone without the flag, whatever is saved", () => {
    setPreference("accessibility.text_size", "xl");
    setPreferencesEnabled(false);
    renderTheme({ preferences: false });
    expect(root.hasAttribute("data-text-scale")).toBe(false);
  });

  it("give antd the reading sizes only when they differ from the defaults", () => {
    expect(readingTokens({ text_size: "m", line_spacing: "normal", reduced_motion: "system" })).toEqual({});
    expect(readingTokens({ text_size: "xl", line_spacing: "normal", reduced_motion: "on" })).toEqual({ fontSize: 18, motion: false });
  });
});
