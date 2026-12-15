import { describe, expect, it, vi } from "vitest";

vi.mock("../../api/rpc", () => ({
  hasRpc: () => false,
  rpc: vi.fn(),
  rpcErrorMessage: () => "",
  rpcIsReady: () => true,
  rpcReady: () => Promise.resolve(),
  sessionToken: () => "tok",
}));

import { RpcError } from "../../remotepyjs";
import { SIGN_VIDEOS_READY_MS, isConnectionError, signVideosCall } from "./SpeechToSignPanel";

const NEW = "translateWordsToSignVideos";
const OLD = "translateWordsToGestures";

/** A server whose function list loads after `delayMs` (or never, when delayMs is null). */
function server({ delayMs = 0, functions = [NEW, OLD], loaded = false } = {}) {
  const state = { loaded, waits: [] };
  return {
    state,
    has: (name) => state.loaded && functions.includes(name),
    isReady: () => state.loaded,
    ready: (timeoutMs) => {
      state.waits.push(timeoutMs);
      if (state.loaded) return Promise.resolve();
      return new Promise((resolve, reject) => {
        if (delayMs === null) {
          setTimeout(() => reject(new RpcError("not_connected", "The server is not connected")), 5);
          return;
        }
        setTimeout(() => {
          state.loaded = true;
          resolve();
        }, delayMs);
      });
    },
  };
}

describe("signVideosCall (TM-F-010)", () => {
  it("sends the session so private models the person may use keep working", async () => {
    const s = server({ loaded: true });
    expect(await signVideosCall("121", ["hello"], "en", { ...s, token: () => "tok" })).toEqual([NEW, ["tok", "121", ["hello"], "en"]]);
    expect(s.state.waits).toEqual([]); // already connected: no wait
  });

  it("falls back to the older call only on a loaded server that lacks the new one", async () => {
    const s = server({ loaded: true, functions: [OLD] });
    expect(await signVideosCall("121", ["hello"], "en", s)).toEqual([OLD, ["121", ["hello"], "en"]]);
  });
});

describe("signVideosCall waits for the server's function list (WB-1)", () => {
  it("fresh page: waits, then uses the session call (not the public-only one)", async () => {
    const s = server({ delayMs: 1 });
    const onWaiting = vi.fn();
    const call = await signVideosCall("121", ["hello"], "en", { ...s, token: () => "tok", onWaiting });
    expect(call[0]).toBe(NEW);
    expect(onWaiting).toHaveBeenCalledTimes(1);
  });

  it("delayed connection: still the session call, and the wait is bounded", async () => {
    const s = server({ delayMs: 30 });
    expect((await signVideosCall("121", ["a"], "en", s))[0]).toBe(NEW);
    expect(s.state.waits).toEqual([SIGN_VIDEOS_READY_MS]);
    expect(SIGN_VIDEOS_READY_MS).toBeGreaterThan(0);
    expect(SIGN_VIDEOS_READY_MS).toBeLessThanOrEqual(30000);
  });

  it("reconnection: a dropped socket waits for the list again before choosing", async () => {
    const s = server({ loaded: true, delayMs: 5 });
    s.state.loaded = false; // the socket closed; the list loads again on reconnect
    const onWaiting = vi.fn();
    expect((await signVideosCall("121", ["a"], "en", { ...s, onWaiting }))[0]).toBe(NEW);
    expect(onWaiting).toHaveBeenCalledTimes(1);
    expect(s.state.waits).toHaveLength(1);
  });

  it("unavailable server: rejects so the page can offer Try again, and never guesses the older call", async () => {
    const s = server({ delayMs: null });
    const err = await signVideosCall("121", ["a"], "en", s).catch((e) => e);
    expect(err).toBeInstanceOf(RpcError);
    expect(err.code).toBe("not_connected");
    expect(isConnectionError(err)).toBe(true);
  });

  it("tells connection errors from refusals", () => {
    expect(isConnectionError(new RpcError("timeout", "x"))).toBe(true);
    expect(isConnectionError(new RpcError("disconnected", "x"))).toBe(true);
    expect(isConnectionError(new RpcError("server_error", "Sorry, you can't use this model!"))).toBe(false);
    expect(isConnectionError(new RpcError("not_available", "x"))).toBe(false);
    expect(isConnectionError(null)).toBe(false);
  });
});
