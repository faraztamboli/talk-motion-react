import "../videoSubtitles/testI18n";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";

const shown = vi.hoisted(() => []);
vi.mock("../../components/accessibility/notices", () => ({
  notices: {
    success: (text) => shown.push(text),
    warning: (text) => shown.push(text),
    error: (text) => shown.push(text),
  },
}));

import ThemeProvider from "../../theme/ThemeProvider";
import AccessibilityPage from "./AccessibilityPage";
import {
  getPreferences,
  getSavedPreferences,
  resetPreferencesForTests,
  setPreference,
  setPreferencesEnabled,
} from "./store";

function renderPage({ flags = { preferences: true }, at = "/me/accessibility" } = {}) {
  const store = configureStore({ reducer: { flags: () => ({ values: flags }) } });
  return render(
    <Provider store={store}>
      <ThemeProvider direction="ltr">
        <MemoryRouter initialEntries={[at]}>
          <AccessibilityPage />
        </MemoryRouter>
      </ThemeProvider>
    </Provider>
  );
}

const setting = (name) => screen.getByRole("region", { name });
const pick = (section, option) => fireEvent.click(within(setting(section)).getByRole("radio", { name: option }));

beforeEach(() => {
  shown.length = 0;
  localStorage.clear();
  resetPreferencesForTests();
  setPreferencesEnabled(true);
  window.matchMedia = vi.fn((query) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => {
  setPreferencesEnabled(false);
  resetPreferencesForTests();
  localStorage.clear();
  ["data-theme", "data-text-scale", "data-line-spacing", "data-motion"].forEach((n) => document.documentElement.removeAttribute(n));
});

describe("Accessibility settings page", () => {
  it("previews a change across the app, and keeps it only on Save", () => {
    renderPage();
    pick("Text size", "Large");
    // Previewed everywhere: the whole page's text grows at once.
    expect(getPreferences().accessibility.text_size).toBe("l");
    expect(document.documentElement.getAttribute("data-text-scale")).toBe("l");
    // ...but not kept yet.
    expect(getSavedPreferences().accessibility.text_size).toBe("m");
    expect(screen.getByText(/1 change is showing as a preview/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(getSavedPreferences().accessibility.text_size).toBe("l");
    expect(screen.getByText(/no unsaved changes/i)).toBeInTheDocument();
    // No account here: the notice says where it was kept (W-6).
    expect(shown).toEqual(["Accessibility settings saved on this device."]);
  });

  it("puts everything back on Discard, and when the person leaves without saving", () => {
    const { unmount } = renderPage();
    pick("Caption size", "Extra large");
    expect(getPreferences().accessibility.caption_size).toBe("xl");
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(getPreferences().accessibility.caption_size).toBeNull();

    pick("Line spacing", "Widest");
    expect(getPreferences().accessibility.line_spacing).toBe("loose");
    unmount();
    expect(getPreferences().accessibility.line_spacing).toBe("normal");
    expect(getSavedPreferences().accessibility.line_spacing).toBe("normal");
  });

  it("sets caption size apart from text size", () => {
    renderPage();
    pick("Caption size", "Extra large");
    pick("Text size", "Small");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(getSavedPreferences().accessibility).toMatchObject({ caption_size: "xl", text_size: "s" });
  });

  it("resets one setting to its default without touching the others", () => {
    setPreference("accessibility.caption_size", "xl");
    setPreference("accessibility.text_size", "l");
    renderPage();
    expect(within(setting("Line spacing")).getByRole("button", { name: /reset line spacing/i })).toBeDisabled();
    fireEvent.click(within(setting("Caption size")).getByRole("button", { name: /reset caption size/i }));
    expect(getPreferences().accessibility).toMatchObject({ caption_size: null, text_size: "l" });
    expect(getSavedPreferences().accessibility.caption_size).toBe("xl"); // still only a preview
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(getSavedPreferences().accessibility).toMatchObject({ caption_size: null, text_size: "l" });
  });

  it("resets the whole page, also only on Save", () => {
    setPreference("accessibility.text_size", "xl");
    setPreference("accessibility.vibration", true);
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /reset all accessibility settings/i }));
    expect(getPreferences().accessibility).toMatchObject({ text_size: "m", vibration: false });
    expect(getSavedPreferences().accessibility.text_size).toBe("xl");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(getSavedPreferences().accessibility).toMatchObject({ text_size: "m", vibration: false });
  });

  it("opens the section a link points at", () => {
    renderPage({ at: "/me/accessibility#caption-size" });
    expect(document.activeElement).toBe(setting("Caption size"));
  });

  it("offers colours and contrast only while screen colours are released", () => {
    renderPage();
    expect(screen.queryByRole("region", { name: "Contrast" })).not.toBeInTheDocument();
  });

  it("previews high contrast and keeps it apart from the light or dark choice", () => {
    renderPage({ flags: { preferences: true, theme_choice: true } });
    pick("Screen colours", "Dark");
    pick("Contrast", "High");
    expect(document.documentElement.dataset.theme).toBe("high-contrast");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(getSavedPreferences().accessibility).toMatchObject({ theme: "dark", contrast: "high" });
    act(() => setPreference("accessibility.contrast", "standard"));
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("places the signer with buttons, never only by dragging", () => {
    renderPage();
    const corner = setting("Signer's corner");
    expect(within(corner).getAllByRole("radio")).toHaveLength(4);
    pick("Signer's corner", "Top left");
    expect(getPreferences().accessibility.signer_window.corner).toBe("tl");
  });

  it("says where the settings are kept", () => {
    renderPage();
    expect(screen.getByRole("status")).toHaveTextContent(/kept on this device/i);
  });
});

describe("the saved line says what happened (R-3)", () => {
  it("a refused save is never called saved", async () => {
    const { statusText } = await import("./AccessibilityPage");
    const t = (key, fallback) => fallback;
    expect(statusText({ account: true, state: "saved" }, t)).toMatch(/^Saved to your account/);
    expect(statusText({ account: true, state: "rejected" }, t)).toBe(
      "Not saved to your account: the server did not accept them. They are kept on this device."
    );
  });
});
