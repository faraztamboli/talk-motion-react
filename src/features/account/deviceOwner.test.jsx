/**
 * R-1 (reviewer, 2026-12-18, P1 to turn on): one person's "Used recently" list and conversation
 * setup must not carry over to the next person on a shared device, whether the first person
 * signed out through the menu or the next person simply signed in.
 * R-7 (P3): with `destinations` off, starting a conversation writes no device key.
 */
import React from "react";
import { act, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flagsState, makeStore, renderWithProviders } from "../../test/renderWithProviders";
import { resetPreferencesForTests } from "../preferences/store";
import { LAST_SETUP_KEY, readLastSetup, saveLastSetup } from "../conversation/setup";
import { RECENT_KEY, readRecent, recordVisit } from "../home/recent";
import { handleLogout } from "../../data/userMenuList";
import useApiAuth from "../../hooks/useApiAuth";
import HomePage from "../home/HomePage";
import ConversationStart from "../conversation/pages/ConversationStart";

const m = vi.hoisted(() => ({ me: null, create: vi.fn() }));
vi.mock("../../api/auth", () => ({
  apiLogin: () => Promise.resolve(),
  apiLogout: () => {},
  fetchMe: () => Promise.resolve(m.me),
}));
vi.mock("../../api/rpc", () => ({ rpc: () => Promise.resolve(), sessionToken: () => null }));
vi.mock("../conversation/api", () => ({ createConversation: (body) => m.create(body) }));
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("../../hooks/useProfile", () => ({ default: () => ({ getUserProfile: () => Promise.resolve({ first: "Sam" }) }) }));
vi.mock("../../components/ui/NotificationsPanel", () => ({ default: () => null }));
vi.mock("../teach/ClassroomsPage", () => ({ WaitingBanner: () => null }));
vi.mock("../home/GettingStarted", () => ({ default: () => null, markTried: () => {} }));
vi.mock("../home/HomePictures", () => ({
  ContinueBanner: () => null,
  OpenClassesForNewcomers: () => null,
  YourClassrooms: () => null,
  YourCourses: () => null,
  YourVideos: () => null,
}));

const ON = { destinations: true, conversation_v2: true };
const me = (id, username) => ({ id, username, email: `${username}@example.test`, display_name: username, orgs: [], flags: {} });

async function apiSignIn(store, account) {
  m.me = account;
  const wrapper = ({ children }) => <Provider store={store}>{children}</Provider>;
  const { result } = renderHook(() => useApiAuth(), { wrapper });
  await act(async () => {
    await result.current.loginApi(account.username, "password");
  });
}

/** What A leaves behind: pages opened and a two-phone conversation setup. */
function aUsesTheDevice() {
  ["/learn", "/video-subtitles/library", "/conversation/history"].forEach((p) => recordVisit(p));
  saveLastSetup({ role: "primary", mode: "two_device", plainLanguage: true, location: null });
  expect(readRecent().length).toBeGreaterThan(0);
}

function renderHome() {
  return renderWithProviders(
    <Routes>
      <Route path="/dashboard" element={<HomePage />} />
    </Routes>,
    {
      route: "/dashboard",
      preloadedState: { flags: flagsState(ON), apiAuth: { status: "authenticated", user: { id: "b-id", username: "bilal", orgs: [] }, error: null } },
    }
  );
}

let realLocation;
beforeEach(() => {
  localStorage.clear();
  resetPreferencesForTests();
  m.create.mockReset();
  m.create.mockResolvedValue({ id: "c1" });
  realLocation = window.location;
  Object.defineProperty(window, "location", { configurable: true, value: { href: "/dashboard" } });
});
afterEach(() => {
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
  localStorage.clear();
});

describe("a shared device (R-1)", () => {
  it("signing out through the menu leaves nothing of A's for B", async () => {
    const store = makeStore();
    await apiSignIn(store, me("a-id", "anna"));
    aUsesTheDevice();
    handleLogout();
    expect(window.location.href).toBe("/login");
    expect(localStorage.getItem(RECENT_KEY)).toBeNull();
    expect(localStorage.getItem(LAST_SETUP_KEY)).toBeNull();

    await apiSignIn(makeStore(), me("b-id", "bilal"));
    renderHome();
    expect(screen.queryByText("Used recently")).toBeNull();
    expect(screen.getByRole("button", { name: "Start a conversation" })).toHaveAccessibleDescription(
      "Uses this phone, shared; you read and type; starts with captions."
    );
  });

  it("B signing in after A, without A signing out, does not see A's list or setup", async () => {
    await apiSignIn(makeStore(), me("a-id", "anna"));
    aUsesTheDevice();
    await apiSignIn(makeStore(), me("b-id", "bilal"));
    expect(readRecent()).toEqual([]);
    expect(readLastSetup()).toBeNull();
  });

  it("the same person signing in again keeps their own list and setup", async () => {
    await apiSignIn(makeStore(), me("a-id", "anna"));
    aUsesTheDevice();
    await apiSignIn(makeStore(), me("a-id", "anna"));
    expect(readRecent().length).toBe(3);
    expect(readLastSetup()).toMatchObject({ mode: "two_device" });
  });
});

describe("with destinations off (R-7)", () => {
  it("starting from the setup page writes no device key", async () => {
    renderWithProviders(<ConversationStart />, { preloadedState: { flags: flagsState({ conversation_v2: true }) } });
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem(LAST_SETUP_KEY)).toBeNull();
  });

  it("with destinations on, the setup page remembers the setup for Home's one tap", async () => {
    renderWithProviders(<ConversationStart />, { preloadedState: { flags: flagsState(ON) } });
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
    expect(readLastSetup()).toMatchObject({ mode: "same_device", role: "primary" });
  });
});

describe("claimDevice", () => {
  it("one person with an API account and a classic username keeps their data", async () => {
    const { claimDevice } = await import("./deviceOwner");
    claimDevice("api", "a-id");
    claimDevice("classic", "anna_classic", undefined, { linked: true }); // single sign-on
    aUsesTheDevice();
    claimDevice("api", "a-id");
    claimDevice("classic", "anna_classic");
    expect(readRecent().length).toBe(3);
  });

  it("another classic-only person clears it, and so does another API account", async () => {
    const { claimDevice, OWNER_KEY } = await import("./deviceOwner");
    claimDevice("api", "a-id");
    claimDevice("classic", "anna_classic", undefined, { linked: true });
    aUsesTheDevice();
    claimDevice("classic", "bilal_classic");
    expect(readRecent()).toEqual([]);
    expect(JSON.parse(localStorage.getItem(OWNER_KEY))).toEqual({ classic: "bilal_classic" });
    aUsesTheDevice();
    claimDevice("api", "c-id");
    expect(readRecent()).toEqual([]);
  });

  it("when in doubt, clears: a classic sign-in not made from the API session, or data with no owner", async () => {
    const { claimDevice } = await import("./deviceOwner");
    claimDevice("api", "a-id");
    aUsesTheDevice();
    claimDevice("classic", "someone"); // not single sign-on: could be anyone
    expect(readRecent()).toEqual([]);
    localStorage.clear();
    aUsesTheDevice(); // kept before this rule, no owner recorded
    claimDevice("api", "b-id");
    expect(readRecent()).toEqual([]);
  });

  it("ignores a missing id", async () => {
    const { claimDevice } = await import("./deviceOwner");
    aUsesTheDevice();
    claimDevice("classic", undefined);
    claimDevice("other", "x");
    expect(readRecent().length).toBe(3);
  });
});
