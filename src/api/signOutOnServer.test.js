import { afterEach, describe, expect, it, vi } from "vitest";
import { signOutOnServer } from "./http";

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, text: async () => (body ? JSON.stringify(body) : "") };
}

describe("signOutOnServer (D-13)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("posts the refresh token and sends the access token as the bearer", async () => {
    const fetchMock = vi.fn(async () => jsonResponse(204));
    vi.stubGlobal("fetch", fetchMock);
    await expect(signOutOnServer({ accessToken: "acc", refreshToken: "ref" })).resolves.toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/auth/logout");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer acc");
    expect(JSON.parse(init.body)).toEqual({ refresh_token: "ref" });
  });

  it("never rejects: an older API without /auth/logout answers 404", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(404, { detail: "Not Found" })));
    await expect(signOutOnServer({ accessToken: "acc", refreshToken: "ref" })).resolves.toBe(false);
  });

  it("never rejects when the network is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(signOutOnServer({ refreshToken: "ref" })).resolves.toBe(false);
  });

  it("does nothing without tokens", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(signOutOnServer({})).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
