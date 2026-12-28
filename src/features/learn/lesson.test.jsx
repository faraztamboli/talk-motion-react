/**
 * Lessons (Deaf-first WP19, flag `lesson_player`): one sign at a time, the place kept, nothing
 * judged and nothing demanded.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { envDefaults } from "../../config/flags";
import flagsReducer from "../../app/features/flagsSlice";
import { ApiError } from "../../api/http";
import "../videoSubtitles/testI18n";
import LearnPage from "./LearnPage";
import LessonPage from "./LessonPage";
import { lessonToGoOnWith, placeIn, placeKeeper } from "./lessons";

const api = vi.hoisted(() => ({
  getSets: vi.fn(), getProgress: vi.fn(), recordPractice: vi.fn(), resetProgress: vi.fn(), getPlaces: vi.fn(), keepPlace: vi.fn(),
}));
vi.mock("./api", () => api);
vi.mock("./MirrorCamera", () => ({ default: () => <div>camera on</div> }));
vi.mock("../destinations/RelatedActions", () => ({ default: () => null }));
vi.mock("../destinations/Suggestion", () => ({ default: () => null }));

const v = (w) => [{ url: `https://video.talk-motion.com/video/${w}.mp4`, concept: w }];
const sign = (word, has = true) => ({ word, tip: `When to sign ${word}.`, videos: has ? v(word) : [] });
const MEAL = { key: "mealtime", title: "Mealtime", intro: "Meals.", words: [sign("milk"), sign("cookie", false), sign("more"), sign("hot")] };
const FAMILY = { key: "family", title: "Family", intro: "People.", words: [sign("mom"), sign("dad")] };
const place = (lesson, word, finished = false) => ({ lesson, word, finished, updated_at: "2026-12-26T10:00:00Z" });

const button = (name) => screen.getByRole("button", { name });
const at = async (path, { on = true } = {}) => {
  const store = configureStore({
    reducer: { flags: flagsReducer },
    preloadedState: { flags: { ...flagsReducer(undefined, { type: "x" }), values: { ...envDefaults({}), lesson_player: on } } },
  });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/learn" element={<LearnPage />} />
          <Route path="/learn/lesson/:lessonKey" element={<LessonPage />} />
        </Routes>
      </MemoryRouter>
    </Provider>
  );
};
const signShown = (word) => screen.findByRole("heading", { level: 2, name: word });

let play;
beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.getSets.mockResolvedValue({ sets: [MEAL, FAMILY], tips: [] });
  api.getProgress.mockResolvedValue({ items: [] });
  api.getPlaces.mockResolvedValue({ items: [] });
  api.keepPlace.mockResolvedValue({});
  api.recordPractice.mockResolvedValue({});
  play = vi.spyOn(window.HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(window.HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("data-motion");
  delete window.HTMLElement.prototype.scrollIntoView; // jsdom has none
});

describe("where a person is", () => {
  it("is the sign, also when the lesson has changed", () => {
    expect(placeIn(MEAL, [])).toMatchObject({ index: 0, state: "new" });
    expect(placeIn(MEAL, [place("mealtime", "more")])).toMatchObject({ index: 1, state: "open" });
    // its video is gone: the next sign that has one, or the nearest before it when there is none after it (R95-L1)
    expect(placeIn(MEAL, [place("mealtime", "cookie")])).toMatchObject({ index: 1, state: "open" });
    expect(placeIn({ ...MEAL, words: [sign("milk"), sign("hot", false)] }, [place("mealtime", "hot")])).toMatchObject({ index: 0 });
    expect(placeIn({ ...MEAL, words: [sign("milk"), sign("more"), sign("hot", false)] }, [place("mealtime", "hot")])).toMatchObject({ index: 1, state: "open" });
    expect(placeIn(MEAL, [place("mealtime", "hot", true)])).toMatchObject({ index: 0, state: "finished" });
  });

  it("goes on with the lesson opened last that is not finished", () => {
    const sets = [MEAL, FAMILY];
    expect(lessonToGoOnWith(sets, [])).toBeNull();
    expect(lessonToGoOnWith(sets, [place("family", "dad", true), place("gone", "x"), place("mealtime", "hot")])).toMatchObject({
      set: { key: "mealtime" }, index: 2,
    });
    expect(lessonToGoOnWith([{ ...MEAL, words: [sign("milk", false)] }], [place("mealtime", "milk")])).toBeNull();
  });

  it("is sent one at a time, and the last one wins", async () => {
    const sent = [];
    const answers = [];
    const kept = vi.fn();
    const keep = placeKeeper((p) => { sent.push(p); return new Promise((ok, no) => { answers.push({ ok, no }); }); }, kept);
    keep(1);
    keep(2);
    keep(3);
    expect(sent).toEqual([1]);
    await act(async () => answers[0].no(new Error("lost")));
    expect(sent).toEqual([1, 3]);
    expect(kept).not.toHaveBeenCalled(); // the lost one does not matter: a later one is on its way
    await act(async () => answers[1].ok());
    expect(kept.mock.calls).toEqual([[true]]);
  });
});

describe("a lesson", () => {
  it("opens at the sign the person was at, and keeps every step", async () => {
    api.getPlaces.mockResolvedValue({ items: [place("mealtime", "more")] });
    await at("/learn/lesson/mealtime");
    expect(await signShown("more")).not.toHaveFocus(); // the page has just opened: it is read from its top
    expect(screen.queryByText(/could not find out where you were/)).toBeNull();
    expect(screen.getByText("Sign 2 of 3")).toBeInTheDocument();
    expect(screen.getByText("When to sign more.")).toBeInTheDocument();
    expect(screen.getByText(/You decide; TalkMotion does not judge your signing/)).toBeInTheDocument();
    fireEvent.click(button("Next sign"));
    const hot = await signShown("hot");
    await waitFor(() => expect(hot).toHaveFocus());
    await waitFor(() => expect(api.keepPlace).toHaveBeenLastCalledWith("mealtime", "hot", false));
    expect(api.recordPractice).not.toHaveBeenCalled(); // going on says nothing about the sign
    fireEvent.click(button("Previous sign"));
    await signShown("more");
    await waitFor(() => expect(api.keepPlace).toHaveBeenLastCalledWith("mealtime", "more", false));
  });

  it("leaves out a sign without a video, and says the end is the end", async () => {
    const shown = [];
    window.HTMLElement.prototype.scrollIntoView = function scrolled() { shown.push(this.className); };
    await at("/learn/lesson/mealtime");
    await signShown("milk");
    expect(button("Previous sign")).toBeDisabled();
    fireEvent.click(button("Next sign"));
    await signShown("more");
    fireEvent.click(button("Next sign"));
    await signShown("hot");
    fireEvent.click(button("Finish the lesson"));
    const end = await screen.findByRole("heading", { name: "You are at the end of this lesson" });
    await waitFor(() => expect(end).toHaveFocus());
    expect(shown).toEqual(["learn-page lesson-page"]); // from its top: the name and the way back
    await waitFor(() => expect(api.keepPlace).toHaveBeenLastCalledWith("mealtime", "hot", true));
    expect(screen.queryByText(/Signs you/)).toBeNull(); // nothing was said about any sign
    fireEvent.click(button("Start this lesson again"));
    await signShown("milk");
    await waitFor(() => expect(api.keepPlace).toHaveBeenLastCalledWith("mealtime", "milk", false));
  });

  it("what the person says goes to the practice, and only those signs come again", async () => {
    await at("/learn/lesson/mealtime");
    await signShown("milk");
    fireEvent.click(button("I've got it"));
    await signShown("more");
    fireEvent.click(button("Practice again"));
    await signShown("hot");
    expect(api.recordPractice.mock.calls).toEqual([["milk", "got_it"], ["more", "again"]]);
    fireEvent.click(button("Finish the lesson"));
    await screen.findByText("Signs you said you've got: milk");
    expect(screen.getByText("Signs you want to practice again: more")).toBeInTheDocument();
    await waitFor(() => expect(api.keepPlace).toHaveBeenLastCalledWith("mealtime", "hot", true));
    const steps = api.keepPlace.mock.calls.length;
    fireEvent.click(button("Go through these again"));
    await signShown("more");
    expect(screen.getByText("Sign 1 of 1")).toBeInTheDocument();
    expect(api.keepPlace).toHaveBeenCalledTimes(steps); // the lesson stays finished
    fireEvent.click(button("Finish the lesson"));
    fireEvent.click(await screen.findByRole("button", { name: "Start this lesson again" }));
    await signShown("milk");
    expect(screen.getByText("Sign 1 of 3")).toBeInTheDocument(); // all of them, not only that one
  });

  it("while an answer is being saved nothing else can be pressed", async () => {
    let saved;
    api.recordPractice.mockReturnValue(new Promise((ok) => { saved = ok; }));
    await at("/learn/lesson/mealtime");
    await signShown("milk");
    fireEvent.click(button("I've got it"));
    ["I've got it", "Practice again", "Next sign"].forEach((name) => expect(button(name)).toBeDisabled());
    await act(async () => saved({}));
    await signShown("more");
    ["I've got it", "Practice again", "Next sign"].forEach((name) => expect(button(name)).toBeEnabled());
  });

  it("an answer that was not saved is said, and the sign stays", async () => {
    api.recordPractice.mockRejectedValue(new ApiError(500, {}));
    await at("/learn/lesson/mealtime");
    await signShown("milk");
    fireEvent.click(button("I've got it"));
    expect(await screen.findByRole("alert")).toHaveTextContent("That was not saved.");
    expect(screen.getByRole("heading", { level: 2, name: "milk" })).toBeInTheDocument();
    fireEvent.click(button("Next sign"));
    await signShown("more");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a place that cannot be kept is said, and the lesson goes on", async () => {
    api.keepPlace.mockRejectedValue(new ApiError(500, {}));
    await at("/learn/lesson/mealtime");
    await signShown("milk");
    fireEvent.click(button("Next sign"));
    await screen.findByText(/could not keep your place/);
    api.keepPlace.mockResolvedValue({});
    fireEvent.click(button("Next sign"));
    await signShown("hot");
    await waitFor(() => expect(screen.queryByText(/could not keep your place/)).toBeNull());
  });

  it("when it is not known where the person was, it says so and does not put them back to the first sign", async () => {
    api.getPlaces.mockRejectedValue(new Error("no answer"));
    await at("/learn/lesson/mealtime");
    await signShown("milk");
    await act(async () => {});
    expect(screen.getByText(/could not find out where you were/)).toBeInTheDocument();
    expect(api.keepPlace).not.toHaveBeenCalled(); // they may have been further on
    fireEvent.click(button("Next sign"));
    await signShown("more");
    await waitFor(() => expect(api.keepPlace.mock.calls).toEqual([["mealtime", "more", false]]));
    expect(screen.queryByText(/could not find out where you were/)).toBeNull();
  });

  it("opening a finished lesson leaves it finished until the person goes on (R95-L2)", async () => {
    api.getPlaces.mockResolvedValue({ items: [place("mealtime", "hot", true)] });
    await at("/learn/lesson/mealtime");
    await signShown("milk");
    await act(async () => {});
    expect(api.keepPlace).not.toHaveBeenCalled();
    fireEvent.click(button("Next sign"));
    await waitFor(() => expect(api.keepPlace.mock.calls).toEqual([["mealtime", "more", false]]));
  });

  it("no such lesson, no videos and no answer are three different sentences", async () => {
    await at("/learn/lesson/space");
    await screen.findByRole("heading", { name: "This lesson is not there" });
    expect(api.keepPlace).not.toHaveBeenCalled();
  });
  it("no videos", async () => {
    api.getSets.mockResolvedValue({ sets: [{ ...MEAL, words: [sign("milk", false)] }] });
    await at("/learn/lesson/mealtime");
    await screen.findByText(/sign videos are not available right now/);
    expect(api.keepPlace).not.toHaveBeenCalled();
  });
  it("no answer", async () => {
    api.getSets.mockRejectedValueOnce(new Error("Failed to fetch"));
    await at("/learn/lesson/mealtime");
    await screen.findByText(/TalkMotion did not answer/);
    fireEvent.click(button("Try again"));
    await signShown("milk");
  });
});

describe("the video", () => {
  const video = () => screen.getByLabelText("Sign video: milk");
  const open = async () => {
    await at("/learn/lesson/mealtime");
    await signShown("milk");
  };

  it("plays once, not in a loop, and again when asked", async () => {
    await open();
    expect(video()).toHaveAttribute("autoplay");
    expect(video()).not.toHaveAttribute("loop");
    expect(video().muted).toBe(true);
    fireEvent.play(video());
    expect(button("Pause")).toBeInTheDocument();
    fireEvent.click(button("Pause"));
    expect(window.HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    fireEvent.pause(video());
    expect(button("Play")).toBeInTheDocument();
    fireEvent.ended(video());
    video().currentTime = 2;
    fireEvent.click(button("Play again"));
    expect(video().currentTime).toBe(0);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("does not start by itself for someone who asked for less movement", async () => {
    document.documentElement.setAttribute("data-motion", "on");
    await open();
    expect(video()).not.toHaveAttribute("autoplay");
    expect(button("Play")).toBeInTheDocument();
  });

  it("nor when the device asks for less movement", async () => {
    const before = window.matchMedia;
    window.matchMedia = (query) => ({ matches: query === "(prefers-reduced-motion: reduce)", addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
    try {
      await open();
      expect(video()).not.toHaveAttribute("autoplay");
    } finally {
      window.matchMedia = before;
    }
  });

  it("a browser that refuses to play leaves the button as it was", async () => {
    // A refusal nobody takes care of is an unhandled error, and fails the whole run.
    play.mockImplementation(() => Promise.reject(new DOMException("no", "NotAllowedError")));
    await open();
    fireEvent.click(button("Play"));
    await act(async () => {});
    expect(play).toHaveBeenCalledTimes(1);
    expect(button("Play")).toBeInTheDocument();
  });

  it("slow and mirrored stay so for the next sign", async () => {
    await open();
    fireEvent.click(screen.getByRole("radio", { name: "Very slow" }));
    expect(video().playbackRate).toBe(0.25);
    fireEvent.click(screen.getByRole("switch", { name: "Mirror the video" }));
    fireEvent.click(button("Next sign"));
    await signShown("more");
    const next = screen.getByLabelText("Sign video: more");
    next.playbackRate = 1; // as a browser does when it loads a video
    fireEvent.loadedMetadata(next);
    expect(next.playbackRate).toBe(0.25);
    expect(next).toHaveClass("learn-mirror");
  });

  it("large: the same buttons, one video at a time, and back", async () => {
    await open();
    fireEvent.click(screen.getByRole("radio", { name: "Slow" }));
    fireEvent.click(button("Large picture"));
    const large = await screen.findByRole("dialog", { name: "milk" });
    expect(within(large).getByRole("radio", { name: "Slow" })).toBeChecked();
    expect(document.querySelectorAll("video")).toHaveLength(1);
    expect(within(large).queryByRole("button", { name: "Large picture" })).toBeNull();
    fireEvent.click(within(large).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(button("Large picture")).toHaveFocus());
  });

  it("a video that cannot be played does not stop the lesson", async () => {
    await open();
    fireEvent.error(video());
    expect(screen.getByText(/cannot be played right now/)).toBeInTheDocument();
    fireEvent.click(button("Next sign"));
    await signShown("more");
    expect(screen.getByLabelText("Sign video: more")).toBeInTheDocument();
  });

  it("the camera is off until it is asked for", async () => {
    await open();
    expect(screen.queryByText("camera on")).toBeNull();
    fireEvent.click(button("Sign along with my camera"));
    expect(screen.getByText("camera on")).toBeInTheDocument();
    expect(screen.getByText(/Nothing is recorded or sent/)).toBeInTheDocument();
  });
});

describe("Learn signs at home", () => {
  it("one press goes on with the lesson", async () => {
    api.getPlaces.mockResolvedValue({ items: [place("mealtime", "more"), place("family", "dad", true)] });
    await at("/learn");
    expect(await screen.findByRole("link", { name: "Go on with sign 2 of 3: Mealtime" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start the lesson again: Family" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Mealtime: sign 2 of 3, more" }));
    await signShown("more");
  });

  it("nothing to go on with is not mentioned", async () => {
    await at("/learn");
    expect(await screen.findByRole("link", { name: "Start the lesson: Mealtime" })).toBeInTheDocument();
    expect(screen.queryByText("Go on where you stopped")).toBeNull();
  });

  it("when the places cannot be read, the lessons are still there; a set without videos has none", async () => {
    api.getPlaces.mockRejectedValue(new Error("no answer"));
    api.getSets.mockResolvedValue({ sets: [MEAL, { ...FAMILY, words: [sign("mom", false)] }], tips: [] });
    await at("/learn");
    expect(await screen.findByRole("link", { name: "Start the lesson: Mealtime" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Family/ })).toBeNull();
  });

  it("who has only places can forget them, and is told what goes (R95-L3)", async () => {
    await at("/learn");
    await screen.findByRole("link", { name: "Start the lesson: Mealtime" });
    expect(screen.queryByRole("button", { name: "Start over" })).toBeNull();
  });
  it("with a place", async () => {
    api.getPlaces.mockResolvedValue({ items: [place("mealtime", "more")] });
    api.resetProgress.mockResolvedValue(null);
    await at("/learn");
    fireEvent.click(await screen.findByRole("button", { name: "Start over" }));
    const sure = await screen.findByRole("alertdialog");
    expect(sure).toHaveTextContent("your place in every lesson");
    api.getPlaces.mockResolvedValue({ items: [] });
    fireEvent.click(within(sure).getAllByRole("button").at(-1));
    await waitFor(() => expect(api.resetProgress).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Start over" })).toBeNull());
  });

  it("without the flag the page is as it was", async () => {
    await at("/learn", { on: false });
    await screen.findByText("Mealtime");
    expect(api.getPlaces).not.toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: /lesson/ })).toBeNull();
  });
});
