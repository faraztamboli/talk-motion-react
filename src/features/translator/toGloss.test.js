/**
 * R-CORR: where signed words go. toGloss sends the exact text to the classic server's
 * englishToGloss (which asks OpenAI for sign order); without that call it splits the words
 * itself and sends nothing.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpcState = vi.hoisted(() => ({ available: true, calls: [] }));
vi.mock("../../api/rpc", () => ({
  hasRpc: () => rpcState.available,
  rpc: async (name, args) => {
    rpcState.calls.push([name, args]);
    return { gloss: ["water", "need", "i"], source: "llm" };
  },
  rpcErrorMessage: () => "",
  sessionToken: () => "session",
}));

import { toGloss } from "./SpeechToSignPanel";

describe("toGloss (R-CORR)", () => {
  beforeEach(() => {
    rpcState.calls = [];
  });

  it("sends the words, as given, to englishToGloss", async () => {
    rpcState.available = true;
    expect(await toGloss("I need water")).toEqual(["water", "need", "i"]);
    expect(rpcState.calls).toEqual([["englishToGloss", ["session", "I need water"]]]);
  });

  it("without the classic server, nothing is sent and the words are split here", async () => {
    rpcState.available = false;
    expect(await toGloss("I need water")).toEqual(["i", "need", "water"]);
    expect(rpcState.calls).toEqual([]);
  });
});
