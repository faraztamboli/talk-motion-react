/**
 * Conversation setup shared by /conversation and Home's one-tap start (Deaf-first WP5-5).
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import {
  LAST_SETUP_KEY,
  PERSONAL,
  chosenLocationValue,
  conversationRequest,
  readLastSetup,
  saveLastSetup,
  startConversation,
} from "./setup";
import ConversationStart from "./pages/ConversationStart";

const api = vi.hoisted(() => ({ createConversation: vi.fn() }));
vi.mock("./api", () => ({ createConversation: api.createConversation }));
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));

const PHARMACY = { id: "loc-1", kind: "venue", name: "Pharmacy" };
const CAFE = { id: "loc-2", kind: "venue", name: "Cafe", private_mode: false };

beforeEach(() => {
  localStorage.clear();
  api.createConversation.mockReset();
});
afterEach(() => localStorage.clear());

describe("the saved setup", () => {
  it("is null until a conversation was started, and refuses anything it does not know", () => {
    expect(readLastSetup()).toBeNull();
    localStorage.setItem(LAST_SETUP_KEY, "{not json");
    expect(readLastSetup()).toBeNull();
    localStorage.setItem(LAST_SETUP_KEY, JSON.stringify({ role: "admin", mode: "same_device" }));
    expect(readLastSetup()).toBeNull();
    saveLastSetup({ role: "partner", mode: "two_device", plainLanguage: true, location: "loc-1" });
    expect(readLastSetup()).toEqual({ role: "partner", mode: "two_device", plainLanguage: true, location: "loc-1" });
  });

  it("keeps only choices, never a name typed for the other person", () => {
    saveLastSetup({ role: "primary", mode: "same_device", plainLanguage: false, location: null, partnerLabel: "Dr Smith" });
    expect(localStorage.getItem(LAST_SETUP_KEY)).not.toContain("Smith");
  });
});

describe("the request", () => {
  it("is the setup page's: plain language, the other person's label on one phone, no location", () => {
    expect(conversationRequest({ role: "primary", mode: "same_device", plainLanguage: true, partnerLabel: " Pharmacist " })).toEqual({
      mode: "same_device",
      owner_role: "primary",
      settings: { plain_language: true, partner_label: "Pharmacist" },
    });
    // two phones: the label is not used
    expect(conversationRequest({ role: "partner", mode: "two_device", plainLanguage: false, partnerLabel: "X" }).settings).toEqual({
      plain_language: false,
    });
  });

  it("uses the person's location: private mode leaves plain language out; a location they left falls back", () => {
    expect(conversationRequest({ role: "primary", mode: "same_device", plainLanguage: true, location: null }, [PHARMACY])).toEqual({
      mode: "same_device",
      owner_role: "primary",
      settings: {},
      location_id: "loc-1",
    });
    expect(conversationRequest({ role: "primary", mode: "same_device", plainLanguage: true, location: "loc-2" }, [PHARMACY, CAFE]))
      .toMatchObject({ settings: { plain_language: true }, location_id: "loc-2" });
    expect(chosenLocationValue("gone", [PHARMACY])).toBe("loc-1");
    expect(chosenLocationValue(PERSONAL, [PHARMACY])).toBe(PERSONAL);
    expect(conversationRequest({ role: "primary", mode: "same_device", location: PERSONAL }, [PHARMACY])).not.toHaveProperty("location_id");
  });

  it("starting says where to go, with the join code and what to start with, and saves only when asked (R-7)", async () => {
    api.createConversation.mockResolvedValue({ id: "c9", join_code: "ABC123", join_code_expires_at: "later" });
    const setup = { role: "primary", mode: "two_device", plainLanguage: false, location: null };
    await startConversation(setup, { locations: [PHARMACY] });
    expect(readLastSetup()).toBeNull();
    const next = await startConversation(setup, { locations: [PHARMACY], startWith: "captions", remember: true });
    expect(next).toEqual({ path: "/conversation/c9", state: { joinCode: "ABC123", expiresAt: "later", startWith: "captions" } });
    expect(readLastSetup()).toEqual({ role: "primary", mode: "two_device", plainLanguage: false, location: "loc-1" });
  });
});

describe("the setup page", () => {
  it("starts what was chosen, and with destinations on remembers it for Home's start button", async () => {
    api.createConversation.mockResolvedValue({ id: "c1", join_code: "XYZ789", join_code_expires_at: "soon" });
    renderWithProviders(
      <Routes>
        <Route path="/conversation" element={<ConversationStart />} />
        <Route path="/conversation/:id" element={<p>conversation page</p>} />
      </Routes>,
      { route: "/conversation", preloadedState: { flags: flagsState({ destinations: true }) } }
    );
    fireEvent.click(screen.getByRole("radio", { name: /Two phones/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(api.createConversation).toHaveBeenCalledWith({ mode: "two_device", owner_role: "primary", settings: { plain_language: false } });
    expect(screen.getByText("conversation page")).toBeTruthy();
    expect(readLastSetup()).toEqual({ role: "primary", mode: "two_device", plainLanguage: false, location: PERSONAL });
  });
});

/** Deaf-first WP7 (TM-COMM-003): what the person will do, not who they are; last choices kept. */
describe("the setup page with the workspace flag", () => {
  const renderPage = (flags) =>
    renderWithProviders(
      <Routes>
        <Route path="/conversation" element={<ConversationStart />} />
        <Route path="/conversation/:id" element={<p>conversation page</p>} />
      </Routes>,
      { route: "/conversation", preloadedState: { flags: flagsState(flags) } }
    );

  it("asks what the person will do; nobody has to say who they are; the server still gets the same roles", async () => {
    api.createConversation.mockResolvedValue({ id: "c1" });
    renderPage({ workspace: true });
    expect(screen.getByText("How will you take part?")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/deaf|hear|can't speak|disab/i);
    expect(screen.getByRole("radio", { name: /I read and type/ }).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /^I speak/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(api.createConversation).toHaveBeenCalledWith({ mode: "same_device", owner_role: "partner", settings: { plain_language: false } });
  });

  it("opens on the choices from last time, says so, and remembers the new ones without `destinations`", async () => {
    saveLastSetup({ role: "partner", mode: "two_device", plainLanguage: true, location: null });
    api.createConversation.mockResolvedValue({ id: "c2" });
    renderPage({ workspace: true });
    expect(screen.getByRole("radio", { name: /^I speak/ }).checked).toBe(true);
    expect(screen.getByRole("radio", { name: /Two phones/ }).checked).toBe(true);
    expect(screen.getByRole("switch", { name: "Plain-language captions" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("note").textContent).toMatch(/choices from last time on this device/);
    fireEvent.click(screen.getByRole("radio", { name: /Just this one/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(api.createConversation).toHaveBeenCalledWith({ mode: "same_device", owner_role: "partner", settings: { plain_language: true } });
    expect(readLastSetup()).toEqual({ role: "partner", mode: "same_device", plainLanguage: true, location: PERSONAL });
  });

  it("with the flag off nothing changes: the old words, the defaults, and nothing is written", async () => {
    saveLastSetup({ role: "partner", mode: "two_device", plainLanguage: true, location: null });
    const before = localStorage.getItem(LAST_SETUP_KEY);
    api.createConversation.mockResolvedValue({ id: "c3" });
    renderPage({});
    expect(screen.getByText("Who is using this phone?")).toBeTruthy();
    expect(screen.getByRole("radio", { name: /I am Deaf or can't speak/ }).checked).toBe(true);
    expect(screen.getByRole("radio", { name: /Just this one/ }).checked).toBe(true);
    expect(screen.queryByRole("note")).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(api.createConversation).toHaveBeenCalledWith({ mode: "same_device", owner_role: "primary", settings: { plain_language: false } });
    expect(localStorage.getItem(LAST_SETUP_KEY)).toBe(before);
  });
});
