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
import useApiAuth, { useApiAuthBootstrap } from "../../hooks/useApiAuth";
import HomePage from "../home/HomePage";
import ConversationStart from "../conversation/pages/ConversationStart";
import { AUTH_EXPIRED_EVENT, clearTokens, getRefreshToken, setTokens } from "../../api/http";
import { ACCOUNT_COPY_KEYS, OWNER_KEY, claimDevice, clearAccountCopies } from "./deviceOwner";
import { PHRASES_CACHE_KEY } from "../speakingForMe/phraseCache";

const m = vi.hoisted(() => ({ me: null, fail: null, create: vi.fn() }));
vi.mock("../../api/auth", () => ({
  apiLogin: () => Promise.resolve(),
  apiLogout: () => {},
  fetchMe: () => (m.fail ? Promise.reject(m.fail) : Promise.resolve(m.me)),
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
  m.fail = null;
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
    // Cleared at once; the page leaves for /login after both servers were told (D-13).
    expect(localStorage.getItem(RECENT_KEY)).toBeNull();
    await waitFor(() => expect(window.location.href).toBe("/login"));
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

  it("takes an API account id given as a number", () => {
    claimDevice("api", 7);
    aUsesTheDevice();
    claimDevice("api", 7);
    expect(readRecent().length).toBe(3);
  });

  it("ignores a missing id", async () => {
    const { claimDevice } = await import("./deviceOwner");
    aUsesTheDevice();
    claimDevice("classic", undefined);
    claimDevice("other", "x");
    expect(readRecent().length).toBe(3);
  });
});

/** An API access token as the API makes it: `sub` the account id, `lu` the linked classic user. */
const b64url = (obj) => btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const apiToken = (payload) => `${b64url({ alg: "HS256" })}.${b64url({ type: "access", ...payload })}.sig`;
const signedInToApi = (payload) => setTokens({ access_token: apiToken(payload), refresh_token: "r" });

/** After a reload the two sign-ins are checked in either order (W-1). */
function reload(order) {
  for (const step of order) step();
}

describe("each person keeps their own list and setup across reloads (W-1)", () => {
  afterEach(() => clearTokens());

  it("signed in both ways (API account linked to the classic user): kept, whichever is checked first", () => {
    signedInToApi({ sub: "a-id", lu: "anna" });
    // The login page: the API sign-in, then RemotePy with the API token.
    claimDevice("api", "a-id");
    claimDevice("classic", "anna", undefined, { linked: true });
    aUsesTheDevice();
    const api = () => claimDevice("api", "a-id");
    const classic = () => claimDevice("classic", "anna");
    reload([classic, api]);
    reload([api, classic]);
    reload([classic, api]);
    expect(readRecent().length).toBe(3);
    expect(readLastSetup()).toMatchObject({ mode: "two_device" });
    expect(JSON.parse(localStorage.getItem(OWNER_KEY))).toEqual({ api: "a-id", classic: "anna" });
  });

  it("signed in both ways when only the API sign-in was recorded (the reviewer's case): kept", () => {
    signedInToApi({ sub: "a-id", lu: "Anna" });
    claimDevice("api", "a-id");
    aUsesTheDevice();
    // Reload: the stored classic session (RemotePy gives the name as stored) is checked first.
    reload([() => claimDevice("classic", "anna"), () => claimDevice("api", "a-id")]);
    reload([() => claimDevice("api", "a-id"), () => claimDevice("classic", "anna")]);
    expect(readRecent().length).toBe(3);
    expect(readLastSetup()).not.toBeNull();
  });

  it("classic only: kept across reloads", () => {
    claimDevice("classic", "carol");
    aUsesTheDevice();
    reload([() => claimDevice("classic", "carol")]);
    reload([() => claimDevice("classic", "Carol")]);
    expect(readRecent().length).toBe(3);
  });

  it("API only (no classic user): kept across reloads", () => {
    signedInToApi({ sub: "d-id" });
    claimDevice("api", "d-id");
    aUsesTheDevice();
    reload([() => claimDevice("api", "d-id")]);
    reload([() => claimDevice("api", "d-id")]);
    expect(readRecent().length).toBe(3);
  });

  it("switching accounts without signing out: B never sees A's, and B's own is then kept", () => {
    signedInToApi({ sub: "a-id", lu: "anna" });
    claimDevice("api", "a-id");
    claimDevice("classic", "anna", undefined, { linked: true });
    aUsesTheDevice();
    // B signs in on the login page; A never signed out.
    signedInToApi({ sub: "b-id", lu: "bilal" });
    claimDevice("api", "b-id");
    expect(readRecent()).toEqual([]);
    expect(readLastSetup()).toBeNull();
    claimDevice("classic", "bilal", undefined, { linked: true });
    recordVisit("/learn");
    reload([() => claimDevice("classic", "bilal"), () => claimDevice("api", "b-id")]);
    expect(readRecent().length).toBe(1);
  });

  it("an API session of one person and a classic session of another: removed, never shown", () => {
    signedInToApi({ sub: "a-id", lu: "anna" });
    claimDevice("api", "a-id");
    aUsesTheDevice();
    claimDevice("classic", "bilal"); // someone else's classic session on the same device
    expect(readRecent()).toEqual([]);
    aUsesTheDevice();
    claimDevice("api", "a-id");
    expect(readRecent()).toEqual([]);
  });

  it("another API account clears it, even with a linked token for the first one stored", () => {
    signedInToApi({ sub: "a-id", lu: "anna" });
    claimDevice("classic", "anna");
    aUsesTheDevice();
    // The link is only read for the account the token belongs to.
    claimDevice("api", "z-id");
    expect(readRecent()).toEqual([]);
  });
});

describe("when the server ends the session (R48-W2)", () => {
  const KEPT_BOARD = JSON.stringify({ v: 1, items: [{ id: "m1", phrase_set: "mine", text: "My name is Anna.", own: true }] });
  const bootstrap = (store) => renderHook(() => useApiAuthBootstrap(), { wrapper: ({ children }) => <Provider store={store}>{children}</Provider> });
  afterEach(() => clearTokens());

  it("a refused refresh removes the kept phrase board at once, and keeps this device's own choices", async () => {
    await apiSignIn(makeStore(), me("a-id", "anna"));
    aUsesTheDevice();
    localStorage.setItem(PHRASES_CACHE_KEY, KEPT_BOARD);
    const store = makeStore();
    bootstrap(store);
    await act(async () => {});
    expect(localStorage.getItem(PHRASES_CACHE_KEY)).toBe(KEPT_BOARD);
    // api/http.js fires this after the server refused the refresh token and the tokens were cleared
    act(() => {
      window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
    });
    expect(localStorage.getItem(PHRASES_CACHE_KEY)).toBeNull();
    expect(store.getState().apiAuth.status).toBe("unavailable");
    // the same person signing in again still has their setup and list (another person's sign-in removes them)
    expect(readLastSetup()).toMatchObject({ mode: "two_device" });
    expect(readRecent().length).toBe(3);
  });

  it("a stored session that the server refuses when the app starts removes it too", async () => {
    localStorage.setItem(PHRASES_CACHE_KEY, KEPT_BOARD);
    setTokens({ access_token: "a", refresh_token: "r" });
    m.fail = Object.assign(new Error("Unauthorized"), { status: 401 });
    const store = makeStore();
    bootstrap(store);
    await waitFor(() => expect(store.getState().apiAuth.status).toBe("unavailable"));
    expect(localStorage.getItem(PHRASES_CACHE_KEY)).toBeNull();
    expect(getRefreshToken()).toBeNull();
  });

  it("a server that cannot be reached removes nothing: the board is still there to read", async () => {
    localStorage.setItem(PHRASES_CACHE_KEY, KEPT_BOARD);
    setTokens({ access_token: "a", refresh_token: "r" });
    m.fail = Object.assign(new Error("Network error"), { status: 0 });
    const store = makeStore();
    bootstrap(store);
    await waitFor(() => expect(store.getState().apiAuth.status).toBe("failed"));
    expect(localStorage.getItem(PHRASES_CACHE_KEY)).toBe(KEPT_BOARD);
    expect(getRefreshToken()).toBe("r");
  });

  it("removes the copies of what the account holds, and nothing else", () => {
    expect(ACCOUNT_COPY_KEYS).toContain(PHRASES_CACHE_KEY);
    localStorage.setItem(PHRASES_CACHE_KEY, KEPT_BOARD);
    localStorage.setItem(OWNER_KEY, JSON.stringify({ api: "a-id" }));
    localStorage.setItem("tm_theme", "dark");
    clearAccountCopies();
    expect(localStorage.getItem(PHRASES_CACHE_KEY)).toBeNull();
    expect(localStorage.getItem(OWNER_KEY)).not.toBeNull();
    expect(localStorage.getItem("tm_theme")).toBe("dark");
  });
});
