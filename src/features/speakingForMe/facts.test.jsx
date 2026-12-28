/**
 * Facts about me (Deaf-first AI-15, flag `confirmed_facts`): the card under Speaking for me, and
 * how a confirmed fact is offered in a conversation. A fact is offered word for word, labelled,
 * and said only when the person chooses it.
 */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { FLAG_NAMES, envDefaults } from "../../config/flags";
import flagsReducer from "../../app/features/flagsSlice";
import { ApiError } from "../../api/http";
import "../videoSubtitles/testI18n";
import ComposeTray from "../conversation/components/ComposeTray";
import FactsCard, { FACT_KINDS } from "./FactsCard";
import SpeakingForMePage from "./SpeakingForMePage";

const api = vi.hoisted(() => ({
  listFacts: vi.fn(),
  addFact: vi.fn(),
  changeFact: vi.fn(),
  confirmFact: vi.fn(),
  removeFact: vi.fn(),
}));
vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal()),
  ...api,
  listPhrases: () => Promise.resolve({ items: [] }),
  getAbout: () => Promise.resolve({ about_me: "", use_in_suggestions: false, max_chars: 1000 }),
  listVoices: () => Promise.resolve({ voices: [], can_clone: false }),
}));

const NAME = { id: "f1", kind: "name", text: "My name is Dana.", confirmed_at: "2026-12-01T10:00:00Z", stale: false };
const ALLERGY = { id: "f2", kind: "allergy", text: "I am allergic to latex.", confirmed_at: "2026-02-01T10:00:00Z", stale: true };
const TODAY = "2026-12-26T10:00:00Z";
const answer = (items, more = {}) => ({ items, kinds: Object.keys(FACT_KINDS), max_facts: 30, max_chars: 140, stale_after_days: 180, ...more });

const button = (name) => screen.getByRole("button", { name });
const row = (text) => screen.getByText(text).closest("li");

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.listFacts.mockResolvedValue(answer([NAME, ALLERGY]));
});

async function card() {
  render(<FactsCard />);
  await screen.findByText(NAME.text);
}

describe("the flag", () => {
  it("is known, and off by default", () => {
    expect(FLAG_NAMES).toContain("confirmed_facts");
    expect(envDefaults({}).confirmed_facts).toBe(false);
    expect(envDefaults({ VITE_FLAG_CONFIRMED_FACTS: "true" }).confirmed_facts).toBe(true);
  });

  const page = (confirmed_facts) => {
    const store = configureStore({
      reducer: { flags: flagsReducer },
      preloadedState: { flags: { ...flagsReducer(undefined, { type: "x" }), values: { ...envDefaults({}), confirmed_facts } } },
    });
    render(
      <Provider store={store}>
        <MemoryRouter>
          <SpeakingForMePage />
        </MemoryRouter>
      </Provider>
    );
  };

  it("off: no card, no request, and About me reads as before", async () => {
    page(false);
    await screen.findByText(/Reply suggestions can use them/);
    expect(screen.queryByRole("heading", { name: "Facts about me" })).toBeNull();
    expect(api.listFacts).not.toHaveBeenCalled();
  });

  it("on: the card, and About me no longer says that its lines are offered", async () => {
    page(true);
    await screen.findByRole("heading", { name: "Facts about me" });
    await screen.findByText(/Lines of this note are not offered as replies/);
    expect(screen.queryByText(/a suggestion can answer it/)).toBeNull();
    expect(screen.getByRole("textbox", { name: "About me" }).placeholder).not.toMatch(/allergic|name is/i);
  });
});

