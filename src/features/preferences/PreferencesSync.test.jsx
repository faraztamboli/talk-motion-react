import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { defaultPrefs, withChanges } from "./prefs";

/**
 * PreferencesSync follows sign-in and the flag (Deaf-first WP3). A preferences outage never holds
 * a screen back: what is on screen comes from the copy in use, synchronously.
 */

const http = vi.hoisted(() => ({ token: null, stored: false, apiFetch: vi.fn() }));
vi.mock("../../api/http", () => ({
  apiFetch: (...args) => http.apiFetch(...args),
  getAccessToken: () => http.token,
  hasStoredSession: () => http.stored,
}));

const { default: PreferencesSync } = await import("./PreferencesSync");
const { default: usePreferences, getPreferencesStatus, resetPreferencesForTests, setPreference } = await import("./store");
const { getNoticePolicy, setNoticePolicy } = await import("../../components/accessibility/notices");

const docs = {
  ana: withChanges(defaultPrefs(), { "accessibility.text_size": "xl", "accessibility.notices": "until_closed" }),
  ben: withChanges(defaultPrefs(), { "accessibility.caption_size": "s" }),
};
const answer = (user) => ({ preferences: docs[user], updated_at: "2026-12-15T12:00:00.000001+00:00", saved: true });

function makeStore(flags, apiAuth) {
  const initial = { flags: { values: flags }, apiAuth };
  return configureStore({
    reducer: (state = initial, action) => (action.type === "set" ? { ...state, ...action.payload } : state),
  });
}

/** A screen that needs the preferences (as Conversation Mode does) and must always render. */
function Screen() {
  const [prefs] = usePreferences();
  return <p data-testid="screen">{`text ${prefs.accessibility.text_size} captions ${prefs.accessibility.caption_size}`}</p>;
}

function mount(store) {
  return render(
    <Provider store={store}>
      <PreferencesSync />
      <Screen />
    </Provider>
  );
}

beforeEach(() => {
  localStorage.clear();
  resetPreferencesForTests();
  http.token = null;
  http.stored = false;
  http.apiFetch.mockReset();
});
afterEach(() => {
  setNoticePolicy({ keep: false, untilClosed: false });
  resetPreferencesForTests();
  localStorage.clear();
});

describe("PreferencesSync", () => {
  it("shows each account its own preferences, and never the one before", async () => {
    let user = "ana";
    http.apiFetch.mockImplementation(async () => answer(user));
    http.token = "t";
    http.stored = true;
    const store = makeStore({ preferences: true }, { status: "authenticated", user: { id: "ana" } });
    mount(store);
    await vi.waitFor(() => expect(screen.getByTestId("screen")).toHaveTextContent("text xl captions null"));
    expect(getNoticePolicy()).toEqual({ keep: true, untilClosed: true });

    // Ana signs out and Ben signs in on the same device.
    act(() => store.dispatch({ type: "set", payload: { apiAuth: { status: "unavailable", user: null } } }));
    expect(screen.getByTestId("screen")).toHaveTextContent("text m captions null");
    user = "ben";
    act(() => store.dispatch({ type: "set", payload: { apiAuth: { status: "authenticated", user: { id: "ben" } } } }));
    expect(screen.getByTestId("screen")).not.toHaveTextContent("text xl");
    await vi.waitFor(() => expect(screen.getByTestId("screen")).toHaveTextContent("text m captions s"));
    expect(localStorage.getItem("tm_prefs_account")).not.toContain('"ana"');
  });

  it("keeps the screen working from the copy kept on this device when the preferences service is down", async () => {
    // Ana used this device before; the preferences service now fails every request.
    localStorage.setItem(
      "tm_prefs_account",
      JSON.stringify({ user: "ana", base: docs.ana, stamp: "2026-12-15T12:00:00.000001+00:00", saved: true, pending: {} })
    );
    http.apiFetch.mockRejectedValue(Object.assign(new Error("Service Unavailable"), { status: 503 }));
    http.token = "t";
    http.stored = true;
    // Her sign-in is the one stored (the copy is used only for the account the refresh token names).
    localStorage.setItem("tm_refresh_token", `${btoa("{}")}.${btoa(JSON.stringify({ sub: "ana" })).replace(/=+$/, "")}.sig`);
    const store = makeStore({ preferences: true }, { status: "authenticating", user: null });
    mount(store);
    // While sign-in is checked: her settings already, not a flash of the defaults.
    expect(screen.getByTestId("screen")).toHaveTextContent("text xl");
    act(() => store.dispatch({ type: "set", payload: { apiAuth: { status: "authenticated", user: { id: "ana" } } } }));
    await vi.waitFor(() => expect(getPreferencesStatus().state).toBe("offline"));
    expect(screen.getByTestId("screen")).toHaveTextContent("text xl");
    // A change still applies at once and waits to be sent.
    act(() => setPreference("accessibility.caption_size", "l"));
    expect(screen.getByTestId("screen")).toHaveTextContent("captions l");
    expect(getPreferencesStatus().pending).toBe(1);
  });

  it("leaves everything as before while the flag is off", () => {
    http.token = "t";
    http.stored = true;
    const store = makeStore({ preferences: false }, { status: "authenticated", user: { id: "ana" } });
    mount(store);
    expect(http.apiFetch).not.toHaveBeenCalled();
    expect(getNoticePolicy()).toEqual({ keep: false, untilClosed: false });
  });
});
