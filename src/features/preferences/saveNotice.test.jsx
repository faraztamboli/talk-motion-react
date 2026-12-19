import "../videoSubtitles/testI18n";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";

/**
 * W-6: Save on the accessibility page must not say "saved" when the account did not keep the
 * settings. Reviewer's case: this web on the older API, where the first PUT and the Save are
 * refused with 422, showed a green "Accessibility settings saved." next to "Not saved to your
 * account".
 */

const shown = vi.hoisted(() => []);
vi.mock("../../components/accessibility/notices", () => ({
  notices: {
    success: (text) => shown.push(["success", text]),
    info: (text) => shown.push(["info", text]),
    warning: (text) => shown.push(["warning", text]),
    error: (text) => shown.push(["error", text]),
  },
}));

const http = vi.hoisted(() => ({ token: null, stored: false, apiFetch: vi.fn() }));
vi.mock("../../api/http", () => ({
  apiFetch: (...args) => http.apiFetch(...args),
  getAccessToken: () => http.token,
  hasStoredSession: () => http.stored,
}));

import ThemeProvider from "../../theme/ThemeProvider";
import AccessibilityPage from "./AccessibilityPage";
import { defaultPrefs, withChanges } from "./prefs";
import {
  flush,
  getPreferencesStatus,
  resetPreferencesForTests,
  setAccountUser,
  setPreferencesEnabled,
} from "./store";

const err = (status) => Object.assign(new Error(`HTTP ${status}`), { status });
const jwt = (user) =>
  `${btoa(JSON.stringify({ alg: "none" }))}.${btoa(JSON.stringify({ sub: user, type: "refresh" })).replace(/=+$/, "")}.sig`;

/** server.refuse: error for PUT/PATCH; server.saved: whether the account already has a copy. */
const server = { refuse: null, saved: false, doc: null };
function answer(path, opts = {}) {
  const method = opts.method || "GET";
  if (method === "GET") {
    return Promise.resolve({ preferences: server.doc || defaultPrefs(), updated_at: server.saved ? "2026-12-15T12:00:00.000000+00:00" : null, saved: server.saved });
  }
  if (server.refuse) return Promise.reject(server.refuse);
  server.doc = method === "PUT" ? opts.body : withChanges(server.doc || defaultPrefs(), opts.body.changes);
  server.saved = true;
  return Promise.resolve({ preferences: server.doc, updated_at: "2026-12-15T12:00:01.000000+00:00", saved: true });
}

function signIn(user) {
  http.token = `token-${user}`;
  http.stored = true;
  localStorage.setItem("tm_refresh_token", jwt(user));
  setAccountUser(user);
}

function renderPage() {
  const store = configureStore({ reducer: { flags: () => ({ values: { preferences: true } }) } });
  return render(
    <Provider store={store}>
      <ThemeProvider direction="ltr">
        <MemoryRouter initialEntries={["/me/accessibility"]}>
          <AccessibilityPage />
        </MemoryRouter>
      </ThemeProvider>
    </Provider>
  );
}

const pick = (section, option) =>
  fireEvent.click(within(screen.getByRole("region", { name: section })).getByRole("radio", { name: option }));
const settle = () => vi.waitFor(() => expect(getPreferencesStatus().state).not.toBe("saving"));
/** Every green notice: the only kind that claims the settings were kept. */
const saidSaved = () => shown.filter(([type]) => type === "success");

beforeEach(() => {
  shown.length = 0;
  localStorage.clear();
  http.apiFetch.mockReset();
  http.apiFetch.mockImplementation(answer);
  http.token = null;
  http.stored = false;
  Object.assign(server, { refuse: null, saved: false, doc: null });
  resetPreferencesForTests();
  setPreferencesEnabled(true);
  window.matchMedia = vi.fn((query) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => {
  setAccountUser(null);
  setPreferencesEnabled(false);
  resetPreferencesForTests();
  localStorage.clear();
  ["data-theme", "data-text-scale", "data-line-spacing", "data-motion"].forEach((n) => document.documentElement.removeAttribute(n));
});

async function saveTextSize(option) {
  pick("Text size", option);
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await act(async () => {
    await flush();
  });
  await settle();
}

describe("the Save notice says what happened (W-6)", () => {
  it("older API refuses the first copy (422): no 'saved' notice, the refusal is announced", async () => {
    server.refuse = err(422);
    signIn("ana");
    await settle();
    renderPage();
    await saveTextSize("Large");
    expect(getPreferencesStatus().state).toBe("rejected");
    expect(saidSaved()).toEqual([]);
    expect(shown).toEqual([
      ["error", "Not saved to your account: the server did not accept them. They are kept on this device."],
    ]);
  });

  it("a later change refused (422): no 'saved' notice", async () => {
    signIn("ana");
    await vi.waitFor(() => expect(getPreferencesStatus().state).toBe("saved"));
    server.refuse = err(422);
    renderPage();
    await saveTextSize("Extra large");
    expect(getPreferencesStatus().state).toBe("rejected");
    expect(saidSaved()).toEqual([]);
    expect(shown.map(([type]) => type)).toEqual(["error"]);
  });

  it("no connection: says it is kept here until the connection is back, not 'saved'", async () => {
    signIn("ana");
    await vi.waitFor(() => expect(getPreferencesStatus().state).toBe("saved"));
    server.refuse = err(0);
    renderPage();
    await saveTextSize("Large");
    expect(getPreferencesStatus().state).toBe("offline");
    expect(saidSaved()).toEqual([]);
    expect(shown).toEqual([
      ["warning", "Kept on this device. They will be saved to your account when the connection is back."],
    ]);
  });

  it("the account keeps it: 'saved to your account', only after the server answered", async () => {
    signIn("ana");
    await vi.waitFor(() => expect(getPreferencesStatus().state).toBe("saved"));
    renderPage();
    pick("Text size", "Large");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    // Nothing is announced while the request is still out.
    expect(getPreferencesStatus().state).toBe("saving");
    expect(shown).toEqual([]);
    await act(async () => {
      await flush();
    });
    await settle();
    expect(server.doc.accessibility.text_size).toBe("l");
    expect(shown).toEqual([["success", "Accessibility settings saved to your account."]]);
  });

  it("no account: 'saved on this device'", async () => {
    renderPage();
    await saveTextSize("Large");
    expect(http.apiFetch).not.toHaveBeenCalled();
    expect(shown).toEqual([["success", "Accessibility settings saved on this device."]]);
  });
});
