/**
 * A3-1 (REVIEW-R4, P3): with audio_intent on, a message the other person typed was shown under the
 * avatar as "Signing what was heard: ...". Only speech is heard. The avatar now says which it is.
 */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import TheirWordsInSign from "./components/TheirWordsInSign";

vi.mock("../translator/AvatarPlayer", () => ({ default: ({ placeholder }) => <div>{placeholder}</div> }));
vi.mock("../translator/useAvatarQueue", () => ({
  default: () => ({ enqueue: vi.fn(), stop: vi.fn(), frame: null, sample: () => null, playing: false }),
}));

const moves = vi.fn(async () => []);

async function signs(sentence) {
  const { rerender } = render(<TheirWordsInSign sentences={[]} moves={moves} />);
  rerender(<TheirWordsInSign sentences={[sentence]} moves={moves} />);
  return screen.findByText((_, el) => el?.classList?.contains("conv-avatar-source"));
}

describe("what the avatar says it is signing (A3-1)", () => {
  it("a typed message: 'Signing their message', never 'what was heard'", async () => {
    const line = await signs({ id: 1, text: "Room 4, please.", how: "message" });
    expect(line.textContent).toMatch(/^Signing their message:/);
    expect(line.textContent).not.toMatch(/heard/i);
  });

  it("speech accepted as words is still 'what was heard'", async () => {
    const line = await signs({ id: 2, text: "Where is the lift?", how: "heard" });
    expect(line.textContent).toMatch(/^Signing what was heard:/);
  });
});
