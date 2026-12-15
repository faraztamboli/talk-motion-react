import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// WB-4: handleLogout itself (D-13). signOutOnServer.test.js covers the helper; this covers the
// order: read the stored tokens, tell both servers, then clear this browser and go to /login.
const classic = vi.hoisted(() => ({ hang: false, calls: [] }));

vi.mock("../api/rpc", () => ({
  sessionToken: () => globalThis.localStorage.getItem("token"),
  // Like the real client: a call that gets no answer rejects after its timeoutMs.
  rpc: vi.fn((name, args, opts) => {
    classic.calls.push([name, args, opts]);
    if (!classic.hang) return Promise.resolve({ status: "success" });
    return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), opts.timeoutMs));
  }),
}));
vi.mock("../components/ui/UserMenuProfileItem", () => ({ default: () => null }));

import { handleLogout } from "./userMenuList";
import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY, getAccessToken, getRefreshToken, setTokens } from "../api/http";

let navigations;
const realLocation = window.location;

/** fetch that answers 204, or never answers until its AbortController fires (hang). */
function apiServer({ hang = false } = {}) {
  return vi.fn(
    (url, init) =>
      new Promise((resolve, reject) => {
        if (!hang) {
          resolve({ ok: true, status: 204, text: async () => "" });
          return;
        }
        init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  classic.hang = false;
  classic.calls = [];
  navigations = [];
  setTokens({ access_token: "acc-1", refresh_token: "ref-1" });
  localStorage.setItem("token", "classic-1");
  // Record what storage held at the moment the page left for /login.
  delete window.location;
  window.location = {
    set href(value) {
      navigations.push({
        to: value,
        classic: localStorage.getItem("token"),
        access: getAccessToken(),
        refresh: getRefreshToken(),
      });
    },
    get href() {
      return "http://localhost/";
    },
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.location = realLocation;
});

describe("handleLogout (D-13)", () => {
  it("tells the API and the classic server with the stored tokens, then clears and goes to /login", async () => {
    const fetchMock = apiServer();
    vi.stubGlobal("fetch", fetchMock);
    handleLogout();
    await vi.advanceTimersByTimeAsync(0);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/auth/logout");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer acc-1");
    expect(JSON.parse(init.body)).toEqual({ refresh_token: "ref-1" });
    expect(classic.calls).toEqual([["SessionServer.logOut", ["classic-1"], { raw: true, timeoutMs: 3000 }]]);

    expect(navigations).toEqual([{ to: "/login", classic: null, access: null, refresh: null }]);
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
  });

  it("does not wait for the servers before forgetting the API tokens here", () => {
    vi.stubGlobal("fetch", apiServer({ hang: true }));
    classic.hang = true;
    handleLogout();
    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
    expect(navigations).toEqual([]);
  });

  it("still signs out within 3 s when the API server hangs", async () => {
    vi.stubGlobal("fetch", apiServer({ hang: true }));
    handleLogout();
    await vi.advanceTimersByTimeAsync(2999);
    expect(navigations).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(navigations).toEqual([{ to: "/login", classic: null, access: null, refresh: null }]);
  });

  it("still signs out within 3 s when the classic server hangs", async () => {
    vi.stubGlobal("fetch", apiServer());
    classic.hang = true;
    handleLogout();
    await vi.advanceTimersByTimeAsync(2999);
    expect(navigations).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(navigations).toEqual([{ to: "/login", classic: null, access: null, refresh: null }]);
  });

  it("with no API sign-in, only tells the classic server", async () => {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    const fetchMock = apiServer();
    vi.stubGlobal("fetch", fetchMock);
    handleLogout();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(classic.calls).toHaveLength(1);
    expect(navigations.map((n) => n.to)).toEqual(["/login"]);
  });
});
