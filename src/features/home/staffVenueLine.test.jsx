/**
 * W-9: a staff member's one tap starts the conversation for a location (their first venue unless
 * the last setup chose another, chosenLocationValue). Before the tap, Home names that location
 * and says whether its private mode is on, and the conversation is created for exactly that one.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router-dom";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import { resetPreferencesForTests } from "../preferences/store";
import { PERSONAL, saveLastSetup } from "../conversation/setup";
import HomePage from "./HomePage";
import { describeWhere } from "./FirstScreen";

const api = vi.hoisted(() => ({ createConversation: vi.fn() }));
vi.mock("../conversation/api", () => ({ createConversation: api.createConversation }));
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("../../hooks/useProfile", () => ({ default: () => ({ getUserProfile: () => Promise.resolve({ first: "Sam" }) }) }));
vi.mock("../../components/ui/NotificationsPanel", () => ({ default: () => null }));
vi.mock("../teach/ClassroomsPage", () => ({ WaitingBanner: () => null }));
vi.mock("./GettingStarted", () => ({ default: () => <p>getting started list</p>, markTried: () => {} }));
vi.mock("./HomePictures", () => ({
  ContinueBanner: () => null,
  OpenClassesForNewcomers: () => null,
  YourClassrooms: () => null,
  YourCourses: () => null,
  YourVideos: () => null,
}));

const ON = { destinations: true, conversation_v2: true };
const CLINIC = { id: "org-clinic", name: "Northside Clinic", kind: "venue", private_mode: true };
const DESK = { id: "org-desk", name: "Library front desk", kind: "venue", private_mode: false };
const PARENT = { id: "org-parent", name: "Health group", kind: "organization" };
const PRIVATE_ON =
  "For Northside Clinic. Private mode is on: what is said stays on TalkMotion's servers and these phones, and the words are deleted shortly after the conversation ends.";

function StateEcho() {
  const location = useLocation();
  return <p data-testid="opened">{location.pathname}</p>;
}

function renderHome(orgs, { status = "authenticated" } = {}) {
  const apiAuth = { status, user: status === "authenticated" ? { id: "u1", username: "sam", orgs } : null, error: null };
  return renderWithProviders(
    <Routes>
      <Route path="/dashboard" element={<HomePage />} />
      <Route path="*" element={<StateEcho />} />
    </Routes>,
    { route: "/dashboard", preloadedState: { flags: flagsState(ON), apiAuth } }
  );
}

const startButton = () => screen.getByRole("button", { name: "Start a conversation" });
async function tap(button) {
  await act(async () => {
    fireEvent.click(button);
  });
}

beforeEach(() => {
  localStorage.clear();
  resetPreferencesForTests();
  api.createConversation.mockReset();
  api.createConversation.mockResolvedValue({ id: "c9" });
});
afterEach(() => localStorage.clear());

describe("staff see the location and its private mode before one tap (W-9)", () => {
  it("nothing saved: names their first venue and that private mode is on, and starts it there", async () => {
    renderHome([PARENT, CLINIC, DESK]);
    expect(screen.getByRole("note")).toHaveTextContent(PRIVATE_ON);
    // Read out with the button, not only shown next to it.
    expect(startButton()).toHaveAccessibleDescription(
      `Uses this phone, shared; you read and type; starts with captions. ${PRIVATE_ON}`
    );
    await tap(startButton());
    expect(api.createConversation).toHaveBeenCalledWith(
      expect.objectContaining({ location_id: "org-clinic", settings: {} }) // private: no plain language
    );
  });

  it("a venue with private mode off says so", async () => {
    saveLastSetup({ role: "primary", mode: "same_device", plainLanguage: false, location: "org-desk" });
    renderHome([CLINIC, DESK]);
    expect(screen.getByRole("note")).toHaveTextContent("For Library front desk. Private mode is off at this location.");
    await tap(startButton());
    expect(api.createConversation).toHaveBeenCalledWith(expect.objectContaining({ location_id: "org-desk" }));
  });

  it("last setup was 'just me': says it is not for a location, and sends none", async () => {
    saveLastSetup({ role: "primary", mode: "same_device", plainLanguage: false, location: PERSONAL });
    renderHome([CLINIC]);
    expect(screen.getByRole("note")).toHaveTextContent("For you, not for a location.");
    await tap(startButton());
    expect(api.createConversation.mock.calls[0][0]).not.toHaveProperty("location_id");
  });

  it("a saved location they no longer belong to: names the one the tap will really use", async () => {
    saveLastSetup({ role: "primary", mode: "same_device", plainLanguage: false, location: "org-gone" });
    renderHome([DESK, CLINIC]);
    expect(screen.getByRole("note")).toHaveTextContent("For Library front desk. Private mode is off at this location.");
    await tap(startButton());
    expect(api.createConversation).toHaveBeenCalledWith(expect.objectContaining({ location_id: "org-desk" }));
  });

  it("Live captions starts the same conversation and carries the same line", async () => {
    renderHome([CLINIC]);
    const live = within(screen.getByRole("list", { name: "Quick ways in" })).getByRole("button", { name: /Live captions/ });
    expect(live).toHaveAccessibleDescription(PRIVATE_ON);
    await tap(live);
    expect(api.createConversation).toHaveBeenCalledWith(expect.objectContaining({ location_id: "org-clinic" }));
  });

  it("not staff (no venues, or only a parent organisation): no location line", () => {
    renderHome([PARENT]);
    expect(screen.queryByRole("note")).toBeNull();
    expect(startButton()).toHaveAccessibleDescription("Uses this phone, shared; you read and type; starts with captions.");
  });

  it("without an API sign-in nothing is promised about a location", () => {
    renderHome([CLINIC], { status: "idle" });
    expect(screen.queryByText(/Northside Clinic/)).toBeNull();
    expect(screen.getByText("You will be asked to sign in first.")).toBeTruthy();
  });

  it("describeWhere: null without venues; private unless the venue turned it off", () => {
    const setup = { role: "primary", mode: "same_device", plainLanguage: false, location: null };
    expect(describeWhere(setup, [])).toBeNull();
    expect(describeWhere(setup, [{ id: "v", name: "V", kind: "venue" }])).toMatch(/^For V\. Private mode is on/);
    expect(describeWhere(setup, [{ id: "v", name: "V", kind: "venue", private_mode: false }])).toBe(
      "For V. Private mode is off at this location."
    );
  });
});
