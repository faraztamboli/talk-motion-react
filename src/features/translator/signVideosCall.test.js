import { describe, expect, it, vi } from "vitest";

vi.mock("../../api/rpc", () => ({
  hasRpc: () => false,
  rpc: vi.fn(),
  rpcErrorMessage: () => "",
  sessionToken: () => "tok",
}));

import { signVideosCall } from "./SpeechToSignPanel";

describe("signVideosCall (TM-F-010)", () => {
  it("sends the session so private models the person may use keep working", () => {
    const has = (name) => name === "translateWordsToSignVideos";
    expect(signVideosCall("121", ["hello"], "en", { has, token: () => "tok" })).toEqual([
      "translateWordsToSignVideos",
      ["tok", "121", ["hello"], "en"],
    ]);
  });

  it("falls back to the older call on a server without it", () => {
    expect(signVideosCall("121", ["hello"], "en", { has: () => false })).toEqual([
      "translateWordsToGestures",
      ["121", ["hello"], "en"],
    ]);
  });
});
