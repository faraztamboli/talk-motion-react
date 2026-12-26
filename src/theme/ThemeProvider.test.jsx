import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { theme as antdTheme } from "antd";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import ThemeProvider, { RESOLVED_KEY, THEME_KEY, readingTokens, resolveTheme, useTheme } from "./ThemeProvider";
import { getPreferences, resetPreferencesForTests, setPreference, setPreferencesEnabled } from "../features/preferences/store";
import flagsReducer, { clearServerFlags, setLastKnownFlags, setServerFlags } from "../app/features/flagsSlice";
import apiAuthReducer, {
  apiAuthFailed,
  apiAuthStarted,
  apiAuthSucceeded,
  apiAuthUnavailable,
} from "../app/features/apiAuthSlice";

const b64url = (obj) => btoa(JSON.stringify(obj)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const jwtFor = (sub) => `${b64url({ alg: "HS256" })}.${b64url({ sub, type: "refresh" })}.sig`;
const ALICE = "6f1f7d3c-0000-4000-8000-00000000a11c";
const BOB = "6f1f7d3c-0000-4000-8000-000000000b0b";
const saved = () => JSON.parse(localStorage.getItem(RESOLVED_KEY) || "null");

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
      <button type="button" onClick={() => setChoice("system")}>
        reset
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
  });

  it("follow the device when the person chose System", () => {
    mockMedia({ "(prefers-color-scheme: dark)": true });
    renderTheme({ theme_choice: true });
    expect(screen.getByTestId("state")).toHaveTextContent("system|dark|true");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(saved()).toEqual({ t: "dark", u: null });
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
    expect(saved()).toEqual({ t: "high-contrast", u: null });
    expect(document.documentElement.dataset.theme).toBe("high-contrast");
  });
});

/**
 * Start-up and sessions (finding P1-2): the real flags and apiAuth slices, driven the way
 * useApiAuth drives them. Every data-theme the page gets is recorded, so a flash shows up as a
 * "light" between two "dark"s.
 */
