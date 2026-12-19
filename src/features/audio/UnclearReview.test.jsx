/** R-CORR on the Translator: before "Save and sign", the person is told where the words go. */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import UnclearReview from "./UnclearReview";

describe("UnclearReview (Translator)", () => {
  it("says where signed words go before they are saved, and signs the correction", () => {
    const onSign = vi.fn();
    render(<UnclearReview text="uh" reasons={["vocal_sound_only"]} onSign={onSign} onDiscard={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Correct the words" }));
    const box = screen.getByRole("textbox", { name: "What was said" });
    const note = document.getElementById(box.getAttribute("aria-describedby"));
    expect(note.textContent).toMatch(/sends your words to TalkMotion's sign service and OpenAI/);
    fireEvent.change(box, { target: { value: "I need water" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and sign" }));
    expect(onSign).toHaveBeenCalledWith("I need water", "corrected");
  });
});
