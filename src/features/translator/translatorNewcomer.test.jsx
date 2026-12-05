import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import conversationReducer from "../../app/features/conversationSlice";

// The page as people without the model catalogue see it (legacy_models_visible off): nobody picks a
// model, a new account may have none, and the avatar still signs.
const env = vi.hoisted(() => ({ rpcs: [], usable: { isLoading: false, data: { rows: [] } }, calls: [], signModels: [] }));
vi.mock("../../api/rpc", () => ({
  rpc: vi.fn(async (name, args) => {
    env.calls.push([name, args]);
    if (name === "getModelDetails") return { labels: ["<eos>", "play", "hello", "how are you"] };
    if (name === "getAvatarPoses") return { items: [{ word: args[1][0], frames: [{}, {}] }], missing: ["zzz"] };
    return null;
  }),
  hasRpc: (name) => env.rpcs.includes(name),
  sessionToken: () => "tok",
  rpcErrorMessage: (err, fallback) => fallback,
}));
vi.mock("../../hooks/useFlag", () => ({ useFlag: () => false }));
vi.mock("../models/modelsApi", () => ({ useListModelsQuery: () => env.usable }));
vi.mock("../signInput/useBrowserModel", () => ({ default: () => ({ status: "server", ready: false, predict: vi.fn() }) }));
vi.mock("../signInput/fingerspell/useSignModels", () => ({ default: () => env.signModels }));
vi.mock("../signInput/isolated/useSharedSignModel", () => ({
  everydayFirst: (labels = []) => labels,
  default: (entry) => ({ status: entry ? "ready" : "off", ready: Boolean(entry), predict: vi.fn(async () => []), labels: entry?.labels || [], version: entry?.version || null, thresholds: {} }),
}));

import TranslatorPage, { knownSignsOf } from "./TranslatorPage";
import { signList } from "./SignToSpeechPanel";
import { fetchSharedPoses } from "./avatarPoses";

const t = (key, fallback, vars = {}) => fallback.replace(/{{(\w+)}}/g, (_, k) => vars[k]);

function renderPage() {
  const store = configureStore({ reducer: { conversation: conversationReducer, apiAuth: () => ({ status: "unavailable" }) } });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/converter"]}>
        <TranslatorPage />
      </MemoryRouter>
    </Provider>
  );
}

class FakeRecognition {
  start() {}
  abort() {}
}

