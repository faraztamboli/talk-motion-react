import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const navFlags = { current: { conversation_v2: true } };
vi.mock("../registry/useNavFlags", () => ({ default: () => navFlags.current }));

import Launcher, { openLauncher } from "./Launcher";

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderLauncher() {
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <Launcher />
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
}

const box = () => screen.getByRole("combobox", { name: "Say what you need, in your own words" });

describe("launcher", () => {
  afterEach(() => {
    navFlags.current = { conversation_v2: true };
  });

  it("opens with Ctrl+K and with Cmd+K", async () => {
    renderLauncher();
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(await screen.findByRole("dialog", { name: "What do you want to do?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(await screen.findByRole("combobox")).toBeInTheDocument();
  });

  it("goes straight to the feature for a sentence in plain words, with the keyboard", async () => {
    renderLauncher();
    act(() => openLauncher());
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "Someone is talking to me" } });
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveTextContent("Talk with someone");
    expect(box()).toHaveAttribute("aria-activedescendant", options[0].id);
    expect(screen.getByRole("status")).toHaveTextContent(/results/);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(screen.getByTestId("where")).toHaveTextContent("/conversation");
  });

  it("moves through results with the arrow keys", async () => {
    renderLauncher();
    act(() => openLauncher());
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "video" } });
    const options = screen.getAllByRole("option");
    expect(options.length).toBeGreaterThan(1);
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(box()).toHaveAttribute("aria-activedescendant", options[1].id);
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    expect(box()).toHaveAttribute("aria-activedescendant", options[0].id);
  });

  it("never lists a feature the person cannot open", async () => {
    navFlags.current = { conversation_v2: false };
    renderLauncher();
    act(() => openLauncher());
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "Someone is talking to me" } });
    expect(screen.queryByRole("option", { name: /Talk with someone/ })).toBeNull();
  });

  it("says so when nothing matches", async () => {
    renderLauncher();
    act(() => openLauncher());
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "zzzz" } });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByRole("status")).toHaveTextContent("Nothing matches");
  });

  it("shows where a setting lives inside a feature", async () => {
    renderLauncher();
    act(() => openLauncher());
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "Make captions bigger" } });
    expect(screen.getAllByRole("option")[0]).toHaveTextContent("Text size at the top");
  });
});
