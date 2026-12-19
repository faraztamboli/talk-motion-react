/**
 * R-6 (reviewer, 2026-12-18): the API session must keep the locations and platform-admin flag
 * that /me returns. Without them a location's staff start conversations with no location_id, so
 * the API never applies that location's private mode, and Locations / Site analytics never show.
 * These tests drive the real establishSession (through loginApi) into a real store.
 */
import React from "react";
import { act, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeStore, renderWithProviders } from "../test/renderWithProviders";
import useApiAuth from "./useApiAuth";
import ConversationStart from "../features/conversation/pages/ConversationStart";

const m = vi.hoisted(() => ({ me: null, create: null }));

vi.mock("../api/auth", () => ({
  apiLogin: () => Promise.resolve(),
  apiLogout: () => {},
  fetchMe: () => Promise.resolve(m.me),
}));
vi.mock("../features/conversation/api", () => ({
  createConversation: (body) => m.create(body),
}));

const VENUE = { id: "venue-1", name: "Front desk", slug: "front-desk", role: "member", kind: "venue", private_mode: true };
const PERSONAL = { id: "own-1", name: "Mine", slug: "mine", role: "owner", kind: "personal", private_mode: true };

function meWith(overrides = {}) {
  return {
    id: "u1",
    email: "a@example.test",
    username: "staffa",
    display_name: "Staff A",
    locale: "en",
    orgs: [PERSONAL, VENUE],
    flags: {},
    is_platform_admin: false,
    ...overrides,
  };
}

async function signIn(store) {
  const wrapper = ({ children }) => <Provider store={store}>{children}</Provider>;
  const { result } = renderHook(() => useApiAuth(), { wrapper });
  let outcome;
  await act(async () => {
    outcome = await result.current.loginApi("staffa", "password");
  });
  return outcome;
}

describe("API session keeps what /me says about locations (R-6)", () => {
  beforeEach(() => {
    m.me = meWith();
    m.create = vi.fn(() => Promise.resolve({ id: "c1" }));
  });
  afterEach(() => vi.clearAllMocks());

  it("stores the user's organisations and platform-admin flag", async () => {
    m.me = meWith({ is_platform_admin: true });
    const store = makeStore();
    expect((await signIn(store)).ok).toBe(true);
    const user = store.getState().apiAuth.user;
    expect(user.orgs).toEqual([PERSONAL, VENUE]);
    expect(user.is_platform_admin).toBe(true);
  });

  it("a location's staff start conversations for that location, so its private mode applies", async () => {
    const store = makeStore();
    await signIn(store);
    renderWithProviders(<ConversationStart />, { store });
    expect(screen.getByText("For which location?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
    expect(m.create.mock.calls[0][0]).toMatchObject({ location_id: "venue-1", settings: {} });
  });

  it("someone with no location still starts a personal conversation", async () => {
    m.me = meWith({ orgs: [PERSONAL] });
    const store = makeStore();
    await signIn(store);
    renderWithProviders(<ConversationStart />, { store });
    expect(screen.queryByText("For which location?")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
    expect(m.create.mock.calls[0][0].location_id).toBeUndefined();
  });

  it("an older API without the fields gives an empty list, not an error", async () => {
    m.me = meWith({ orgs: undefined, is_platform_admin: undefined });
    const store = makeStore();
    expect((await signIn(store)).ok).toBe(true);
    expect(store.getState().apiAuth.user).toMatchObject({ orgs: [], is_platform_admin: false });
  });
});
