/**
 * Games without a clock (Deaf-first WP20, flag `games`): nothing says the answer before the person
 * does, "show me" is always there, and nothing is counted, sent or kept.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ApiError } from "../../api/http";
import "../videoSubtitles/testI18n";
import GamePage from "./GamePage";
import GamesPage from "./GamesPage";
import { canBeSpelled, letterMoves, ROUNDS, signRounds, spellRounds } from "./rounds";

const api = vi.hoisted(() => ({
  getSets: vi.fn(), getProgress: vi.fn(), recordPractice: vi.fn(), resetProgress: vi.fn(), getPlaces: vi.fn(), keepPlace: vi.fn(),
}));
const avatar = vi.hoisted(() => ({ enqueue: vi.fn(), stop: vi.fn(), playing: false, frame: null, sample: () => null, label: null, options: null }));
const book = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("../learn/api", () => api);
vi.mock("../translator/useAvatarQueue", () => ({ default: (options) => { avatar.options = options; return avatar; } }));
vi.mock("../translator/AvatarStage", () => ({ default: () => <div>avatar</div> }));
vi.mock("../translator/avatar/CharacterStage", () => ({ default: () => <div>avatar</div> }));
vi.mock("../videoSubtitles/viewer/avatarPoseBook", async (real) => ({ ...(await real()), loadPoseBook: book.load }));
vi.mock("../signDictionary/AvatarReport", () => ({ default: () => null }));
vi.mock("../signDictionary/LibraryReport", () => ({ default: ({ word, video: url }) => <button data-video={url}>{`Report a wrong sign: ${word}`}</button> }));

const video = (w) => ({ url: `https://video.talk-motion.com/video/${w}.mp4`, concept: w });
const sign = (word, file = word) => ({ word, tip: "", videos: file ? [video(file)] : [] });
const SETS = [
  { key: "a", title: "A", words: [sign("milk"), sign("more"), sign("cookie", null), sign("hot"), sign("thank you", "thank")] },
  { key: "b", title: "B", words: [sign("sleep", "bed"), sign("night", "bed"), sign("mom"), sign("dad")] },
];
const POSE = { fps: 15, mirrored: true, frames: [{ rh: [] }] };
const BOOK = { poses: Object.fromEntries([..."abcdefghijklmnopqrstuvwxyz"].map((c) => [c, POSE])) };

const open = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/learn/games" element={<GamesPage />} />
      <Route path="/learn/games/:gameId" element={<GamePage />} />
    </Routes>
  </MemoryRouter>
);
const button = (name) => screen.getByRole("button", { name });
const choices = () => [...document.querySelectorAll(".game-choices button")].map((b) => b.textContent);
const shownNow = () => { // the word asked for, from the video's address
  const file = document.querySelector("video").src.match(/video\/(.*)\.mp4/)[1];
  return SETS.flatMap((s) => s.words).find((w) => w.videos[0]?.url.endsWith(`/${file}.mp4`) && choices().includes(w.word)).word;
};

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  avatar.enqueue.mockReset();
  avatar.stop.mockReset();
  avatar.playing = false;
  api.getSets.mockResolvedValue({ sets: SETS });
  book.load.mockReset();
  book.load.mockResolvedValue(BOOK);
});
afterEach(() => {
  document.documentElement.removeAttribute("data-motion");
  vi.restoreAllMocks();
});

describe("the rounds", () => {
  const many = (make) => Array.from({ length: 60 }, () => make(SETS)).flat();

  it("a sign has a video, four different words, and only one of them is right", () => {
    for (const r of many(signRounds)) {
      expect(new Set(r.choices).size).toBe(4);
      expect(r.choices.filter((c) => c === r.word)).toHaveLength(1);
      expect(r.word).not.toBe("cookie");
      expect(r.choices).not.toContain("cookie");
      if (r.word === "sleep") expect(r.choices).not.toContain("night"); // the same video
    }
    expect(new Set(many(signRounds).map((r) => r.choices.indexOf(r.word))).size).toBe(4); // not always in one place
  });

  it("no sign comes twice, and there are not more than eight", () => {
    const words = Array.from({ length: 30 }, (_, i) => sign(`word${i}`));
    const rounds = signRounds([{ words }]);
    expect(rounds).toHaveLength(ROUNDS);
    expect(new Set(rounds.map((r) => r.word)).size).toBe(ROUNDS);
  });

  it("with one sign there is nothing to choose", () => {
    expect(signRounds([{ words: [sign("milk")] }])).toEqual([]);
    expect(signRounds(undefined)).toEqual([]);
    expect(spellRounds([{ words: [sign("milk")] }])).toEqual([]);
  });

  it("spells words the avatar can show, a word without a video too", () => {
    expect(["hot", "cookie", "thank you", "go", "grandma", "ball", "sleep"].map(canBeSpelled)).toEqual([true, false, false, false, false, false, false]);
    const rounds = spellRounds([{ words: [sign("milk", null), sign("more"), sign("hot"), sign("mom"), sign("dad"), sign("night")] }]);
    expect(rounds.map((r) => r.word).sort()).toEqual(["dad", "hot", "milk", "mom", "more", "night"]);
    const hot = rounds.find((r) => r.word === "hot");
    expect(hot.choices).toEqual(expect.arrayContaining(["hot", "mom", "dad"])); // the same length first
  });

  it("the letters of a word, or nothing when one is missing", () => {
    expect(letterMoves(BOOK, "hot").map((m) => [m.concept, m.word, m.fingerspelled])).toEqual([["h", "hot", true], ["o", "hot", true], ["t", "hot", true]]);
    expect(letterMoves({ poses: { h: POSE, o: POSE } }, "hot")).toBeNull();
    expect(letterMoves(null, "hot")).toBeNull();
  });
});

describe("guess the sign", () => {
  const start = async () => {
    open("/learn/games/guess-the-sign");
    await screen.findByRole("heading", { name: "Which sign is this?" });
  };

  it("does not say the word before the person does", async () => {
    await start();
    expect(screen.getByLabelText("Sign video")).toBeInTheDocument();
    expect(choices()).toHaveLength(4);
    expect(screen.queryByText(/This is:|this is:/)).toBeNull();
    expect(button("I'm not sure: show me")).toBeInTheDocument();
  });

  it("says it when the person was right, and the keyboard is there", async () => {
    await start();
    const word = shownNow();
    fireEvent.click(button(word));
    const told = screen.getByText(`Yes, this is: ${word}`);
    expect(told).toHaveFocus();
    expect(screen.getByLabelText(`Sign video: ${word}`)).toBeInTheDocument(); // it can be watched again
    expect(choices()).toEqual([]);
    fireEvent.click(button("Next"));
    expect(screen.getByRole("heading", { name: "Which sign is this?" })).toHaveFocus();
  });

  it("says beside the video that nobody checked it, and offers a report once the word is known (R96-G1)", async () => {
    await start();
    expect(screen.getByText(/No sign reviewer has checked it/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Report/ })).toBeNull(); // it would say the word
    const word = shownNow();
    const { src } = document.querySelector("video");
    fireEvent.click(button(word));
    expect(screen.getByText(/No sign reviewer has checked it/)).toBeInTheDocument();
    expect(button(`Report a wrong sign: ${word}`).dataset.video).toBe(src);
  });

  it("a video that cannot be played: says the way on that there is (R96-G3)", async () => {
    await start();
    fireEvent.error(document.querySelector("video"));
    expect(screen.getByText(/cannot be played right now\. Press “I'm not sure: show me”/)).toBeInTheDocument();
    expect(screen.queryByText(/go on to the next sign/)).toBeNull();
    fireEvent.click(button("I'm not sure: show me"));
    expect(screen.queryByText(/Press “I'm not sure/)).toBeNull();
    expect(button("Next")).toBeInTheDocument();
  });

  it("another word is told without blame, and show me is not one", async () => {
    await start();
    const word = shownNow();
    const other = choices().find((c) => c !== word);
    fireEvent.click(button(other));
    expect(screen.getByText(`This is: ${word} (you chose: ${other})`)).toBeInTheDocument();
    fireEvent.click(button("Next"));
    const second = shownNow();
    fireEvent.click(button("I'm not sure: show me"));
    expect(screen.getByText(`This is: ${second}`)).toBeInTheDocument();
    fireEvent.click(button("Stop here"));
    expect(screen.getByRole("heading", { name: "That was the last one" })).toHaveFocus();
    expect(screen.getByText(`You may want to look at these again: ${word}, ${second}`)).toBeInTheDocument();
    fireEvent.click(button("Go through these again"));
    expect([word, second]).toContain(shownNow());
    fireEvent.click(button(shownNow()));
    fireEvent.click(button("Next"));
    fireEvent.click(button(shownNow()));
    expect(screen.queryByRole("button", { name: "Stop here" })).toBeNull(); // it is the last one
    fireEvent.click(button("Finish"));
    expect(screen.queryByText(/look at these again/)).toBeNull();
    fireEvent.click(button("Play with other signs"));
    expect(screen.getByRole("heading", { name: "Which sign is this?" })).toHaveFocus();
  });

  it("nothing is counted, sent or kept, and nothing happens by itself", async () => {
    const put = vi.spyOn(Storage.prototype, "setItem");
    await start();
    vi.useFakeTimers();
    act(() => { vi.advanceTimersByTime(10 * 60 * 1000); });
    vi.useRealTimers();
    expect(choices()).toHaveLength(4); // ten minutes later the question is still there
    fireEvent.click(button(shownNow()));
    fireEvent.click(button("Stop here"));
    expect(document.body.textContent).not.toMatch(/\d+ ?(%|of|\/|points|in a row)|score|streak/i);
    [api.recordPractice, api.keepPlace, api.resetProgress].forEach((f) => expect(f).not.toHaveBeenCalled());
    expect(put).not.toHaveBeenCalled();
  });

  it("no answer can be tried again; too few signs are said", async () => {
    api.getSets.mockRejectedValueOnce(new Error("Failed to fetch"));
    open("/learn/games/guess-the-sign");
    await screen.findByText(/TalkMotion did not answer/);
    api.getSets.mockResolvedValue({ sets: [{ words: [sign("milk")] }] });
    fireEvent.click(button("Try again"));
    await screen.findByText(/not enough signs/);
  });

  it("the server's own sentence is shown", async () => {
    api.getSets.mockRejectedValueOnce(new ApiError(503, { detail: "The sign dictionary is unavailable" }));
    open("/learn/games/guess-the-sign");
    await screen.findByText("The sign dictionary is unavailable");
  });
});

describe("read the spelling", () => {
  const spelled = () => avatar.enqueue.mock.calls.at(-1)[0].map((m) => m.concept).join("");
  const start = async () => {
    open("/learn/games/read-the-spelling");
    await screen.findByRole("heading", { name: "Which word is spelled here?" });
    await waitFor(() => expect(button("Spell the word")).toBeEnabled());
  };

  it("spells slowly, once, says it is computer-made, and does not say the letters", async () => {
    await start();
    await waitFor(() => expect(avatar.enqueue).toHaveBeenCalledTimes(1));
    expect(avatar.options).toEqual({ speed: 0.5 });
    expect(choices()).toContain(spelled());
    expect(screen.getByText(/computer-made, may contain mistakes/)).toBeInTheDocument();
    expect(document.querySelector(".game-letters")).toBeNull();
    // nowhere on the page but among the choices, however it is written
    const page = document.body.cloneNode(true);
    page.querySelector(".game-choices").remove();
    expect(`${page.textContent} ${page.innerHTML}`.toLowerCase()).not.toMatch(new RegExp(`\\b${[...spelled()].join("[^a-z]*")}\\b`));
    fireEvent.click(screen.getByRole("radio", { name: "Very slow" }));
    expect(avatar.options).toEqual({ speed: 0.25 });
    fireEvent.click(button("Spell the word"));
    expect(avatar.enqueue).toHaveBeenCalledTimes(2);
    const word = spelled();
    fireEvent.click(button(word));
    expect(screen.getByText(`Yes, this is: ${word}`)).toHaveTextContent([...word].join(" - ").toUpperCase());
    fireEvent.click(button("Next"));
    await waitFor(() => expect(spelled()).not.toBe(word));
    expect(avatar.options).toEqual({ speed: 0.25 }); // stays as chosen
  });

  it("does not start by itself for someone who asked for less movement", async () => {
    document.documentElement.setAttribute("data-motion", "on");
    await start();
    expect(avatar.enqueue).not.toHaveBeenCalled();
    fireEvent.click(button("Spell the word"));
    expect(avatar.enqueue).toHaveBeenCalledTimes(1);
  });

  it("can be stopped", async () => {
    avatar.playing = true;
    open("/learn/games/read-the-spelling");
    await waitFor(() => expect(button("Stop")).toBeEnabled());
    avatar.stop.mockClear();
    avatar.enqueue.mockClear();
    fireEvent.click(button("Stop"));
    expect(avatar.stop).toHaveBeenCalled();
    expect(avatar.enqueue).not.toHaveBeenCalled(); // it does not begin again
  });

  it("without the avatar's letters it says so, and tries again", async () => {
    book.load.mockResolvedValueOnce(null);
    open("/learn/games/read-the-spelling");
    expect(await screen.findByRole("alert")).toHaveTextContent("The avatar's letters could not be loaded.");
    expect(button("Spell the word")).toBeDisabled();
    fireEvent.click(button("Try again"));
    await waitFor(() => expect(button("Spell the word")).toBeEnabled());
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the list of games", () => {
  it("promises what the games keep, and says who checked the signs", async () => {
    open("/learn/games");
    expect(screen.getByText(/no clock and no score.*Nothing you do here is kept/)).toBeInTheDocument();
    expect(screen.getByText(/no sign reviewer has checked them/)).toBeInTheDocument();
    expect(screen.getByText(/computer-made and may make mistakes/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Play: Guess the sign" }));
    await screen.findByRole("heading", { name: "Which sign is this?" });
  });

  it("a game that is not there", () => {
    open("/learn/games/hangman");
    expect(screen.getByRole("heading", { name: "This game is not there" })).toBeInTheDocument();
    expect(api.getSets).not.toHaveBeenCalled();
  });
});