describe("themes while signing in and out", () => {
  const original = window.matchMedia;
  let painted;
  let observer;

  beforeEach(() => {
    mockMedia();
    painted = [];
    observer = new MutationObserver(() => painted.push(document.documentElement.dataset.theme));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  });
  afterEach(() => {
    observer.disconnect();
    window.matchMedia = original;
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  // What index.html does before the app starts.
  const firstPaint = (theme) => (document.documentElement.dataset.theme = theme);
  const realStore = () => configureStore({ reducer: { flags: flagsReducer, apiAuth: apiAuthReducer } });

  let mounts = 0;
  function Counter() {
    React.useEffect(() => {
      mounts += 1;
    }, []);
    return <Probe />;
  }

  function start(store) {
    mounts = 0;
    render(
      <Provider store={store}>
        <ThemeProvider direction="ltr">
          <Counter />
        </ThemeProvider>
      </Provider>
    );
    return store;
  }

  const signedIn = (store, id, flags) => {
    act(() => {
      store.dispatch(setServerFlags(flags));
      store.dispatch(apiAuthSucceeded({ id, username: id }));
    });
  };

  function aliceDarkOnThisDevice() {
    localStorage.setItem("tm_refresh_token", jwtFor(ALICE));
    localStorage.setItem(THEME_KEY, "dark");
    localStorage.setItem(RESOLVED_KEY, JSON.stringify({ t: "dark", u: ALICE }));
    firstPaint("dark");
    painted = [];
  }

  it("keep the first-paint theme while a slow sign-in check runs: no dark, light, dark", () => {
    aliceDarkOnThisDevice();
    const store = start(realStore());
    expect(store.getState().apiAuth.status).toBe("authenticating");
    expect(screen.getByTestId("state")).toHaveTextContent("dark|dark|false");
    expect(saved()).toEqual({ t: "dark", u: ALICE }); // not overwritten before the flags are known
    signedIn(store, ALICE, { theme_choice: true });
    expect(screen.getByTestId("state")).toHaveTextContent("dark|dark|true");
    expect(painted.every((t) => t === "dark")).toBe(true);
    expect(saved()).toEqual({ t: "dark", u: ALICE });
  });

  it("keep the theme when the API cannot be reached (failed), and do not rewrite the record", () => {
    aliceDarkOnThisDevice();
    const store = start(realStore());
    act(() => store.dispatch(apiAuthFailed("offline")));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(painted).not.toContain("light");
    expect(saved()).toEqual({ t: "dark", u: ALICE });
  });

  // Deaf-first WP15: no connection, and the flags are the ones the server last gave this account.
  it("with no connection and this account's last flags on the device, they decide the theme; the record is left alone", () => {
    localStorage.setItem("tm_refresh_token", jwtFor(ALICE));
    localStorage.setItem(THEME_KEY, "dark");
    firstPaint("light"); // nothing was recorded for the first paint
    painted = [];
    const store = start(realStore());
    act(() => store.dispatch(apiAuthFailed("offline")));
    expect(document.documentElement.dataset.theme).toBe("light"); // flags unknown: as painted
    act(() => store.dispatch(setLastKnownFlags({ theme_choice: true, offline_mode: true })));
    expect(screen.getByTestId("state")).toHaveTextContent("dark|dark|true");
    expect(saved()).toBeNull(); // only the server's own answer is recorded for the next first paint
    // and without theme_choice among them it stays light, whatever was chosen
    act(() => store.dispatch(setLastKnownFlags({ offline_mode: true })));
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("go to light when the stored session turns out to be expired (401): the record is removed", () => {
    aliceDarkOnThisDevice();
    const store = start(realStore());
    act(() => {
      localStorage.removeItem("tm_refresh_token");
      store.dispatch(clearServerFlags());
      store.dispatch(apiAuthUnavailable());
    });
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(saved()).toBeNull();
  });

  it("go to light on sign-out when the build has the flag off", () => {
    aliceDarkOnThisDevice();
    const store = start(realStore());
    signedIn(store, ALICE, { theme_choice: true });
    act(() => {
      localStorage.removeItem("tm_refresh_token");
      store.dispatch(clearServerFlags());
      store.dispatch(apiAuthUnavailable());
    });
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(saved()).toBeNull();
  });

  it("never paint one account's theme for another account signing in on the same device", () => {
    localStorage.setItem(RESOLVED_KEY, JSON.stringify({ t: "dark", u: ALICE }));
    localStorage.setItem("tm_refresh_token", jwtFor(BOB));
    firstPaint("light"); // index.html: the record is Alice's, the session is Bob's
    painted = [];
    const store = start(realStore());
    expect(document.documentElement.dataset.theme).toBe("light");
    signedIn(store, BOB, { theme_choice: false });
    expect(painted).not.toContain("dark");
    expect(saved()).toBeNull(); // Bob has no themes: Alice's record is gone
  });

  it("switch accounts in one visit: the record follows the account now signed in", () => {
    localStorage.setItem("tm_refresh_token", jwtFor(ALICE));
    localStorage.setItem(THEME_KEY, "high-contrast");
    const store = start(realStore());
    signedIn(store, ALICE, { theme_choice: true });
    expect(saved()).toEqual({ t: "high-contrast", u: ALICE });
    act(() => {
      localStorage.removeItem("tm_refresh_token");
      store.dispatch(clearServerFlags());
      store.dispatch(apiAuthUnavailable());
    });
    expect(document.documentElement.dataset.theme).toBe("light");
    act(() => {
      localStorage.setItem("tm_refresh_token", jwtFor(BOB));
      store.dispatch(apiAuthStarted());
    });
    expect(document.documentElement.dataset.theme).toBe("light"); // held, not Alice's
    signedIn(store, BOB, { theme_choice: true });
    expect(saved()).toEqual({ t: "high-contrast", u: BOB }); // the device's choice, now recorded for Bob
  });

  it("go back to the device's theme after a reset to System, and record that for the next visit", () => {
    mockMedia({ "(prefers-color-scheme: dark)": true });
    localStorage.setItem("tm_refresh_token", jwtFor(ALICE));
    localStorage.setItem(THEME_KEY, "high-contrast");
    const store = start(realStore());
    signedIn(store, ALICE, { theme_choice: true });
    expect(document.documentElement.dataset.theme).toBe("high-contrast");
    act(() => screen.getByRole("button", { name: "reset" }).click());
    expect(localStorage.getItem(THEME_KEY)).toBe("system");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(saved()).toEqual({ t: "dark", u: ALICE });
  });

  it("never remount the app when the flags arrive (antd always has a theme object)", () => {
    aliceDarkOnThisDevice();
    const store = start(realStore());
    signedIn(store, ALICE, { theme_choice: true });
    act(() => store.dispatch(clearServerFlags()));
    act(() => store.dispatch(setServerFlags({ theme_choice: false })));
    expect(mounts).toBe(1);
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
    expect(readingTokens({ text_size: "xl", line_spacing: "normal", reduced_motion: "on" })).toEqual({ fontSize: 18, controlHeight: 41, motion: false });
  });
});

describe("antd text follows the page's text size (WP3, review: antd ignored the browser font size)", () => {
  it("scales antd's 14 px base with the root font size, which holds the setting and the browser size", () => {
    // Browser at 16 px, text size Large (x1.15): root 18.4 px -> antd 16 px.
    expect(readingTokens({ text_size: "l" }, 18.4).fontSize).toBe(16);
    // Browser set to 24 px, text size Medium: root 24 px -> antd 21 px.
    expect(readingTokens({ text_size: "m" }, 24).fontSize).toBe(21);
    // Browser at 32 px and text size Extra large (x1.3): root 41.6 px -> antd 36 px.
    expect(readingTokens({ text_size: "xl" }, 41.6).fontSize).toBe(36);
    // Default everything: no token change.
    expect(readingTokens({ text_size: "m" }, 16)).toEqual({});
    // Root size unknown (tests): the fixed sizes.
    expect(readingTokens({ text_size: "xl" }).fontSize).toBe(18);
  });

  it("without the preferences flag follows the browser's font size alone (T-1)", () => {
    // Chrome Settings > Appearance > Font size "Very large" (24 px): antd 21 px, controls 48 px.
    expect(readingTokens({}, 24)).toEqual({ fontSize: 21, controlHeight: 48 });
    // Browser default: antd exactly as it was.
    expect(readingTokens({}, 16)).toEqual({});
    // Small text never makes a control smaller than antd's 32 px.
    expect(readingTokens({ text_size: "s" }, 14.4)).toEqual({ fontSize: 13, controlHeight: 32 });
  });

  it("gives antd the browser's font size when the preferences flag is off", () => {
    const real = window.getComputedStyle;
    const spy = vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) =>
      el === document.documentElement ? { fontSize: "24px", getPropertyValue: () => "" } : real(el, pseudo)
    );
    function TokenProbe() {
      const { token } = antdTheme.useToken();
      return <span data-testid="token">{`${token.fontSize}|${token.controlHeight}`}</span>;
    }
    try {
      setPreferencesEnabled(false);
      render(
        <Provider store={storeWith({ preferences: false })}>
          <ThemeProvider direction="ltr">
            <TokenProbe />
          </ThemeProvider>
        </Provider>
      );
      expect(document.documentElement.hasAttribute("data-text-scale")).toBe(false);
      expect(screen.getByTestId("token")).toHaveTextContent("21|48");
    } finally {
      spy.mockRestore();
    }
  });
});
