/**
 * WP3 integrated: start-up, flags, sign-in, the preferences store and the theme together
 * (owner's closure list: account isolation, theme initialisation, slow and failed requests,
 * sign-in, sign-out, account switching, flag changes).
 *
 * Real flags and apiAuth slices, driven the way useApiAuth drives them; the real preferences
 * store and PreferencesSync; the real ThemeProvider. Only the HTTP layer is faked. Every
 * data-theme the page shows is recorded, so a flash or another account's theme shows up.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { defaultPrefs, withChanges } from "./prefs";

const http = vi.hoisted(() => ({ token: null, stored: false, apiFetch: vi.fn() }));
vi.mock("../../api/http", () => ({
  apiFetch: (...args) => http.apiFetch(...args),
  getAccessToken: () => http.token,
  hasStoredSession: () => http.stored,
}));

const { default: PreferencesSync } = await import("./PreferencesSync");
const { default: usePreferences, resetPreferencesForTests } = await import("./store");
const { default: ThemeProvider } = await import("../../theme/ThemeProvider");
const { default: flagsReducer, clearServerFlags, setServerFlags } = await import("../../app/features/flagsSlice");
const apiAuth = await import("../../app/features/apiAuthSlice");

const b64url = (obj) => btoa(JSON.stringify(obj)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const jwtFor = (sub) => `${b64url({ alg: "HS256" })}.${b64url({ sub, type: "refresh" })}.sig`;
const ANA = "0b6f0000-0000-4000-8000-0000000000a1";
const BEN = "0b6f0000-0000-4000-8000-0000000000b2";
const ON = { theme_choice: true, preferences: true };

const docs = {
  [ANA]: withChanges(defaultPrefs(), { "accessibility.theme": "dark", "accessibility.text_size": "xl" }),
  [BEN]: withChanges(defaultPrefs(), { "accessibility.contrast": "high" }),
};
let serverUser = null;
const answer = () => ({ preferences: docs[serverUser], updated_at: "2026-12-16T09:00:00.000001+00:00", saved: true });

function Probe() {
  const [prefs] = usePreferences();
  return <p data-testid="prefs">{`text ${prefs.accessibility.text_size} speak ${prefs.communication.auto_speak_signs}`}</p>;
}

let painted;
let observer;
const record = () => JSON.parse(localStorage.getItem("tm_theme_resolved") || "null");
const theme = () => document.documentElement.dataset.theme;

function start() {
  const store = configureStore({ reducer: { flags: flagsReducer, apiAuth: apiAuth.default } });
  render(
    <Provider store={store}>
      <PreferencesSync />
      <ThemeProvider direction="ltr">
        <Probe />
      </ThemeProvider>
    </Provider>
  );
  return store;
}

function signIn(store, id, flags = ON) {
  serverUser = id;
  http.token = `access-${id}`;
  http.stored = true;
  localStorage.setItem("tm_refresh_token", jwtFor(id));
  act(() => {
    store.dispatch(setServerFlags(flags));
    store.dispatch(apiAuth.apiAuthSucceeded({ id, username: id }));
  });
}

function signOut(store) {
  http.token = null;
  http.stored = false;
  localStorage.removeItem("tm_refresh_token");
  act(() => {
    store.dispatch(clearServerFlags());
    store.dispatch(apiAuth.apiAuthUnavailable());
  });
}

beforeEach(() => {
  localStorage.clear();
  resetPreferencesForTests();
  window.matchMedia = vi.fn((query) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  http.apiFetch.mockReset();
  http.apiFetch.mockImplementation(async () => answer());
  painted = [];
  // Only real changes: writing the same value again is not something anyone sees.
  observer = new MutationObserver((records) => {
    for (const r of records) if (r.oldValue !== theme()) painted.push(theme());
  });
  observer.observe(document.documentElement, { attributes: true, attributeOldValue: true, attributeFilter: ["data-theme"] });
});
afterEach(() => {
  observer.disconnect();
  resetPreferencesForTests();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  for (const a of ["data-text-scale", "data-line-spacing", "data-motion"]) document.documentElement.removeAttribute(a);
});

describe("preferences, theme and sign-in together (WP3)", () => {
  it("keeps Ana's theme from the first paint through a slow sign-in check, then gives Ben his own and never Ana's", async () => {
    // Ana reloads the page while signed in: index.html painted dark for her stored session, and the
    // store kept her account's copy (tm_prefs_account) from her last visit.
    localStorage.setItem("tm_refresh_token", jwtFor(ANA));
    localStorage.setItem("tm_theme_resolved", JSON.stringify({ t: "dark", u: ANA }));
    localStorage.setItem("tm_prefs_account", JSON.stringify({ user: ANA, base: docs[ANA], stamp: null, saved: true, pending: {} }));
    resetPreferencesForTests();
    http.stored = true;
    document.documentElement.dataset.theme = "dark";
    painted = [];

    const store = start();
    expect(store.getState().apiAuth.status).toBe("authenticating");
    expect(theme()).toBe("dark"); // held while /me is slow, not light

    signIn(store, ANA);
    await vi.waitFor(() => expect(screen.getByTestId("prefs")).toHaveTextContent("text xl"));
    expect(theme()).toBe("dark");
    expect(document.documentElement.getAttribute("data-text-scale")).toBe("xl");
    expect(painted).not.toContain("light");
    expect(record()).toEqual({ t: "dark", u: ANA });

    // Ana signs out: the build has no flags on, so the page goes back to the plain light app.
    signOut(store);
    expect(theme()).toBe("light");
    expect(document.documentElement.getAttribute("data-text-scale")).toBeNull();
    expect(screen.getByTestId("prefs")).toHaveTextContent("text m");
    expect(record()).toBeNull();

    // Ben signs in on the same device. (Observer records arrive late: drop the sign-out's first.)
    observer.takeRecords();
    painted = [];
    act(() => store.dispatch(apiAuth.apiAuthStarted()));
    signIn(store, BEN);
    await vi.waitFor(() => expect(theme()).toBe("high-contrast"));
    // Ben has no copy on this device yet: the page changes once, from the signed-out light to his
    // high contrast when his preferences arrive. Ana's dark is never shown to him.
    expect(painted).toEqual(["high-contrast"]);
    expect(screen.getByTestId("prefs")).toHaveTextContent("text m"); // not Ana's XL text
    expect(record()).toEqual({ t: "high-contrast", u: BEN });
  });

  it("never blocks or flips the page when the preferences request hangs, then fails", async () => {
    localStorage.setItem("tm_refresh_token", jwtFor(ANA));
    http.stored = true;
    let fail;
    http.apiFetch.mockImplementation(() => new Promise((_, reject) => (fail = reject)));
    const store = start();
    signIn(store, ANA);
    // The request is still open: the page shows the copy in use (this device's, default) at once.
    expect(screen.getByTestId("prefs")).toHaveTextContent("text m");
    expect(theme()).toBe("light"); // device choice System, device light
    await act(async () => fail(Object.assign(new Error("offline"), { status: 0 })));
    expect(screen.getByTestId("prefs")).toHaveTextContent("text m");
    expect(theme()).toBe("light");
  });

  it("changes nothing about communication when a preference was never chosen, flag on or off", async () => {
    const store = start();
    signIn(store, BEN);
    await vi.waitFor(() => expect(theme()).toBe("high-contrast"));
    // Ben never chose automatic speech: it stays unset (off), not switched on.
    expect(screen.getByTestId("prefs")).toHaveTextContent("speak null");
    act(() => store.dispatch(setServerFlags({ theme_choice: false, preferences: false })));
    expect(theme()).toBe("light");
    expect(document.documentElement.getAttribute("data-text-scale")).toBeNull();
    expect(screen.getByTestId("prefs")).toHaveTextContent("speak null");
  });
});
