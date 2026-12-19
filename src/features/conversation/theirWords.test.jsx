import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const queue = vi.hoisted(() => ({ enqueued: [], api: null }));
vi.mock("../translator/useAvatarQueue", () => ({
  default: () => queue.api,
}));
vi.mock("../translator/AvatarPlayer", () => ({ default: ({ placeholder }) => <div>{placeholder}</div> }));
vi.mock("../translator/avatar/signSets", () => ({
  useSignSet: () => ["talkmotion", vi.fn()],
  applySignSet: (items) => items,
  isExperimentalSet: () => false,
  prepareSignSet: vi.fn(),
}));
vi.mock("../videoSubtitles/viewer/avatarPoseBook", () => ({ loadPoseBook: vi.fn(async () => null) }));
const glossed = vi.hoisted(() => []);
vi.mock("../translator/SpeechToSignPanel", () => ({
  toGloss: async (text) => {
    glossed.push(text);
    return text.toLowerCase().split(/\s+/);
  },
}));
vi.mock("../translator/avatarPoses", () => ({ fetchSharedPoses: vi.fn() }));

import TheirWordsInSign, { MAX_WAITING, sentenceMoves } from "./components/TheirWordsInSign";

queue.api = { enqueue: (items) => queue.enqueued.push(items), stop: vi.fn(), frame: null, sample: () => null, playing: false };

describe("their words in sign", () => {
  it("turns a sentence into sign order, then the avatar's signs", async () => {
    const poses = vi.fn(async (words, onItems) => onItems(words.map((w) => ({ label: w })), []));
    const items = await sentenceMoves("Take Two Tablets", "talkmotion", { poses });
    expect(poses.mock.calls[0][0]).toEqual(["take", "two", "tablets"]);
    expect(items.map((i) => i.label)).toEqual(["take", "two", "tablets"]);
  });

  it("signs only sentences that arrive while it is shown, in order, and says it is computer-made", async () => {
    queue.enqueued = [];
    const moves = vi.fn(async (text) => [{ label: text }]);
    const { rerender } = render(<TheirWordsInSign sentences={[{ id: 1, text: "Earlier sentence." }]} moves={moves} />);
    expect(screen.getByText(/computer-made, may contain mistakes/)).toBeTruthy();
    expect(moves).not.toHaveBeenCalled();
    rerender(
      <TheirWordsInSign
        sentences={[
          { id: 1, text: "Earlier sentence." },
          { id: 2, text: "Take two tablets." },
        ]}
        moves={moves}
      />
    );
    await waitFor(() => expect(queue.enqueued).toHaveLength(1));
    expect(queue.enqueued[0]).toEqual([{ label: "Take two tablets." }]);
  });

  it("skips old sentences when it falls behind", async () => {
    queue.enqueued = [];
    let release;
    const moves = vi.fn((text) => (text === "one" ? new Promise((r) => (release = () => r([{ label: text }]))) : Promise.resolve([{ label: text }])));
    const { rerender } = render(<TheirWordsInSign sentences={[]} moves={moves} />);
    rerender(<TheirWordsInSign sentences={[{ id: 1, text: "one" }]} moves={moves} />);
    const many = ["one", "two", "three", "four", "five"].map((text, i) => ({ id: i + 1, text }));
    rerender(<TheirWordsInSign sentences={many} moves={moves} />);
    release();
    await waitFor(() => expect(queue.enqueued).toHaveLength(1 + MAX_WAITING));
    expect(queue.enqueued.map((i) => i[0].label)).toEqual(["one", "four", "five"]);
  });
});

describe("sentenceMoves with audio_intent (AUDIO-INV-08)", () => {
  const poses = async (words, deliver) => deliver(words.map((w) => ({ label: w })));
  it("signs the model's gloss when every word in it was heard", async () => {
    const items = await sentenceMoves("Where is the pharmacy?", "talkmotion", { gloss: async () => ["PHARMACY", "WHERE"], poses, traced: true });
    expect(items.map((i) => i.label)).toEqual(["PHARMACY", "WHERE"]);
  });
  it("signs the heard words when the model added one", async () => {
    const items = await sentenceMoves("I need water", "talkmotion", { gloss: async () => ["ME", "ALLERGIC", "PENICILLIN"], poses, traced: true });
    expect(items.map((i) => i.label)).toEqual(["i", "need", "water"]);
  });
  it("R-CORR: a corrected sentence is what goes to the sign service (englishToGloss)", async () => {
    glossed.length = 0;
    await sentenceMoves("I need water", "talkmotion", { poses, traced: true });
    expect(glossed).toEqual(["I need water"]);
  });

  it("without the flag, the gloss is used as before", async () => {
    const items = await sentenceMoves("I need water", "talkmotion", { gloss: async () => ["ME", "ALLERGIC"], poses });
    expect(items.map((i) => i.label)).toEqual(["ME", "ALLERGIC"]);
  });
});
