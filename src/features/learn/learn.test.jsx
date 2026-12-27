import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import LearnPage from "./LearnPage";
import { buildSession, dueCount, setStats } from "./schedule";

const api = vi.hoisted(() => ({
  getSets: vi.fn(),
  getProgress: vi.fn(),
  recordPractice: vi.fn(),
  resetProgress: vi.fn(),
}));
vi.mock("./api", () => api);
vi.mock("./MirrorCamera", () => ({ default: () => <div>camera on</div> }));
// Without the lessons (flag lesson_player, WP19; lesson.test.jsx has them).
vi.mock("../../hooks/useFlag", () => ({ default: () => false }));
// Related links read flags from the store; they have their own test (destinations/related.test.jsx).
vi.mock("../destinations/RelatedActions", () => ({ default: () => null }));
vi.mock("../destinations/Suggestion", () => ({ default: ({ id }) => <p>suggestion {id}</p> }));

const v = (w) => [{ url: `https://video.talk-motion.com/video/${w}.mp4`, concept: w }];
const SETS = [
  {
    key: "mealtime",
    title: "Mealtime",
    intro: "Meals happen every day.",
    words: [
      { word: "milk", tip: "Sign it each time.", videos: v("milk") },
      { word: "more", tip: "Wait a moment.", videos: v("more") },
      { word: "cookie", tip: "A favourite food.", videos: [] },
    ],
  },
  {
    key: "family",
    title: "Family and people",
    intro: "Name the people.",
    words: [{ word: "mom", tip: "Every time.", videos: v("mother") }],
  },
];
const NOW = Date.parse("2026-12-01T12:00:00Z");
const past = "2026-11-30T12:00:00Z";
const future = "2026-12-05T12:00:00Z";

describe("schedule", () => {
  const progress = [
    { word: "more", box: 1, due_at: past, learned: false },
    { word: "milk", box: 3, due_at: future, learned: true },
  ];

  it("puts due signs first, then new ones, and skips signs without a video", () => {
    expect(buildSession(SETS, progress, { now: NOW }).map((w) => w.word)).toEqual(["more", "mom"]);
    expect(buildSession(SETS, [], { now: NOW }).map((w) => w.word)).toEqual(["milk", "more", "mom"]);
    expect(buildSession(SETS, [], { now: NOW, setKey: "family" }).map((w) => w.word)).toEqual(["mom"]);
    expect(dueCount(SETS, progress, NOW)).toBe(1);
  });

  it("counts learned signs per set out of the playable ones", () => {
    expect(setStats(SETS[0], progress)).toEqual({ total: 2, learned: 1, started: 2 });
  });
});

describe("LearnPage", () => {
  afterEach(() => vi.clearAllMocks());

  it("practices today's signs with the person's own rating", async () => {
    api.getSets.mockResolvedValue({ sets: SETS, tips: ["Sign while you talk."] });
    api.getProgress.mockResolvedValue({ items: [] });
    api.recordPractice.mockResolvedValue({});
    render(
      <MemoryRouter>
        <LearnPage />
      </MemoryRouter>
    );
    expect(await screen.findByText("Mealtime")).toBeTruthy();
    expect(screen.queryByText("suggestion watch-signed-videos")).toBeNull();
    expect(screen.getByText(/More signs in this set when their videos are ready/)).toBeTruthy();
    expect(screen.getByText(/does not grade your signing/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Practice now \(3\)/ }));
    expect(screen.getByText("milk")).toBeTruthy();
    expect(screen.getByLabelText("Sign video").getAttribute("src")).toContain("milk.mp4");

    fireEvent.click(screen.getByRole("button", { name: /Sign along with my camera/ }));
    expect(screen.getByText("camera on")).toBeTruthy();
    expect(screen.getByText(/Nothing is recorded or sent/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /I've got it/ }));
    await waitFor(() => expect(api.recordPractice).toHaveBeenCalledWith("milk", "got_it"));
    expect(await screen.findByText("more")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Practice again/ }));
    await waitFor(() => expect(api.recordPractice).toHaveBeenCalledWith("more", "again"));
    fireEvent.click(await screen.findByRole("button", { name: /I've got it/ }));
    expect(await screen.findByText("Practice done")).toBeTruthy();
    // The "real videos" tip comes only after a finished session (WP4-R4), never on arrival.
    expect(screen.queryByText("suggestion watch-signed-videos")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to my signs" }));
    expect(await screen.findByText("suggestion watch-signed-videos")).toBeTruthy();
  });

  it("says so when the dictionary is down", async () => {
    api.getSets.mockRejectedValue(new Error("The sign dictionary is unavailable"));
    api.getProgress.mockResolvedValue({ items: [] });
    render(
      <MemoryRouter>
        <LearnPage />
      </MemoryRouter>
    );
    expect(await screen.findByText("The sign dictionary is unavailable")).toBeTruthy();
  });
});
