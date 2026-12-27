import React from "react";
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";

vi.mock("../../api/rpc", () => ({
  rpc: vi.fn(async () => null),
  hasRpc: () => false,
  sessionToken: () => "tok",
  rpcErrorMessage: (err, fallback) => fallback,
}));
vi.mock("../models/ModelPicker", () => ({ default: () => <div>model picker</div> }));
vi.mock("./useBrowserModel", () => ({ default: () => ({ status: "off", ready: false, predict: vi.fn() }) }));
vi.mock("./isolated/useSharedSignModel", () => ({
  default: (entry) => ({
    status: entry ? "ready" : "off",
    ready: Boolean(entry),
    predict: vi.fn(async () => []),
    labels: entry?.labels || [],
    version: entry?.version || null,
    thresholds: {},
  }),
}));

import { renderWithProviders } from "../../test/renderWithProviders";
import SignWordsPanel from "./SignWordsPanel";

describe("Conversation Mode sign panel", () => {
  it("uses the shared sign model when one is published: no model to pick", () => {
    const entry = { id: "signs-is1-a", kind: "signs", version: "is1-a", labels: ["hello", "water", "dog"], attribution: "Trained on PopSign." };
    renderWithProviders(<SignWordsPanel onSentence={vi.fn()} sharedEntry={entry} />);
    expect(screen.queryByText("model picker")).not.toBeInTheDocument();
    expect(screen.getByText(/Knows .* signs/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start camera/i })).toBeEnabled();
    expect(screen.getByText("Trained on PopSign.")).toBeInTheDocument();
  });

  it("without one, the signer picks their own model first", () => {
    renderWithProviders(<SignWordsPanel onSentence={vi.fn()} />);
    expect(screen.getByText("model picker")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start camera/i })).toBeDisabled();
  });
});
