import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../test/renderWithProviders";

// WB-1: what a person sees when Speech to sign runs before the server's function list has
// loaded (fresh page, slow or dropped connection, server down).
const net = vi.hoisted(() => ({ loaded: false, functions: [], readyImpl: null, calls: [] }));
const speech = vi.hoisted(() => ({ onFinal: null }));
const queue = vi.hoisted(() => ({ enqueue: null }));

vi.mock("../../api/rpc", async () => {
  const { RpcError } = await import("../../remotepyjs");
  return {
    hasRpc: (name) => net.loaded && net.functions.includes(name),
    rpcIsReady: () => net.loaded,
    rpcReady: (timeoutMs) => net.readyImpl(timeoutMs),
    sessionToken: () => "tok",
    rpc: vi.fn(async (name, args) => {
      net.calls.push([name, args]);
      if (name === "translateWordsToGestures") throw new RpcError("server_error", "Sorry, you can't use this model!");
      return [{ hello: { url: "/v/hello.mp4" } }, ["hello"]];
    }),
    rpcErrorMessage: (err, fallback) => err?.message || fallback,
  };
});
vi.mock("./useSpeechInput", () => ({
  default: ({ onFinal }) => {
    speech.onFinal = onFinal;
    return { status: "idle", supported: true, listening: false, start: vi.fn(), stop: vi.fn(), dismissError: vi.fn(), dismissNotice: vi.fn() };
  },
}));
vi.mock("./useSignVideoQueue", () => ({
  default: () => ({ enqueue: queue.enqueue, stop: vi.fn(), playing: false }),
}));
vi.mock("./useAvatarQueue", () => ({ default: () => ({ enqueue: vi.fn(), stop: vi.fn(), playing: false }) }));
vi.mock("./SignVideoPlayer", () => ({ default: () => null }));
vi.mock("./AvatarPlayer", () => ({ default: () => null }));

import { RpcError } from "../../remotepyjs";
import SpeechToSignPanel from "./SpeechToSignPanel";

beforeEach(() => {
  net.loaded = false;
  net.functions = ["translateWordsToSignVideos", "translateWordsToGestures", "TalkMotionServer.translateToGloss"];
  net.calls = [];
  queue.enqueue = vi.fn();
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

const NEW = "translateWordsToSignVideos";

async function say(text) {
  await act(async () => {
    speech.onFinal(text);
  });
}

describe("Speech to sign before the server is ready (WB-1)", () => {
  it("fresh page: says it is connecting, then plays the private model's signs through the session call", async () => {
    let arrive;
    net.readyImpl = () =>
      new Promise((resolve) => {
        arrive = () => {
          net.loaded = true;
          resolve();
        };
      });
    renderWithProviders(<SpeechToSignPanel modelId="121" languages={["en"]} />);
    await say("hello");
    expect(await screen.findByText("Connecting to the server…")).toBeInTheDocument();
    expect(net.calls.some(([name]) => name === "translateWordsToGestures")).toBe(false);
    await act(async () => arrive());
    await waitFor(() => expect(queue.enqueue).toHaveBeenCalled());
    const signCalls = net.calls.filter(([name]) => name.startsWith("translateWordsTo"));
    expect(signCalls).toEqual([[NEW, ["tok", "121", ["hello"], "en"]]]);
    expect(screen.queryByText("Connecting to the server…")).toBeNull();
    expect(screen.queryByText(/can't use this model/)).toBeNull();
  });

  it("server down: no refusal, a recovery message with Try again, which works once the server is back", async () => {
    net.readyImpl = () => Promise.reject(new RpcError("not_connected", "The server is not connected"));
    renderWithProviders(<SpeechToSignPanel modelId="121" languages={["en"]} />);
    await say("hello");
    expect(await screen.findByText(/We couldn't reach the server/)).toBeInTheDocument();
    expect(screen.queryByText(/can't use this model/)).toBeNull();
    expect(net.calls.filter(([name]) => name.startsWith("translateWordsTo"))).toEqual([]);

    net.readyImpl = () => {
      net.loaded = true;
      return Promise.resolve();
    };
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(queue.enqueue).toHaveBeenCalled());
    expect(net.calls.filter(([name]) => name.startsWith("translateWordsTo"))).toEqual([[NEW, ["tok", "121", ["hello"], "en"]]]);
    expect(screen.queryByText(/We couldn't reach the server/)).toBeNull();
  });

  it("a real refusal stays a refusal, with no Try again", async () => {
    net.loaded = true;
    net.functions = ["translateWordsToGestures"]; // an old server: only the public-only call
    net.readyImpl = () => Promise.resolve();
    renderWithProviders(<SpeechToSignPanel modelId="121" languages={["en"]} />);
    await say("hello");
    expect(await screen.findByText(/can't use this model/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