describe("Translator for an account without the model catalogue", () => {
  beforeEach(() => {
    window.webkitSpeechRecognition = FakeRecognition;
    env.rpcs = [];
    env.calls = [];
    env.usable = { isLoading: false, data: { rows: [] } };
    env.signModels = [];
  });
  afterEach(() => {
    delete window.webkitSpeechRecognition;
    localStorage.clear();
  });

  it("with no sign vocabulary, says signing isn't ready and still lets people talk", () => {
    renderPage();
    expect(screen.getByText("Signing to the camera isn't ready for your account yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /start camera/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^send$/i })).not.toBeInTheDocument();
    expect(screen.queryByText("Choose a model above first.")).not.toBeInTheDocument();
    expect(screen.queryByText(/No sign vocabulary/)).not.toBeInTheDocument();
    // Speech to sign works with the avatar's own signs; there are no recorded videos to switch to.
    expect(screen.getByRole("button", { name: /^speak$/i })).toBeEnabled();
    expect(screen.queryByRole("radiogroup", { name: /recorded videos or as the avatar/i })).not.toBeInTheDocument();
    expect(screen.queryByText("Video")).not.toBeInTheDocument();
    expect(screen.getByText("Signs for what you say play here.")).toBeInTheDocument();
  });

  it("while the vocabulary loads, says so instead of asking for a model", () => {
    env.usable = { isLoading: true, data: undefined };
    renderPage();
    expect(screen.getByText("Getting your signs ready…")).toBeInTheDocument();
    expect(screen.queryByText(/isn't ready for your account/)).not.toBeInTheDocument();
    expect(screen.queryByText("Model")).not.toBeInTheDocument();
  });

  it("picks the trained free vocabulary by itself and says which signs to try", async () => {
    env.rpcs = ["getModelDetails"];
    env.usable = {
      isLoading: false,
      data: {
        rows: [
          { id: 121, title: "Most common words used", trained: true },
          { id: 109, title: "Starter Signs", trained: false },
        ],
      },
    };
    renderPage();
    await waitFor(() => expect(screen.getByRole("button", { name: /start camera/i })).toBeEnabled());
    expect(localStorage.getItem("tm_translator_model")).toBe("121");
    expect(env.calls).toContainEqual(["getModelDetails", ["tok", "121"]]);
    // (tests have no i18n instance, so {{signs}} stays as written)
    await waitFor(() => expect(screen.getByText(/Turn the camera on, then sign/)).toBeInTheDocument());
    expect(screen.queryByText("Most common words used")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^speak$/i })).toBeEnabled();
    expect(screen.getByText("Video")).toBeInTheDocument();
  });

  it("with a shared sign model published for the person, signing works with no account model", async () => {
    const labels = Array.from({ length: 30 }, (_, i) => `sign${String(i).padStart(2, "0")}`);
    env.signModels = [{ id: "fingerspelling-fs1-b", kind: "fingerspelling" }, { id: "signs-is1-a", kind: "signs", version: "is1-a", labels, attribution: "Trained on PopSign ASL v1.0 (CC BY 4.0)." }];
    renderPage();
    expect(screen.queryByText(/isn't ready for your account/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start camera/i })).toBeEnabled();
    expect(screen.getByText(/Turn the camera on, then sign/)).toBeInTheDocument();
    expect(env.calls.find(([name]) => name === "getModelDetails")).toBeUndefined();
    expect(screen.getByText("Trained on PopSign ASL v1.0 (CC BY 4.0).")).toBeInTheDocument();
  });

  it("replaces a remembered model the account can no longer use", async () => {
    localStorage.setItem("tm_translator_model", "77");
    env.usable = { isLoading: false, data: { rows: [{ id: 121, title: "Most common words used", trained: true }] } };
    renderPage();
    await waitFor(() => expect(localStorage.getItem("tm_translator_model")).toBe("121"));
  });
});

describe("helpers", () => {
  it("lists the signs a model knows, without its end marker", () => {
    expect(knownSignsOf({ labels: ["<eos>", "play", "hello", " ", "how are you"] })).toEqual(["play", "hello", "how are you"]);
    expect(knownSignsOf(null)).toEqual([]);
    expect(knownSignsOf({ labels: "x" })).toEqual([]);
  });

  it("writes the signs as a short list", () => {
    expect(signList(["hello"], t)).toBe('"hello"');
    expect(signList(["play", "hello", "how are you"], t)).toBe('"play", "hello" or "how are you"');
    expect(signList(["a", "b", "c", "d"], t, 2)).toBe('"a", "b" and 2 more');
  });

  it("the shared avatar uses the downloaded pose file, no model needed", async () => {
    const book = { poses: { hi: { fps: 25, mirrored: false, frames: [{}, {}] } }, extras: {} };
    const got = [];
    await fetchSharedPoses(["hi", "", "hi"], (items, missing) => got.push([items.map((i) => i.concept), missing]), () => false, {
      loadBook: async () => book,
    });
    expect(got).toEqual([[["hi", "hi"], []]]);
  });

  it("falls back to the server when the pose file can't be loaded, and stops when cancelled", async () => {
    env.rpcs = ["getAvatarPoses"];
    const got = [];
    await fetchSharedPoses(["hi"], (items, missing) => got.push([items.length, missing]), () => false, { loadBook: async () => null });
    expect(got).toEqual([[1, ["zzz"]]]);
    expect(env.calls.at(-1)).toEqual(["getAvatarPoses", ["tok", ["hi"]]]);
    const late = [];
    await fetchSharedPoses(["hi"], () => late.push(1), () => true, { loadBook: async () => null });
    expect(late).toEqual([]);
    env.rpcs = [];
    await expect(fetchSharedPoses(["hi"], () => {}, () => false, { loadBook: async () => null })).rejects.toThrow(/couldn't be loaded/);
  });
});
