import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import React from "react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";

vi.mock("../api/auth", () => ({
  apiLogin: vi.fn(async () => ({})),
  apiLogout: vi.fn(),
  fetchMe: vi.fn(async () => ({
    id: "u1",
    username: "dana",
    email: "dana@example.com",
    display_name: "Dana",
    flags: { conversation_v2: true },
    orgs: [{ id: "o1", kind: "venue", name: "Main Street Pharmacy" }],
    is_platform_admin: true,
  })),
}));

import reducers from "../app/reducers";
import useApiAuth from "./useApiAuth";

describe("API sign-in keeps what the menus need from /me", () => {
  let store;
  beforeEach(() => {
    store = configureStore({ reducer: reducers, middleware: (g) => g({ serializableCheck: false, immutableCheck: false }) });
  });

  it("stores orgs and is_platform_admin, so Locations and Site analytics can appear", async () => {
    const wrapper = ({ children }) => <Provider store={store}>{children}</Provider>;
    const { result } = renderHook(() => useApiAuth(), { wrapper });
    await act(async () => {
      await result.current.loginApi("dana", "pw");
    });
    const user = store.getState().apiAuth.user;
    expect(user.orgs).toEqual([{ id: "o1", kind: "venue", name: "Main Street Pharmacy" }]);
    expect(user.is_platform_admin).toBe(true);
  });
});
