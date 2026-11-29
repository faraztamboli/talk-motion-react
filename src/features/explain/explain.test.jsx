import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ExplainPage, { explanationToText } from "./ExplainPage";
import { fitSize } from "./shrinkImage";

const api = vi.hoisted(() => ({
  explainText: vi.fn(),
  explainPhoto: vi.fn(),
  askAboutDocument: vi.fn(),
}));
vi.mock("./api", () => api);
vi.mock("./shrinkImage", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, default: vi.fn(async (file) => file) };
});

const RESULT = {
  title: "Bill from City Water",
  summary: "You owe $42.10. Pay it by December 5.",
  actions: [{ what: "Pay $42.10", when: "by December 5" }],
  key_facts: ["Amount due: $42.10"],
  hard_words: [{ word: "balance", meaning: "the money you still owe" }],
  important: true,
  unreadable: null,
  text: "Your balance of $42.10 is due December 5.",
  model: "fake",
};

function renderPage() {
  return render(
    <MemoryRouter>
      <ExplainPage />
    </MemoryRouter>
  );
}

describe("ExplainPage", () => {
  afterEach(() => vi.clearAllMocks());

  it("explains pasted text and answers a follow-up question", async () => {
    api.explainText.mockResolvedValue(RESULT);
    api.askAboutDocument.mockResolvedValue({ answer: "By December 5." });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Explain" })); // disabled while empty
    expect(api.explainText).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Text of the document"), { target: { value: "  Your balance is due.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Explain" }));
    expect(api.explainText).toHaveBeenCalledWith("Your balance is due.");

    expect(await screen.findByText("Bill from City Water")).toBeTruthy();
    expect(screen.getByText("Important")).toBeTruthy();
    expect(screen.getByText(/This looks important/)).toBeTruthy();
    expect(screen.getByText("Pay $42.10")).toBeTruthy();
    expect(screen.getByText("by December 5")).toBeTruthy();
    // Summary words open their sign video.
    expect(screen.getByRole("button", { name: "owe" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "When do I pay?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    expect(api.askAboutDocument).toHaveBeenCalledWith(RESULT.text, "When do I pay?");
    expect(await screen.findByText("When do I pay?")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Another one/ }));
    expect(screen.getByLabelText("Text of the document").value).toBe("");
  });

  it("sends a chosen photo and shows errors", async () => {
    api.explainPhoto.mockRejectedValue(new Error("The photo must be a JPEG, PNG or WebP image"));
    renderPage();
    const file = new File(["x"], "letter.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByTestId("ex-photo"), { target: { files: [file] } });
    await waitFor(() => expect(api.explainPhoto).toHaveBeenCalledWith(file));
    expect(await screen.findByText("The photo must be a JPEG, PNG or WebP image")).toBeTruthy();
  });

  it("tells the person where the document goes", () => {
    renderPage();
    expect(screen.getByText(/sent to an outside language service \(OpenAI\)/)).toBeTruthy();
    expect(screen.getByText(/TalkMotion does not keep it/)).toBeTruthy();
  });
});

describe("explain helpers", () => {
  it("saves everything as plain text", () => {
    const text = explanationToText(RESULT, [{ question: "When?", answer: "December 5." }]);
    expect(text).toContain("What to do:\n- Pay $42.10 (by December 5)");
    expect(text).toContain("- balance: the money you still owe");
    expect(text).toContain("Q: When?\nA: December 5.");
  });

  it("shrinks large photos to 1600 px on the long side and never enlarges", () => {
    expect(fitSize(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(fitSize(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