describe("the list", () => {
  it("shows the words, the kind and the day, and asks about an old one", async () => {
    await card();
    expect(within(row(NAME.text)).getByText("My name")).toBeInTheDocument();
    expect(row(NAME.text)).toHaveTextContent(/You confirmed this on .*2026/);
    expect(row(ALLERGY.text)).toHaveTextContent(/Is this still right\? You last confirmed it on .*2026/);
  });

  it("says what is not sent, and what is once a fact is said", async () => {
    await card();
    expect(screen.getByText(/not sent to the outside service/)).toHaveTextContent(/it becomes part of that conversation/);
  });

  it("says so when the list cannot be read, and tries again", async () => {
    api.listFacts.mockRejectedValueOnce(new ApiError(0, { detail: "network_error" }));
    render(<FactsCard />);
    await screen.findByText("Your facts could not be loaded.");
    expect(screen.queryByText("You have no facts yet.")).toBeNull(); // not the same as having none
    fireEvent.click(button("Try again"));
    await screen.findByText(NAME.text);
  });

  it("offers no form when there is no room", async () => {
    api.listFacts.mockResolvedValue(answer([NAME, ALLERGY], { max_facts: 2 }));
    await card();
    expect(screen.getByText(/You have 2 facts, the most there is room for/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows a kind it does not know under its own name", async () => {
    api.listFacts.mockResolvedValue(answer([NAME, { ...ALLERGY, kind: "blood_type", text: "I am O negative." }]));
    await card();
    expect(row("I am O negative.")).toHaveTextContent("blood type");
  });
});

describe("saving", () => {
  it("adds a fact with its kind, and says it is confirmed", async () => {
    api.addFact.mockResolvedValue({ id: "f3", kind: "phone", text: "My number is 555 0100.", confirmed_at: TODAY, stale: false });
    await card();
    fireEvent.change(screen.getByRole("combobox", { name: "What it is about" }), { target: { value: "phone" } });
    const words = screen.getByRole("textbox", { name: "The words to say" });
    expect(words.placeholder).toMatch(/555 0100/);
    fireEvent.change(words, { target: { value: "  My number is 555 0100. " } });
    fireEvent.click(button("Add, this is right"));
    await screen.findByText("My number is 555 0100.");
    expect(api.addFact).toHaveBeenCalledWith({ kind: "phone", text: "My number is 555 0100." });
    expect(words).toHaveValue("");
    expect(screen.getByRole("status")).toHaveTextContent("Saved and confirmed today.");
  });

  it("keeps the words and says why when the server refuses them", async () => {
    api.addFact.mockRejectedValue(new ApiError(422, { detail: "A fact cannot agree to something in advance. Answer that when you are asked." }));
    await card();
    const words = screen.getByRole("textbox", { name: "The words to say" });
    fireEvent.change(words, { target: { value: "Yes, I agree to surgery." } });
    fireEvent.click(button("Add, this is right"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/cannot agree to something in advance/);
    expect(words).toHaveValue("Yes, I agree to surgery.");
    expect(words).toHaveAccessibleDescription(/cannot agree/);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("does not claim that it saved, or that it did not, when there was no answer", async () => {
    api.addFact.mockRejectedValue(new ApiError(0, { detail: "timeout" }));
    await card();
    fireEvent.change(screen.getByRole("textbox", { name: "The words to say" }), { target: { value: "I have asthma." } });
    fireEvent.click(button("Add, this is right"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/did not answer, so this may not be saved/);
  });

  it("changes a fact and gives the focus back to its Change button", async () => {
    api.changeFact.mockResolvedValue({ ...ALLERGY, text: "I am allergic to latex and nuts.", confirmed_at: TODAY, stale: false });
    await card();
    fireEvent.click(button(`Change: ${ALLERGY.text}`));
    const words = screen.getByDisplayValue(ALLERGY.text);
    fireEvent.change(words, { target: { value: "I am allergic to latex and nuts." } });
    fireEvent.click(button("Save, this is right"));
    await screen.findByText("I am allergic to latex and nuts.");
    expect(api.changeFact).toHaveBeenCalledWith("f2", { kind: "allergy", text: "I am allergic to latex and nuts." });
    expect(row("I am allergic to latex and nuts.")).toHaveTextContent(/You confirmed this on/);
    await waitFor(() => expect(button("Change: I am allergic to latex and nuts.")).toHaveFocus());
  });

  it("leaves a fact alone when the change is cancelled", async () => {
    await card();
    fireEvent.click(button(`Change: ${NAME.text}`));
    fireEvent.change(screen.getByDisplayValue(NAME.text), { target: { value: "x" } });
    fireEvent.click(button("Cancel"));
    expect(screen.getByText(NAME.text)).toBeInTheDocument();
    expect(api.changeFact).not.toHaveBeenCalled();
    await waitFor(() => expect(button(`Change: ${NAME.text}`)).toHaveFocus());
  });

  it("reads the list again when the fact being changed was removed on another device", async () => {
    await card();
    fireEvent.click(button(`Change: ${NAME.text}`));
    api.changeFact.mockRejectedValue(new ApiError(404, { detail: "Not Found" }));
    api.listFacts.mockResolvedValue(answer([ALLERGY]));
    fireEvent.click(button("Save, this is right"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/no longer there/);
    await waitFor(() => expect(screen.queryByText(NAME.text)).toBeNull());
  });
});

describe("still right, and removing", () => {
  it("confirms the words that were shown", async () => {
    api.confirmFact.mockResolvedValue({ ...ALLERGY, confirmed_at: TODAY, stale: false });
    await card();
    fireEvent.click(button(`Still right: ${ALLERGY.text}`));
    await waitFor(() => expect(row(ALLERGY.text)).toHaveTextContent(/You confirmed this on/));
    expect(api.confirmFact).toHaveBeenCalledWith("f2", ALLERGY.text);
    expect(screen.getByRole("status")).toHaveTextContent("Confirmed today.");
  });

  it("shows the new words, unconfirmed, when they were changed on another device", async () => {
    api.confirmFact.mockRejectedValue(new ApiError(409, { detail: "This fact was changed. Read it again." }));
    await card();
    api.listFacts.mockResolvedValue(answer([NAME, { ...ALLERGY, text: "I am allergic to nuts." }]));
    fireEvent.click(button(`Still right: ${ALLERGY.text}`));
    await screen.findByText("I am allergic to nuts.");
    expect(screen.getByRole("alert")).toHaveTextContent(/changed on another device/);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("removes only after asking", async () => {
    api.removeFact.mockResolvedValue(null);
    await card();
    fireEvent.click(button(`Remove: ${NAME.text}`));
    const ask = await screen.findByRole("alertdialog", { name: "Remove this fact?" });
    expect(ask).toHaveAccessibleDescription(NAME.text);
    expect(api.removeFact).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(row(ALLERGY.text).parentElement.children).toHaveLength(1));
    expect(api.removeFact).toHaveBeenCalledWith("f1");
  });

  it("keeps the fact on the page when removing failed", async () => {
    api.removeFact.mockRejectedValue(new ApiError(0, { detail: "network_error" }));
    await card();
    fireEvent.click(button(`Remove: ${NAME.text}`));
    const ask = await screen.findByRole("alertdialog", { name: "Remove this fact?" });
    fireEvent.click(within(ask).getByRole("button", { name: "Remove" }));
    expect(await screen.findByText(/did not answer/)).toBeInTheDocument();
    expect(button(`Change: ${NAME.text}`)).toBeInTheDocument();
  });
});

describe("in a conversation", () => {
  const FACT = { text: "I am allergic to latex.", source: "fact", fact_kind: "allergy", fact_confirmed: "2026-12-01", fact_stale: false };
  const OLD = { ...FACT, fact_confirmed: "2026-02-01", fact_stale: true };
  const tray = (items, notices = [], props = {}) => {
    const onSpeak = vi.fn();
    render(<ComposeTray onSpeak={onSpeak} onTyping={vi.fn()} onReject={vi.fn()} suggestions={{ draftId: "d1", items, notices }} {...props} />);
    return onSpeak;
  };
  const box = () => screen.getByRole("textbox", { name: "Type what you want to say" });

  it("labels a confirmed fact with its day, and puts only the words in the box", () => {
    const onSpeak = tray([FACT]);
    const chip = button(/I am allergic to latex\./);
    expect(chip).toHaveTextContent("Your confirmed fact (2026-12-01)");
    fireEvent.click(chip);
    expect(box()).toHaveValue("I am allergic to latex.");
    expect(onSpeak).not.toHaveBeenCalled();
  });

  it("says a fact on one tap when the person asked for that", () => {
    const onSpeak = tray([FACT], [], { tapToSpeak: true });
    fireEvent.click(button(/I am allergic to latex\./));
    expect(onSpeak).toHaveBeenCalledWith(expect.objectContaining({ text: "I am allergic to latex." }));
  });

  it("never says an old one on one tap: it goes to the box to be read first", () => {
    const onSpeak = tray([OLD], ["fact_stale"], { tapToSpeak: true });
    const chip = button(/I am allergic to latex\./);
    expect(chip).toHaveTextContent("Your fact, check it first (2026-02-01)");
    expect(screen.getByRole("status")).toHaveTextContent(/Check that it is still right before you say it/);
    fireEvent.click(chip);
    expect(onSpeak).not.toHaveBeenCalled();
    expect(box()).toHaveValue("I am allergic to latex.");
  });

  it.each([
    ["fact_conflict", /say different things about this/],
    ["fact_more", /more facts about this than are shown/],
    ["fact_too_many", /more facts about this than can be shown here, so none of them is offered/],
    ["fact_withheld", /may ask you to agree to something or decide now/],
    ["fact_missing", /you have no confirmed fact about it/],
  ])("%s has its own words", (code, words) => {
    tray([{ text: "Let me check my notes.", source: "safe" }], [code]);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent(words);
  });
});
