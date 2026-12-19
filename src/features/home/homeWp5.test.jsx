/**
 * Deaf-first WP5 Home (flag `destinations`): first screen and one-tap start (TM-HOME-001, 004),
 * Used recently and interest rows (TM-HOME-002, TM-DISC-005), no invented activity (TM-HOME-003),
 * optional onboarding editable on Me (TM-ONB-001). With the flag off Home is unchanged.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { Route, Routes, useLocation } from "react-router-dom";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import { getPreferences, resetPreferencesForTests, setPreference } from "../preferences/store";
import { LAST_SETUP_KEY, saveLastSetup } from "../conversation/setup";
import HomePage from "./HomePage";
import HomeSetupPage from "./HomeSetupPage";
import { QUICK_WAYS, describeSetup } from "./FirstScreen";
import { RECENT_KEY, featureForPath, readRecent, recordVisit, RecentTracker, withVisit, MAX_RECENT } from "./recent";
import { USES, THEIR_WORDS, START_WITH, answersToChanges } from "./onboarding";
import { FAVOURITES_KEY } from "../destinations/favourites";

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

function StateEcho() {
  const location = useLocation();
  return <p data-testid="opened">{JSON.stringify({ path: location.pathname, state: location.state })}</p>;
}

const API_SESSION = { status: "authenticated", user: { id: "u1", username: "sam", orgs: [] }, error: null };

function renderHome(flags = ON, { apiAuth = API_SESSION } = {}) {
  return renderWithProviders(
    <Routes>
      <Route path="/dashboard" element={<HomePage />} />
      <Route path="*" element={<StateEcho />} />
    </Routes>,
    { route: "/dashboard", preloadedState: { flags: flagsState(flags), apiAuth } }
  );
}

const opened = () => JSON.parse(screen.getByTestId("opened").textContent);

beforeEach(() => {
  localStorage.clear();
  resetPreferencesForTests();
  api.createConversation.mockReset();
});
afterEach(() => localStorage.clear());

describe("first screen (WP5-1, TM-HOME-001)", () => {
  it("starts with Start a conversation, then the quick ways in the required order", () => {
    renderHome();
    const start = screen.getByRole("button", { name: "Start a conversation" });
    const ways = within(screen.getByRole("list", { name: "Quick ways in" })).getAllByRole("button");
    expect(ways.map((b) => b.querySelector(".tm-task__label").textContent)).toEqual([
      "Live captions",
      "Type to speak",
      "Sign recognition",
      "Understand a document",
    ]);
    // Nothing comes between the greeting and the start button.
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(start.compareDocumentPosition(screen.getByRole("heading", { name: "Make Home yours" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("link", { name: "Set up differently" })).toHaveAttribute("href", "/conversation");
    expect(screen.queryByText("getting started list")).toBeNull(); // replaced by the questions
  });

  it("offers only what this person can open (TM-INV-014)", () => {
    renderHome({ destinations: true });
    expect(screen.queryByRole("button", { name: "Start a conversation" })).toBeNull();
    const ways = within(screen.getByRole("list", { name: "Quick ways in" })).getAllByRole("button");
    expect(ways.map((b) => b.querySelector(".tm-task__label").textContent)).toEqual(["Sign recognition"]);
  });

  it("every quick way names a registry feature", () => {
    for (const way of QUICK_WAYS) expect(way.feature).toBeTruthy();
  });
});

describe("one-tap start (WP5-5, TM-HOME-004)", () => {
  it("with nothing saved: this phone, the person reading, starting with captions", async () => {
    api.createConversation.mockResolvedValue({ id: "c1" });
    renderHome();
    // Never promises listening: the microphone waits for the person's tap (R-2).
    expect(screen.getByText("Uses this phone, shared; you read and type; starts with captions.")).toBeTruthy();
    expect(screen.queryByText(/listening/i)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start a conversation" }));
    });
    expect(api.createConversation).toHaveBeenCalledWith({ mode: "same_device", owner_role: "primary", settings: { plain_language: false } });
    expect(opened()).toEqual({ path: "/conversation/c1", state: { startWith: "captions" } });
  });

  it("uses the last setup and the chosen start, and says so before the tap", async () => {
    saveLastSetup({ role: "partner", mode: "two_device", plainLanguage: true, location: null });
    setPreference("communication.start_mode", "phrases");
    api.createConversation.mockResolvedValue({ id: "c2", join_code: "ABC123", join_code_expires_at: "t" });
    renderHome();
    const start = screen.getByRole("button", { name: "Start a conversation" });
    expect(start).toHaveAccessibleDescription("Uses two phones (you get a code to share); you speak; starts with my saved phrases.");
    await act(async () => {
      fireEvent.click(start);
    });
    expect(api.createConversation).toHaveBeenCalledWith({ mode: "two_device", owner_role: "partner", settings: { plain_language: true } });
    expect(opened().state).toEqual({ joinCode: "ABC123", expiresAt: "t", startWith: "phrases" });
  });

  it("Live captions always starts listening; the other quick ways open their page", async () => {
    setPreference("communication.start_mode", "type");
    api.createConversation.mockResolvedValue({ id: "c3" });
    renderHome();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Live captions/ }));
    });
    expect(opened().state).toEqual({ startWith: "captions" });
  });

  it("Understand a document opens its page", () => {
    renderHome();
    fireEvent.click(screen.getByRole("button", { name: /Understand a document/ }));
    expect(opened().path).toBe("/explain");
    expect(api.createConversation).not.toHaveBeenCalled();
  });

  it("says when the conversation could not start, and the buttons work again", async () => {
    api.createConversation.mockRejectedValue(new Error("Network error"));
    renderHome();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start a conversation" }));
    });
    expect(screen.getByText("Network error")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start a conversation" })).not.toBeDisabled();
  });

  it("describes every start choice", () => {
    for (const c of START_WITH) expect(describeSetup({ role: "primary", mode: "same_device" }, c.value)).toContain(c.label.toLowerCase());
  });
});

describe("optional questions (WP5-5, TM-ONB-001)", () => {
  it("ask nothing about hearing, health or identity", () => {
    const words = [...USES, ...THEIR_WORDS, ...START_WITH].map((c) => `${c.label} ${c.help}`).join(" ");
    expect(words).not.toMatch(/deaf|hearing|hard of|diagnos|health|disab|impair/i);
  });

  it("can be skipped, say where to answer later, and never come back", () => {
    const first = renderHome();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(getPreferences().onboarding.state).toBe("skipped");
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Skipped. You can answer the questions any time in Me");
    expect(document.activeElement).toBe(status);
    first.unmount();
    renderHome();
    expect(screen.queryByRole("heading", { name: "Make Home yours" })).toBeNull();
    // skipped: communication first, and the other things to do are still there
    expect(screen.getByRole("navigation", { name: "More things to do" })).toBeTruthy();
  });

  it("answers set the interests, how words show and how a conversation starts", () => {
    renderHome({ ...ON, sign_input: false });
    fireEvent.click(screen.getByRole("button", { name: "Answer 3 questions" }));
    expect(screen.queryByRole("radio", { name: /Signing to the camera/ })).toBeNull(); // sign input off
    fireEvent.click(screen.getByRole("checkbox", { name: /Learn to sign/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Help the community/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Captions and a signing avatar/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Typing my reply/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save my answers" }));
    const prefs = getPreferences();
    expect(prefs.interests).toEqual(["learn", "community"]);
    expect(prefs.onboarding).toMatchObject({ state: "done", goals: ["learn"] });
    expect(prefs.communication).toMatchObject({ their_words: "avatar", start_mode: "type" });
    expect(document.activeElement).toBe(screen.getByRole("status"));
    // Home now has a row for each interest, and no catch-all list.
    expect(screen.getByRole("region", { name: "Learning to sign" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Community" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Making videos" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "More things to do" })).toBeNull();
    expect(screen.getByText(/starts with typing my reply/)).toBeTruthy();
  });

  it("offer signing to the camera only where sign input is on", () => {
    renderHome({ ...ON, sign_input: true });
    fireEvent.click(screen.getByRole("button", { name: "Answer 3 questions" }));
    expect(screen.getByRole("radio", { name: /Signing to the camera/ })).toBeTruthy();
  });

  it("can be changed later on Me (/me/start)", () => {
    setPreference("interests", ["create"]);
    setPreference("communication.start_mode", "phrases");
    renderWithProviders(<HomeSetupPage />, { preloadedState: { flags: flagsState(ON) } });
    expect(screen.getByRole("checkbox", { name: /Make captioned videos/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /My saved phrases/ })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: /Make captioned videos/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Teach a class/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(getPreferences().interests).toEqual(["teach"]);
    expect(getPreferences().onboarding.goals).toEqual(["teach"]);
    expect(screen.getByRole("status")).toHaveTextContent("Saved.");
  });

  it("turn answers into one change", () => {
    expect(answersToChanges({ uses: ["community", "communicate"], theirWords: "captions", startWith: "captions" })).toEqual({
      interests: ["communicate", "community"],
      "onboarding.goals": ["communicate"],
      "communication.their_words": "captions",
      "communication.start_mode": "captions",
      "onboarding.state": "done",
    });
  });
});

describe("Used recently (WP5-2, TM-DISC-005)", () => {
  it("keeps feature ids only, newest first, no repeats, at most six", () => {
    expect(featureForPath("/conversation/123")?.id).toBe("conversation");
    expect(featureForPath("/conversation/speaking")?.id).toBe("speaking-for-me");
    expect(featureForPath("/video-subtitles/designer?video=9")?.id).toBe("make-video");
    expect(featureForPath("/dashboard")).toBeNull();
    expect(featureForPath("/join/ABC123")).toBeNull();
    recordVisit("/conversation/123");
    recordVisit("/explain");
    recordVisit("/conversation/456");
    expect(readRecent()).toEqual(["conversation", "explain"]);
    expect(localStorage.getItem(RECENT_KEY)).not.toMatch(/123|456/);
    let ids = [];
    for (const id of ["a", "b", "c", "d", "e", "f", "g"]) ids = withVisit(ids, id);
    expect(ids).toHaveLength(MAX_RECENT);
    expect(ids[0]).toBe("g");
  });

  it("are noted only with the destinations flag", () => {
    const seen = (flags, route) =>
      renderWithProviders(<RecentTracker />, { route, preloadedState: { flags: flagsState(flags) } });
    seen({ conversation_v2: true }, "/explain").unmount();
    expect(readRecent()).toEqual([]);
    seen(ON, "/explain");
    expect(readRecent()).toEqual(["explain"]);
  });

  it("show names (not pinned ones), can be cleared, and show nothing for a new account", () => {
    const empty = renderHome();
    expect(screen.queryByRole("region", { name: "Used recently" })).toBeNull();
    empty.unmount();
    localStorage.setItem(RECENT_KEY, JSON.stringify(["explain", "learn", "translate"]));
    localStorage.setItem(FAVOURITES_KEY, JSON.stringify(["learn"]));
    renderHome();
    const row = screen.getByRole("region", { name: "Used recently" });
    expect(within(row).getAllByRole("link").map((a) => a.textContent)).toEqual(["Understand a letter or form", "Translate signs and speech"]);
    fireEvent.click(within(row).getByRole("button", { name: "Clear this list" }));
    expect(screen.queryByRole("region", { name: "Used recently" })).toBeNull();
    expect(localStorage.getItem(RECENT_KEY)).toBeNull();
  });
});

describe("with the destinations flag off", () => {
  it("Home is as before: the cards and Getting started, no first screen or questions", () => {
    localStorage.setItem(LAST_SETUP_KEY, JSON.stringify({ role: "primary", mode: "same_device" }));
    renderHome({ conversation_v2: true });
    expect(screen.getByRole("navigation", { name: "Things you can do" })).toBeTruthy();
    expect(screen.getByText("getting started list")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start a conversation" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Make Home yours" })).toBeNull();
  });
});

describe("signed in to the classic server only (R-4)", () => {
  const NO_API = { status: "unavailable", user: null, error: null };

  it("one tap does not post without an API sign-in: it opens the setup page, which asks to sign in", async () => {
    renderHome(ON, { apiAuth: NO_API });
    const start = screen.getByRole("button", { name: "Start a conversation" });
    expect(start).toHaveAccessibleDescription(/sign in first/i);
    await act(async () => {
      fireEvent.click(start);
    });
    expect(api.createConversation).not.toHaveBeenCalled();
    expect(opened().path).toBe("/conversation");
    expect(screen.queryByText(/Missing bearer token/)).toBeNull();
  });

  it("Live captions does the same", async () => {
    renderHome(ON, { apiAuth: NO_API });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Live captions/ }));
    });
    expect(api.createConversation).not.toHaveBeenCalled();
    expect(opened().path).toBe("/conversation");
  });
});

describe("the optional questions by keyboard (R-5)", () => {
  it("opening them moves focus to the first question, not to the page body", () => {
    renderHome();
    const answer = screen.getByRole("button", { name: "Answer 3 questions" });
    answer.focus();
    fireEvent.click(answer);
    expect(document.activeElement).not.toBe(document.body);
    const firstQuestion = screen.getByRole("group", { name: /1\. What would you like to use TalkMotion for/ });
    expect(firstQuestion.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(within(firstQuestion).getAllByRole("checkbox")[0]);
  });
});
