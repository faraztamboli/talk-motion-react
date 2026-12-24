/**
 * The guest join page asks what the person will do, not who they are (Deaf-first WP7,
 * TM-COMM-003). The role sent to the server is unchanged.
 */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import JoinPage from "./pages/JoinPage";

const api = vi.hoisted(() => ({ joinConversation: vi.fn() }));
vi.mock("./api", () => ({ joinConversation: api.joinConversation }));

const renderJoin = (flags) =>
  renderWithProviders(
    <Routes>
      <Route path="/c/:code" element={<JoinPage />} />
      <Route path="/join/live/:id" element={<p>joined</p>} />
    </Routes>,
    { route: "/c/ABC123", preloadedState: { flags: flagsState(flags) } }
  );

const join = async (name) => {
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: name } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
  });
  // antd validates the form asynchronously before it calls onFinish
  await vi.waitFor(() => expect(api.joinConversation).toHaveBeenCalled());
};

beforeEach(() => {
  sessionStorage.clear();
  api.joinConversation.mockReset();
  api.joinConversation.mockResolvedValue({ conversation_id: "c1", participant_token: "t", participant_id: "p", role: "primary" });
});

describe("the join page", () => {
  it("has one level 1 heading", () => {
    renderJoin({});
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Join a conversation"]);
  });

  it("with the workspace flag: functional words with a line of help each, and the same role values", async () => {
    renderJoin({ workspace: true });
    expect(screen.getByText("How will you take part?")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/deaf|hear|can't speak|disab/i);
    // the person joining is most often the one who speaks
    expect(screen.getByRole("radio", { name: /^I speak/ }).checked).toBe(true);
    expect(screen.getByText("I talk, and my words appear as captions.")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /I read and type/ }));
    await join("Sam");
    expect(api.joinConversation).toHaveBeenCalledWith({ joinCode: "ABC123", displayName: "Sam", role: "primary" });
  });

  it("with the flag off: the words as before", async () => {
    renderJoin({});
    expect(screen.getByText("Who is using this phone?")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "I can hear and speak" }).checked).toBe(true);
    await join("Pat");
    expect(api.joinConversation).toHaveBeenCalledWith({ joinCode: "ABC123", displayName: "Pat", role: "partner" });
  });
});
