/**
 * The account and its flags when the server cannot be reached (Deaf-first WP15, flag
 * `offline_mode`), and when the service worker is installed and removed.
 *
 * - the server's answer always wins, and decides what the device keeps for next time;
 * - only a network failure brings the kept flags back, only for the account whose session is on
 *   the device, and a refusal removes them;
 * - when the network is back the server is asked again, without a reload;
 * - the worker is installed only with the flag, and removed only once it is known to be off.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { Provider } from "react-redux";
import { makeStore, flagsState } from "../../test/renderWithProviders";
import { useApiAuthBootstrap } from "../../hooks/useApiAuth";
import useOfflineShell from "./useOfflineShell";
import { ApiError, setTokens, clearTokens, getRefreshToken } from "../../api/http";
import { LAST_FLAGS_KEY, rememberLastFlags } from "./lastFlags";

const auth = vi.hoisted(() => ({ fetchMe: vi.fn() }));
vi.mock("../../api/auth", () => ({ fetchMe: auth.fetchMe, apiLogin: vi.fn(), apiLogout: vi.fn() }));
const shell = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn() }));
vi.mock("./shell", () => ({ startOfflineShell: shell.start, stopOfflineShell: shell.stop }));

const b64url = (obj) => btoa(JSON.stringify(obj)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const token = (payload) => `${b64url({ alg: "HS256" })}.${b64url(payload)}.sig`;
const signedIn = (sub) => setTokens({ access_token: token({ type: "access", sub }), refresh_token: token({ type: "refresh", sub }) });
const ME = { id: "u1", username: "ada", email: "ada@example.com", display_name: "Ada", orgs: [], flags: { offline_mode: true, show_text: true, phrase_board: true } };
const KEPT = { offline_mode: true, show_text: true, phrase_board: true };

function Probe() {
  useApiAuthBootstrap();
  useOfflineShell();
  return null;
}

async function start() {
  const store = makeStore();
  await act(async () => {
    render(
      <Provider store={store}>
        <Probe />
      </Provider>
    );
  });
  return store;
}

const goOnline = () =>
  act(async () => {
    window.dispatchEvent(new Event("online"));
  });

beforeEach(() => {
  localStorage.clear();
  auth.fetchMe.mockReset();
  shell.start.mockReset();
  shell.stop.mockReset();
});
afterEach(() => {
  clearTokens();
  localStorage.clear();
});

describe("the account's flags when the server cannot be reached", () => {
  it("the server's answer is used, and kept for a person with offline_mode", async () => {
    signedIn("u1");
    auth.fetchMe.mockResolvedValue(ME);
    const store = await start();
    expect(store.getState().flags.source).toBe("server");
    expect(store.getState().flags.values.show_text).toBe(true);
    expect(JSON.parse(localStorage.getItem(LAST_FLAGS_KEY))).toMatchObject({ u: "u1", flags: KEPT });
  });

  it("a person without offline_mode has nothing kept, and what was kept before is removed", async () => {
    signedIn("u1");
    rememberLastFlags("u1", KEPT);
    auth.fetchMe.mockResolvedValue({ ...ME, flags: { show_text: true } });
    await start();
    expect(localStorage.getItem(LAST_FLAGS_KEY)).toBeNull();
  });

  it("no network: the kept flags are used, marked as the device's, and the session stays for later", async () => {
    signedIn("u1");
    rememberLastFlags("u1", KEPT);
    auth.fetchMe.mockRejectedValue(new ApiError(0, { detail: "network_error" }));
    const store = await start();
    expect(store.getState().apiAuth.status).toBe("failed");
    expect(store.getState().flags.source).toBe("device");
    expect(store.getState().flags.values).toMatchObject({ offline_mode: true, show_text: true, phrase_board: true, communication_pass: false });
    expect(getRefreshToken()).toBeTruthy();
  });

  it("no network and nothing kept: the flags are the build's, as before", async () => {
    signedIn("u1");
    auth.fetchMe.mockRejectedValue(new ApiError(0, { detail: "network_error" }));
    const store = await start();
    expect(store.getState().flags.source).toBe("env");
    expect(store.getState().flags.values.show_text).toBe(false);
  });

  it("another account's kept flags are not used, and are removed", async () => {
    signedIn("u2");
    rememberLastFlags("u1", KEPT);
    auth.fetchMe.mockRejectedValue(new ApiError(0, { detail: "network_error" }));
    const store = await start();
    expect(store.getState().flags.source).toBe("env");
    expect(localStorage.getItem(LAST_FLAGS_KEY)).toBeNull();
  });

  it("an answer that is an error is not 'no network': the kept flags are not used", async () => {
    signedIn("u1");
    rememberLastFlags("u1", KEPT);
    auth.fetchMe.mockRejectedValue(new ApiError(503, { detail: "unavailable" }));
    const store = await start();
    expect(store.getState().apiAuth.status).toBe("failed");
    expect(store.getState().flags.source).toBe("env");
    expect(store.getState().flags.values.show_text).toBe(false);
  });

  it("a refusal removes the session and the kept flags", async () => {
    signedIn("u1");
    rememberLastFlags("u1", KEPT);
    auth.fetchMe.mockRejectedValue(new ApiError(401, { detail: "expired" }));
    const store = await start();
    expect(store.getState().apiAuth.status).toBe("unavailable");
    expect(store.getState().flags.source).toBe("env");
    expect(localStorage.getItem(LAST_FLAGS_KEY)).toBeNull();
    expect(getRefreshToken()).toBeFalsy();
  });

  it("nobody signed in: nothing kept is used", async () => {
    rememberLastFlags("u1", KEPT);
    const store = await start();
    expect(auth.fetchMe).not.toHaveBeenCalled();
    expect(store.getState().flags.source).toBe("env");
  });

  it("when the network is back the server is asked again, and its answer replaces the kept flags", async () => {
    signedIn("u1");
    rememberLastFlags("u1", KEPT);
    auth.fetchMe.mockRejectedValueOnce(new ApiError(0, { detail: "network_error" }));
    const store = await start();
    expect(store.getState().flags.source).toBe("device");
    auth.fetchMe.mockResolvedValue({ ...ME, flags: { offline_mode: true, show_text: false } });
    await goOnline();
    expect(auth.fetchMe).toHaveBeenCalledTimes(2);
    expect(store.getState().apiAuth.status).toBe("authenticated");
    expect(store.getState().flags.source).toBe("server");
    expect(store.getState().flags.values.show_text).toBe(false);
    // signed in and well: the network coming back again asks nothing
    await goOnline();
    expect(auth.fetchMe).toHaveBeenCalledTimes(2);
  });
});

describe("when the service worker is installed and removed", () => {
  const withFlags = async (flags, status) => {
    const store = makeStore({ flags: flagsState(flags), apiAuth: { status, user: null, error: null } });
    await act(async () => {
      render(
        <Provider store={store}>
          <ShellOnly />
        </Provider>
      );
    });
  };
  function ShellOnly() {
    useOfflineShell();
    return null;
  }

  it("is installed with the flag", async () => {
    await withFlags({ offline_mode: true }, "authenticated");
    expect(shell.start).toHaveBeenCalledTimes(1);
    expect(shell.stop).not.toHaveBeenCalled();
  });

  it("is removed when the server says the flag is off, and when nobody is signed in", async () => {
    await withFlags({}, "authenticated");
    await withFlags({}, "unavailable");
    expect(shell.stop).toHaveBeenCalledTimes(2);
    expect(shell.start).not.toHaveBeenCalled();
  });

  it("is left alone while the answer is not known: still asking, or the server could not be reached", async () => {
    await withFlags({}, "authenticating");
    await withFlags({}, "failed");
    expect(shell.stop).not.toHaveBeenCalled();
    expect(shell.start).not.toHaveBeenCalled();
  });

  it("with the kept flags and no network it stays installed", async () => {
    signedIn("u1");
    rememberLastFlags("u1", KEPT);
    auth.fetchMe.mockRejectedValue(new ApiError(0, { detail: "network_error" }));
    await start();
    expect(shell.start).toHaveBeenCalled();
    expect(shell.stop).not.toHaveBeenCalled();
  });
});
