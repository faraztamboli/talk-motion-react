/** A page that was left does not take anybody anywhere when its answer comes, and keeps nothing here. */
import React from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";

const api = vi.hoisted(() => ({ createConversation: vi.fn(), joinConversation: vi.fn() }));
vi.mock("./api", async (original) => ({ ...(await original()), ...api }));
vi.mock("../pass/api", () => ({ getPass: async () => ({ card: { version: 1, name: "Ann", methods: [], requests: [], lines: [] }, saved: true, updated_at: null }) }));

import { describeCaptionError } from "../autoCaptions/useAutoCaptions";
import FirstScreen from "../home/FirstScreen";
import PassPage from "../pass/PassPage";
import ConversationStart from "./pages/ConversationStart";
import JoinPage from "./pages/JoinPage";
import { LAST_SETUP_KEY } from "./setup";

function Leave() {
  const navigate = useNavigate();
  return <button onClick={() => navigate("/elsewhere")}>leave</button>;
}
const FLAGS = { conversation_v2: true, destinations: true, workspace: true, communication_pass: true };
function open(Page) {
  return renderWithProviders(
    <>
      <Leave />
      <Routes>
        <Route path="/page" element={<Page />} />
        <Route path="/elsewhere" element={<p>elsewhere</p>} />
        <Route path="*" element={<p>the conversation</p>} />
      </Routes>
    </>,
    { route: "/page", preloadedState: { flags: flagsState(FLAGS), apiAuth: { status: "authenticated", user: { id: "ann", orgs: [] }, error: null } } }
  );
}
function later() {
  let answer;
  const promise = new Promise((r) => { answer = r; });
  return { promise, answer };
}
const press = async (name) => fireEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe.each([
  ["Home", FirstScreen, () => press(/^Start a conversation/), "createConversation", { id: "c1" }],
  ["the page to start one", ConversationStart, () => press(/^Start/), "createConversation", { id: "c1" }],
  ["the Communication Pass", PassPage, () => press("Start a conversation and show the code"), "createConversation", { id: "c1" }],
  [
    "the page to join one", JoinPage,
    async () => {
      fireEvent.change(screen.getByLabelText(/code/i), { target: { value: "ABC234" } });
      fireEvent.change(screen.getByLabelText(/name/i), { target: { value: "Sam" } });
      await press(/^Join/);
    },
    "joinConversation", { conversation_id: "c1", participant_token: "t", participant_id: "p", role: "partner" },
  ],
])("%s", (_, Page, ask, call, result) => {
  it.each([[true, "elsewhere"], [false, "the conversation"]])("left before the answer: %s", async (left, where) => {
    const slow = later();
    api[call].mockReset().mockReturnValue(slow.promise);
    open(Page);
    await ask();
    await waitFor(() => expect(api[call]).toHaveBeenCalledTimes(1));
    if (left) await press("leave");
    await act(async () => slow.answer(result));
    await screen.findByText(where);
    if (left) {
      expect(localStorage.getItem(LAST_SETUP_KEY)).toBeNull();
      expect(sessionStorage).toHaveLength(0);
    }
  });
});

it("an upload that was stopped because the sign-in changed does not speak of the connection", () => {
  expect(describeCaptionError({ status: 0, body: { detail: "session_changed" } }).fallback).toMatch(/sign-in on this page changed/);
  expect(describeCaptionError({ status: 0, body: { detail: "network_error" } }).fallback).toMatch(/connection/);
});
