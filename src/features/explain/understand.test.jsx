/**
 * "Understand a document" (Deaf-first WP14, flag document_check): who the document is sent to is
 * said before anything is sent; choosing pages sends nothing; several pages are read one by one
 * and explained as one text; the explanation is shown with the original, and what the server
 * did not find in the document is marked "Check the original".
 *
 * The server here is a set of stand-in functions. What they are asked is checked; whether a
 * detail is in a document is decided by the API (server/api/tests/test_document_check.py).
 */
import "../videoSubtitles/testI18n";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import UnderstandPage from "./UnderstandPage";
import ExplainEntry from "./ExplainEntry";
import {
  answerNotes,
  checkState,
  checkSummary,
  comparedKinds,
  kindWord,
  markSentence,
  marksFor,
  marksWithoutPlace,
  notCheckedSentence,
  pagesText,
  sentLength,
  understoodToText,
  unreadableNotes,
} from "./understand";

const api = vi.hoisted(() => ({
  explainText: vi.fn(),
  explainPhoto: vi.fn(),
  askAboutDocument: vi.fn(),
  getExplainInfo: vi.fn(),
  readPage: vi.fn(),
}));
const pdf = vi.hoisted(() => ({ pdfToPages: vi.fn(), opensHere: vi.fn(() => true) }));
vi.mock("./api", () => api);
vi.mock("./shrinkImage", async (importOriginal) => ({ ...(await importOriginal()), default: vi.fn(async (file) => file) }));
vi.mock("./pdfPages", () => ({
  PDF_PAGES: true,
  isPdf: (file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name || ""),
  pdfOpensHere: pdf.opensHere,
  pdfToPages: pdf.pdfToPages,
}));
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));

const KINDS = ["date", "time", "amount", "number"];
const INFO = {
  available: true,
  provider: "OpenAI",
  outside: true,
  max_pages: 6,
  max_page_bytes: 921600,
  max_chars: 20000,
  checks: KINDS,
  check: { version: 2, compared: KINDS, compared_with: "document_text" },
};
// The name of the note about the whole explanation, and its sentences.
const NOTE = "What was compared with your document";
const LIMITS =
  "Only those details were compared. Days of the week, words like \u201ctomorrow\u201d, time zones, percentages, lengths of time and doses are not compared. The check does not look at names, addresses, numbers written as words, short numbers or what the words mean. It does not show that the explanation is right, or that nothing is missing.";
const YOURSELF = "Compare each date, time, amount of money and number with the original yourself.";
const FOUND_NONE = (where) => `The check found no date, time, amount of money or long number in this explanation that is missing from ${where}.`;
const FOUND_NO_OTHER = (where) => `The check found no other date, time, amount of money or long number in this explanation that is missing from ${where}.`;
// What no sentence about a comparison may say (REVIEW-R65, R65-W1).
const OVERCLAIM = /\bevery\b|\ball\b|(?<!Not )Checked:|was checked|verified|confirmed|correct|accurate|nothing is wrong/i;
const RESULT = {
  title: "Bill from City Water",
  summary: "You owe $42.10. Pay it by December 5.",
  actions: [{ what: "Pay $42.10", when: "by December 5" }],
  key_facts: ["Amount due: $42.10", "Account 12345678"],
  hard_words: [{ word: "balance", meaning: "the money you still owe" }],
  important: true,
  unreadable: null,
  text: "Your balance of $42.10 is due December 5. Account 12345678.",
  model: "fake",
  checked: true,
  unsupported: [],
  check_state: "compared",
  check_reason: null,
  not_checked: [],
};
// Recognised by the server and not compared, each with its reason.
const UNSURE = [
  { part: "summary", index: null, kind: "length_of_time", value: "14 days", reason: "kind_not_compared" },
  { part: "action", index: 0, kind: "amount", value: "fifty dollars", reason: "written_in_words" },
  { part: "key_fact", index: 0, kind: "percentage", value: "5%", reason: "kind_not_compared" },
  { part: "key_fact", index: 0, kind: "date", value: "the 15th", reason: "unclear" },
];
const MARKED = [
  { part: "title", index: null, kind: "amount", value: "$99" },
  { part: "summary", index: null, kind: "date", value: "December 9" },
  { part: "action", index: 0, kind: "date", value: "December 9" },
  { part: "action", index: 0, kind: "time", value: "5 pm" },
  { part: "key_fact", index: 1, kind: "number", value: "12345679" },
  { part: "hard_word", index: 0, kind: "amount", value: "$5" },
];
const Q = (s) => `\u201c${s}\u201d`;

const photo = (name) => new File(["x"], name, { type: "image/jpeg" });
const renderPage = () => renderWithProviders(<UnderstandPage />, { route: "/explain" });
const files = () => screen.getByTestId("ud-files");
// What is going on is said in the part of the page that was used: "pages" or "text".
const status = (part = "pages") => document.querySelector(`.ud-status[data-part="${part}"]`).textContent.replace(/\s+/g, " ").trim();
const part = (name) => screen.getByRole("heading", { level: 2, name }).closest("section");
const later = () => {
  let done;
  const promise = new Promise((resolve) => {
    done = resolve;
  });
  return { promise, done };
};
const choose = async (...list) => {
  await act(async () => {
    fireEvent.change(files(), { target: { files: list } });
  });
};
const ready = () => screen.findByRole("heading", { level: 2, name: "Before you send anything" });
const nothingSent = () => {
  expect(api.explainPhoto).not.toHaveBeenCalled();
  expect(api.explainText).not.toHaveBeenCalled();
  expect(api.readPage).not.toHaveBeenCalled();
};

let made;
beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  pdf.pdfToPages.mockReset();
  pdf.opensHere.mockReset();
  pdf.opensHere.mockReturnValue(true);
  api.getExplainInfo.mockResolvedValue(INFO);
  made = 0;
  URL.createObjectURL = vi.fn(() => {
    made += 1;
    return `blob:page-${made}`;
  });
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  delete URL.createObjectURL;
  delete URL.revokeObjectURL;
});

describe("the check in words", () => {
  it("names the kinds the server looks for, and a kind it does not know is a detail", () => {
    expect(comparedKinds(KINDS)).toBe("date, time, amount of money or long number");
    expect(comparedKinds(["date"])).toBe("date");
    expect(comparedKinds(["date", "colour", "amount"])).toBe("date or amount of money");
    expect(comparedKinds(undefined)).toBe("detail");
    expect(kindWord("amount")).toBe("amount of money");
    expect(kindWord("length_of_time")).toBe("length of time");
    expect(kindWord("percentage")).toBe("percentage");
    expect(kindWord("year")).toBe("year");
    // R68-W5: listed by the server from version 3 of its rules
    expect(kindWord("weekday")).toBe("day of the week");
    expect(kindWord("relative_day")).toBe("day counted from today");
    expect(kindWord("time_zone")).toBe("time zone");
    expect(kindWord("measure")).toBe("amount with a unit");
    expect(kindWord("colour")).toBe("detail");
  });

  it("how far the comparison went is the server's word; what the page does not know is never a finished comparison", () => {
    expect(checkState({ checked: true, check_state: "compared", check_reason: null })).toEqual({ state: "compared", reason: null });
    expect(checkState({ checked: false, check_state: "incomplete", check_reason: "check_timed_out" })).toEqual({ state: "incomplete", reason: "check_timed_out" });
    expect(checkState({ checked: false, check_state: "not_compared", check_reason: "check_off" })).toEqual({ state: "not_compared", reason: "check_off" });
    // a state the page has never heard of, or one that contradicts `checked`
    expect(checkState({ checked: true, check_state: "partly" }).state).toBe("incomplete");
    expect(checkState({ checked: false, check_state: "compared" }).state).toBe("incomplete");
    expect(checkState({ checked: true, check_state: 1 }).state).toBe("incomplete");
    // a server from before the states: only `checked`
    expect(checkState({ checked: true })).toEqual({ state: "compared", reason: null });
    expect(checkState({ checked: false })).toEqual({ state: "not_compared", reason: null });
    expect(checkState({})).toEqual({ state: "not_compared", reason: null });
    expect(checkState(undefined)).toEqual({ state: "not_compared", reason: null });
    expect(checkState({ checked: "yes" }).state).toBe("not_compared");
  });

  it("a detail that was not compared is said apart from one that is not in the document, with why", () => {
    expect(notCheckedSentence([])).toBe("");
    expect(notCheckedSentence([{ kind: "date", value: "" }])).toBe("");
    expect(notCheckedSentence(marksFor(UNSURE, "summary"))).toBe(
      `Not checked: ${Q("14 days")} (length of time; this kind of detail is not compared). Look for it in the original.`
    );
    expect(notCheckedSentence(marksFor(UNSURE, "action", 0))).toBe(`Not checked: ${Q("fifty dollars")} (amount of money; it is written in words). Look for it in the original.`);
    expect(notCheckedSentence(marksFor(UNSURE, "key_fact", 0))).toBe(
      `Not checked: ${Q("5%")} (percentage; this kind of detail is not compared), ${Q("the 15th")} (date; it is not clear which date it means). Look for them in the original.`
    );
    expect(notCheckedSentence([{ kind: "amount", value: "900", reason: "no_currency" }])).toBe(`Not checked: ${Q("900")} (amount of money; it has no currency). Look for it in the original.`);
    // a reason the page does not know is still a reason not to rely on it
    expect(notCheckedSentence([{ kind: "colour", value: "blue", reason: "new_reason" }])).toBe(`Not checked: ${Q("blue")} (detail; it could not be compared). Look for it in the original.`);
    // it never borrows the words of a finding
    expect(notCheckedSentence(UNSURE)).not.toMatch(/Check the original|is not in/);
  });

  it("a mark for a part the page does not show has no place, and is found so it can be shown (R65-W2)", () => {
    const strays = [
      { part: "action", index: 3, kind: "date", value: "May 1" }, // one action only
      { part: "key_fact", index: -1, kind: "date", value: "May 2" },
      { part: "footer", index: null, kind: "amount", value: "$7" }, // a part the page does not know
      { part: "title", index: 2, kind: "amount", value: "$8" }, // the title is not a list
      { part: "hard_word", index: null, kind: "amount", value: "$9" }, // a list needs a place
      { part: "summary", index: null, kind: "date", value: "" }, // nothing to show: not counted either
    ];
    expect(marksWithoutPlace([...MARKED, ...strays], RESULT).map((u) => u.value)).toEqual(["May 1", "May 2", "$7", "$8", "$9"]);
    expect(marksWithoutPlace(MARKED, RESULT)).toEqual([]);
    expect(marksWithoutPlace(undefined, RESULT)).toEqual([]);
    expect(marksWithoutPlace(MARKED.slice(2, 3), { ...RESULT, actions: [] }).map((u) => u.value)).toEqual(["December 9"]);
  });

  it("a mark belongs to one part: the title and the summary by name, the lists by place", () => {
    expect(marksFor(MARKED, "title").map((u) => u.value)).toEqual(["$99"]);
    expect(marksFor(MARKED, "summary").map((u) => u.value)).toEqual(["December 9"]);
    expect(marksFor(MARKED, "action", 0).map((u) => u.value)).toEqual(["December 9", "5 pm"]);
    expect(marksFor(MARKED, "action", 1)).toEqual([]);
    expect(marksFor(MARKED, "key_fact", 0)).toEqual([]);
    expect(marksFor(MARKED, "key_fact", 1).map((u) => u.value)).toEqual(["12345679"]);
    // a list's marks are never shown at the title, and nothing breaks on what is not a list
    expect(marksFor(MARKED, "action")).toEqual([]);
    expect(marksFor(undefined, "title")).toEqual([]);
    expect(marksFor([null, "x", { part: "title" }], "title")).toHaveLength(1);
  });

  it("says what is not there, of what kind, and in which text", () => {
    expect(markSentence([], "text")).toBe("");
    expect(markSentence([{ kind: "date", value: "" }], "text")).toBe("");
    expect(markSentence(marksFor(MARKED, "summary"), "text")).toBe(`Check the original. ${Q("December 9")} (date) is not in the text you pasted.`);
    expect(markSentence(marksFor(MARKED, "action", 0), "photo")).toBe(
      `Check the original. These are not in the text read from your photo: ${Q("December 9")} (date), ${Q("5 pm")} (time).`
    );
    expect(markSentence(marksFor(MARKED, "hard_word", 0), "pages")).toBe(`Check the original. ${Q("$5")} (amount of money) is not in the text read from your pages.`);
  });

  it("the note for the whole explanation keeps three outcomes apart: compared, not completed, not compared", () => {
    const about = { source: "text", compared: KINDS, provider: "OpenAI" };

    // ---- compared, and nothing named: said as what the check found, with what it does not look at
    const ok = checkSummary(RESULT, about);
    expect(ok).toMatchObject({ state: "compared", level: "compared" });
    expect(ok.lines).toEqual([FOUND_NONE("the text you pasted"), LIMITS]);

    // ---- compared: details that are not in the document
    const one = checkSummary({ ...RESULT, unsupported: MARKED.slice(0, 1) }, about);
    expect(one.level).toBe("marked");
    expect(one.lines).toEqual([
      `1 detail in this explanation is not in the text you pasted. It is marked ${Q("Check the original")}.`,
      FOUND_NO_OTHER("the text you pasted"),
      LIMITS,
    ]);
    const many = checkSummary({ ...RESULT, unsupported: MARKED }, { ...about, source: "photo" });
    expect(many.lines[0]).toBe(`6 details in this explanation are not in the text read from your photo. They are marked ${Q("Check the original")}.`);
    // a photo or pages: the text itself was read by the service, and the page says so by name
    expect(many.lines.at(-1)).toBe("That text was read from your photo by OpenAI. The reading can be wrong too: compare it with the page.");
    expect(checkSummary(RESULT, { ...about, source: "pages" }).lines.at(-1)).toMatch(/^That text was read from your pages by OpenAI\./);

    // ---- compared: details that could not be compared are counted apart, never as fine
    const unsure = checkSummary({ ...RESULT, not_checked: UNSURE.slice(0, 1) }, about);
    expect(unsure.level).toBe("unsure");
    expect(unsure.lines).toEqual([
      `1 detail in this explanation could not be compared. It is marked ${Q("Not checked")}.`,
      FOUND_NO_OTHER("the text you pasted"),
      LIMITS,
    ]);
    const both = checkSummary({ ...RESULT, unsupported: MARKED.slice(0, 2), not_checked: UNSURE }, about);
    expect(both.level).toBe("marked");
    expect(both.lines.slice(0, 3)).toEqual([
      `2 details in this explanation are not in the text you pasted. They are marked ${Q("Check the original")}.`,
      `4 details in this explanation could not be compared. They are marked ${Q("Not checked")}.`,
      FOUND_NO_OTHER("the text you pasted"),
    ]);

    // ---- the comparison could not be completed: nothing counts as compared, whatever the lists hold
    for (const [reason, words] of [
      ["no_document_text", "there was no text of the document to compare with"],
      ["check_failed", "it stopped with an error"],
      ["check_timed_out", "it took too long"],
    ]) {
      const stopped = checkSummary({ ...RESULT, checked: false, check_state: "incomplete", check_reason: reason, unsupported: MARKED, not_checked: UNSURE }, about);
      expect(stopped).toMatchObject({ state: "incomplete", level: "incomplete" });
      expect(stopped.lines).toEqual([
        `The check could not be completed: ${words}.`,
        `Nothing in this explanation was compared with your document. ${YOURSELF}`,
      ]);
      expect(stopped.unplaced).toEqual({ unsupported: [], notChecked: [] });
    }
    expect(checkSummary({ ...RESULT, checked: false, check_state: "incomplete", check_reason: "something_new" }, about).lines[0]).toBe("The check could not be completed.");

    // ---- nothing was compared
    const none = checkSummary({ ...RESULT, checked: false, check_state: "not_compared", check_reason: "check_off", unsupported: MARKED }, about);
    expect(none).toMatchObject({ state: "not_compared", level: "none" });
    expect(none.lines).toEqual(["This explanation was not compared with your document.", YOURSELF]);
    // a server from before the states
    expect(checkSummary({ ...RESULT, check_state: undefined, checked: false }, about).level).toBe("none");
    expect(checkSummary({ ...RESULT, check_state: undefined, checked: true }, about).lines[0]).toBe(FOUND_NONE("the text you pasted"));

    // the kinds in the sentence are the ones the server says it compares, not a list in the page
    expect(checkSummary(RESULT, { ...about, compared: ["date", "amount"] }).lines[0]).toBe(
      "The check found no date or amount of money in this explanation that is missing from the text you pasted."
    );
  });

  it("no sentence about a comparison says the explanation was verified, in any outcome (R65-W1)", () => {
    const outcomes = [
      RESULT,
      { ...RESULT, unsupported: MARKED },
      { ...RESULT, not_checked: UNSURE },
      { ...RESULT, unsupported: MARKED, not_checked: UNSURE },
      { ...RESULT, checked: false, check_state: "incomplete", check_reason: "check_failed" },
      { ...RESULT, checked: false, check_state: "not_compared", check_reason: "check_off" },
    ];
    for (const source of ["text", "photo", "pages"]) {
      for (const result of outcomes) {
        const { lines, state } = checkSummary(result, { source, compared: KINDS, provider: "OpenAI" });
        const said = lines.join(" ");
        expect(said).not.toMatch(OVERCLAIM);
        // a finished comparison always says what it is not
        if (state === "compared") expect(said).toContain("It does not show that the explanation is right, or that nothing is missing.");
      }
    }
    for (const answer of [
      { check_state: "compared", checked: true, unsupported: [{ kind: "date", value: "May 1" }], not_checked: [{ kind: "year", value: "2031", reason: "kind_not_compared" }] },
      { check_state: "incomplete", checked: false, check_reason: "check_timed_out" },
      { check_state: "not_compared", checked: false, check_reason: "check_off" },
    ]) {
      expect(answerNotes(answer, "text").map((n) => n.text).join(" ")).not.toMatch(OVERCLAIM);
    }
  });

  it("under an answer: findings, details not compared, an unfinished check and no check are four different lines", () => {
    expect(answerNotes({ check_state: "compared", checked: true, unsupported: [], not_checked: [] }, "text")).toEqual([]);
    expect(
      answerNotes(
        { check_state: "compared", checked: true, unsupported: [{ kind: "date", value: "May 1" }], not_checked: [{ kind: "year", value: "2031", reason: "kind_not_compared" }] },
        "photo"
      )
    ).toEqual([
      { level: "marked", text: `Check the original. ${Q("May 1")} (date) is not in the text read from your photo.` },
      { level: "unsure", text: `Not checked: ${Q("2031")} (year; this kind of detail is not compared). Look for it in the original.` },
    ]);
    // not completed: what the lists hold is not shown as a result
    expect(answerNotes({ check_state: "incomplete", checked: false, check_reason: "check_timed_out", unsupported: [{ kind: "date", value: "May 1" }] }, "text")).toEqual([
      { level: "incomplete", text: "The check of this answer could not be completed: it took too long. Nothing in it was compared with the document." },
    ]);
    expect(answerNotes({ check_state: "incomplete", checked: false }, "text")[0].text).toBe(
      "The check of this answer could not be completed. Nothing in it was compared with the document."
    );
    expect(answerNotes({ check_state: "not_compared", checked: false, check_reason: "check_off" }, "text")).toEqual([
      { level: "none", text: "This answer was not compared with the document." },
    ]);
    expect(answerNotes({}, "text")).toEqual([{ level: "none", text: "This answer was not compared with the document." }]);
  });

  it("several pages become one text that says where each page starts", () => {
    expect(pagesText([{ text: " Dear Dana, \n" }, { text: "Pay $42.10." }])).toBe("[Page 1]\nDear Dana,\n\n[Page 2]\nPay $42.10.");
    expect(pagesText(undefined)).toBe("");
    expect(unreadableNotes([{ text: "a", unreadable: null }, { text: "b", unreadable: "The corner is torn." }])).toBe("Page 2: The corner is torn.");
    expect(unreadableNotes([{ text: "a" }])).toBeNull();
  });

  it("a text is as long as the form sends it: a line break counts as two characters", () => {
    expect(sentLength("ab")).toBe(2);
    expect(sentLength("a\nb")).toBe(4);
    expect(sentLength("a\r\nb\n\nc")).toBe(9);
    expect(sentLength(undefined)).toBe(0);
  });

  it("the saved text carries every mark, and what the check did and did not do", () => {
    const stray = { part: "action", index: 7, kind: "date", value: "May 1" };
    const saved = understoodToText(
      { ...RESULT, unsupported: [...MARKED, stray], not_checked: UNSURE },
      [
        { question: "When?", answer: "By December 9.", checked: true, check_state: "compared", unsupported: [{ kind: "date", value: "December 9" }], not_checked: [] },
        { question: "How much?", answer: "$42.10.", checked: true, check_state: "compared", unsupported: [], not_checked: [] },
        { question: "Who?", answer: "City Water.", checked: false, check_state: "not_compared", check_reason: "check_off", unsupported: [] },
        { question: "Why?", answer: "A late fee.", checked: false, check_state: "incomplete", check_reason: "check_failed" },
      ],
      { source: "text", compared: KINDS, provider: "OpenAI" }
    );
    expect(saved).toContain(`Bill from City Water\n  [Check the original. ${Q("$99")} (amount of money) is not in the text you pasted.]`);
    expect(saved).toContain(`- Pay $42.10 (by December 5)\n  [Check the original. These are not in the text you pasted: ${Q("December 9")} (date), ${Q("5 pm")} (time).]`);
    expect(saved).toContain(`- Account 12345678\n  [Check the original. ${Q("12345679")} (number) is not in the text you pasted.]`);
    expect(saved).toContain(`A: By December 9.\n  [Check the original. ${Q("December 9")} (date) is not in the text you pasted.]`);
    expect(saved).toContain("A: $42.10.\n\nQ: Who?");
    expect(saved).toContain("A: City Water.\n  [This answer was not compared with the document.]");
    expect(saved).toContain("A: A late fee.\n  [The check of this answer could not be completed: it stopped with an error. Nothing in it was compared with the document.]");
    // what was not compared is saved beside its part too, on its own line
    expect(saved).toContain(
      `You owe $42.10. Pay it by December 5.\n  [Check the original. ${Q("December 9")} (date) is not in the text you pasted.]\n  [Not checked: ${Q("14 days")} (length of time; this kind of detail is not compared). Look for it in the original.]`
    );
    expect(saved).toContain(`- Amount due: $42.10\n  [Not checked: ${Q("5%")} (percentage; this kind of detail is not compared), ${Q("the 15th")} (date; it is not clear which date it means). Look for them in the original.]`);
    // the count and what is shown agree: the one with no place of its own is saved under the note
    expect(saved).toContain("7 details in this explanation are not in the text you pasted.");
    expect(saved).toContain("4 details in this explanation could not be compared.");
    expect(saved).toContain(`In a part of the explanation that is not shown on its own:\n  [Check the original. ${Q("May 1")} (date) is not in the text you pasted.]`);
    expect(saved).toContain("It does not show that the explanation is right, or that nothing is missing.");
    expect(saved).not.toMatch(/Checked:|\bevery\b/);

    // a comparison that did not finish: no mark is saved beside any part
    const stopped = understoodToText({ ...RESULT, checked: false, check_state: "incomplete", check_reason: "check_timed_out", unsupported: MARKED }, [], { source: "text", compared: KINDS });
    expect(stopped).not.toContain("Check the original.");
    expect(stopped).toContain("The check could not be completed: it took too long.");
    expect(stopped).toContain("Nothing in this explanation was compared with your document.");
  });
});

describe("before anything is sent", () => {
  it("the page says who the document goes to, by the name the server gives, and the buttons point at that", async () => {
    renderPage();
    const notice = (await ready()).closest("section");
    expect(notice.textContent).toContain(`When you press ${Q("Explain")}, the pages or the text you chose are sent to OpenAI, an outside company, which reads and explains them.`);
    expect(notice.textContent).toContain("Until you press it, nothing you choose here leaves this device.");
    expect(notice.textContent).toContain("TalkMotion does not keep the pages, the text or the explanation.");
    expect(notice.textContent).toContain("The explanation can be wrong.");
    for (const name of ["Explain this page", "Explain this text"]) {
      const button = screen.getByRole("button", { name });
      expect(button.getAttribute("aria-describedby")).toBe(notice.id);
      expect(button).toBeDisabled();
    }
    expect(screen.getByRole("heading", { level: 1, name: "Understand a document" })).toBeTruthy();
    expect(api.getExplainInfo).toHaveBeenCalledTimes(1);
    nothingSent();
  });

  it("the name is the server's, not one written into the page", async () => {
    api.getExplainInfo.mockResolvedValue({ ...INFO, provider: "Acme Language" });
    renderPage();
    const notice = (await ready()).closest("section");
    expect(notice.textContent).toContain("are sent to Acme Language, an outside company");
    expect(notice.textContent).not.toContain("OpenAI");
  });

  it("a test set-up is not called an outside company", async () => {
    api.getExplainInfo.mockResolvedValue({ ...INFO, provider: "a test stand-in", outside: false });
    renderPage();
    const notice = (await ready()).closest("section");
    expect(notice.textContent).toContain("are sent to a test stand-in. This is a test set-up: nothing goes to an outside company.");
    expect(notice.textContent).not.toContain("an outside company, which");
  });

  it("when the server cannot say who, nothing can be chosen or sent; Try again asks once more", async () => {
    api.getExplainInfo.mockRejectedValueOnce(new Error("Network error"));
    renderPage();
    expect(await screen.findByText("This page could not be loaded, so nothing can be sent.")).toBeTruthy();
    expect(screen.queryByTestId("ud-files")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Explain/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await ready();
    expect(api.getExplainInfo).toHaveBeenCalledTimes(2);
    expect(files()).toBeTruthy();
  });

  it("with no language service the page says so and offers nothing to send", async () => {
    api.getExplainInfo.mockResolvedValue({ ...INFO, available: false, provider: null });
    renderPage();
    expect(await screen.findByText("Documents cannot be explained right now: no language service is set up.")).toBeTruthy();
    expect(screen.queryByTestId("ud-files")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("choosing pages", () => {
  it("sends nothing: the pages are listed on the device and the page says so", async () => {
    renderPage();
    await ready();
    await choose(photo("one.jpg"), photo("two.jpg"));
    const list = screen.getByRole("list", { name: "Pages chosen" });
    expect(within(list).getAllByRole("listitem").map((li) => li.querySelector(".ud-pages__name").textContent)).toEqual(["Page 1", "Page 2"]);
    expect(within(list).getAllByRole("img").map((img) => img.getAttribute("alt"))).toEqual(["Page 1, small picture", "Page 2, small picture"]);
    expect(status()).toBe("2 pages added. 2 pages ready; nothing has been sent.");
    expect(screen.getByRole("button", { name: "Explain these 2 pages" })).toBeEnabled();
    nothingSent();
  });

  it("a page can be removed, one after the other, and the page says what is left", async () => {
    renderPage();
    await ready();
    await choose(photo("one.jpg"), photo("two.jpg"));
    fireEvent.click(screen.getByRole("button", { name: "Remove page 1" }));
    expect(status()).toBe("Page removed. 1 page ready; nothing has been sent.");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:page-1");
    expect(screen.getByRole("button", { name: "Explain this page" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Remove page 1" }));
    expect(status()).toBe("Page removed. No pages are chosen.");
    expect(screen.queryByRole("list", { name: "Pages chosen" })).toBeNull();
    expect(screen.getByRole("button", { name: "Explain this page" })).toBeDisabled();
    nothingSent();
  });

  it("no more pages than the server takes: the rest are named as not added", async () => {
    api.getExplainInfo.mockResolvedValue({ ...INFO, max_pages: 2 });
    renderPage();
    await ready();
    expect(screen.getByText(/^Up to 2 pages\./)).toBeTruthy();
    await choose(photo("one.jpg"), photo("two.jpg"), photo("three.jpg"));
    expect(screen.getAllByRole("listitem").filter((li) => li.querySelector(".ud-pages__name"))).toHaveLength(2);
    expect(status()).toBe(`2 pages added. 2 pages ready; nothing has been sent. ${Q("three.jpg")} was not added: 2 pages at most.`);
    expect(screen.getByRole("button", { name: "Add another page" })).toBeDisabled();
    expect(screen.getByText("2 pages at most. Remove one to add another.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove page 2" }));
    expect(screen.getByRole("button", { name: "Add another page" })).toBeEnabled();
  });

  it("a PDF becomes pages on the device, as many as there is room for; another kind of file is refused by name", async () => {
    const drawn = [photo("page-1.jpg"), photo("page-2.jpg")];
    pdf.pdfToPages.mockResolvedValue({ pages: drawn, total: 9 });
    api.getExplainInfo.mockResolvedValue({ ...INFO, max_pages: 3 });
    renderPage();
    await ready();
    expect(files().getAttribute("accept")).toBe("image/*,application/pdf");
    await choose(photo("cover.jpg"), new File(["%PDF"], "letter.pdf", { type: "application/pdf" }), new File(["x"], "notes.docx", { type: "application/msword" }));
    expect(pdf.pdfToPages).toHaveBeenCalledTimes(1);
    expect(pdf.pdfToPages.mock.calls[0][0].name).toBe("letter.pdf");
    expect(pdf.pdfToPages.mock.calls[0][1]).toEqual({ maxPages: 2 }); // one of three places is taken by the photo
    expect(status()).toBe(
      `3 pages added. 3 pages ready; nothing has been sent. ${Q("letter.pdf")} has 9 pages: only the first 2 were added. ${Q("notes.docx")} was not added: it is not a photo or a PDF.`
    );
    nothingSent();
  });

  it("a PDF that cannot be opened: the page says why, and the photos chosen with it stay", async () => {
    pdf.pdfToPages.mockRejectedValue(new Error(`${Q("locked.pdf")} is locked with a password.`));
    renderPage();
    await ready();
    await choose(photo("one.jpg"), new File(["%PDF"], "locked.pdf", { type: "application/pdf" }));
    expect(screen.getByRole("alert").textContent).toContain("is locked with a password.");
    expect(status()).toBe("1 page added. 1 page ready; nothing has been sent.");
    nothingSent();
  });

  it("a browser too old to open PDFs is offered photos only, is told why, and a PDF chosen anyway is refused by name", async () => {
    pdf.opensHere.mockReturnValue(false);
    renderPage();
    await ready();
    expect(screen.getByRole("heading", { name: "Photos" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Photos or a PDF" })).toBeNull();
    expect(screen.getByRole("button", { name: "Choose photos" })).toBeTruthy();
    expect(files().getAttribute("accept")).toBe("image/*");
    expect(screen.getByTestId("ud-no-pdf").textContent).toBe(
      "PDFs cannot be opened in this browser: it is too old for that. Take a photo of each page instead."
    );
    await choose(photo("one.jpg"), new File(["%PDF"], "letter.pdf", { type: "application/pdf" }), new File(["x"], "notes.docx", { type: "application/msword" }));
    expect(pdf.pdfToPages).not.toHaveBeenCalled();
    expect(status()).toBe(
      `1 page added. 1 page ready; nothing has been sent. ${Q("letter.pdf")} was not added: PDFs cannot be opened in this browser. Take photos of the pages instead. ${Q("notes.docx")} was not added: it is not a photo.`
    );
    nothingSent();
  });

  it("where PDFs can be opened, nothing says they cannot", async () => {
    renderPage();
    await ready();
    expect(screen.queryByTestId("ud-no-pdf")).toBeNull();
    expect(screen.getByRole("heading", { name: "Photos or a PDF" })).toBeTruthy();
  });
});

describe("sending", () => {
  it("one page is sent as a photo; the result names the photo as what it was compared with", async () => {
    api.explainPhoto.mockResolvedValue(RESULT);
    renderPage();
    await ready();
    const one = photo("one.jpg");
    await choose(one);
    fireEvent.click(screen.getByRole("button", { name: "Explain this page" }));
    const heading = await screen.findByRole("heading", { level: 2, name: "Bill from City Water" });
    expect(api.explainPhoto).toHaveBeenCalledTimes(1);
    expect(api.explainPhoto).toHaveBeenCalledWith(one);
    expect(api.readPage).not.toHaveBeenCalled();
    expect(api.explainText).not.toHaveBeenCalled();
    // a screen reader starts at the explanation
    expect(document.activeElement).toBe(heading);
    const note = screen.getByRole("note", { name: NOTE });
    expect(note.textContent).toContain(FOUND_NONE("the text read from your photo"));
    expect(note.textContent).toContain("That text was read from your photo by OpenAI. The reading can be wrong too: compare it with the page.");
    expect(note.textContent).toContain(LIMITS);
    expect(note.textContent).not.toMatch(OVERCLAIM);
    // nothing named is not shown as a pass: no tick, and not the look of a finding either
    expect(note.className).toContain("ud-check--compared");
    expect(note.querySelector(".anticon-check-circle, .anticon-check")).toBeNull();
    expect(note.querySelector(".anticon-info-circle")).toBeTruthy();
    const original = screen.getByRole("heading", { level: 2, name: "Your document" }).closest("section");
    expect(within(original).getByRole("img").getAttribute("alt")).toBe("Page 1 of 1 of your document");
    expect(within(original).getByRole("heading", { level: 3, name: "The text read from your photo" })).toBeTruthy();
    expect(within(original).getByText("Read by OpenAI. The reading can be wrong: compare it with the page.")).toBeTruthy();
    expect(within(original).getByLabelText("The text that was read").textContent).toBe(RESULT.text);
    expect(screen.queryByText(/^Check the original\./)).toBeNull();
  });

  it("several pages are read one by one, in order, and explained as one text", async () => {
    api.readPage
      .mockResolvedValueOnce({ text: "Dear Dana,", unreadable: null, model: "fake" })
      .mockResolvedValueOnce({ text: "Pay $42.10 by December 5.", unreadable: "The corner is torn.", model: "fake" });
    api.explainText.mockResolvedValue({ ...RESULT, text: "[Page 1]\nDear Dana,\n\n[Page 2]\nPay $42.10 by December 5." });
    renderPage();
    await ready();
    const [one, two] = [photo("one.jpg"), photo("two.jpg")];
    await choose(one, two);
    fireEvent.click(screen.getByRole("button", { name: "Explain these 2 pages" }));
    await screen.findByRole("heading", { level: 2, name: "Bill from City Water" });
    expect(api.readPage.mock.calls.map((c) => c[0])).toEqual([one, two]);
    expect(api.explainText).toHaveBeenCalledTimes(1);
    expect(api.explainText).toHaveBeenCalledWith("[Page 1]\nDear Dana,\n\n[Page 2]\nPay $42.10 by December 5.");
    expect(api.explainPhoto).not.toHaveBeenCalled();
    expect(screen.getByText("Page 2: The corner is torn.")).toBeTruthy();
    const original = screen.getByRole("heading", { level: 2, name: "Your document" }).closest("section");
    expect(within(original).getAllByRole("img").map((img) => img.getAttribute("alt"))).toEqual(["Page 1 of 2 of your document", "Page 2 of 2 of your document"]);
    expect(within(original).getByRole("heading", { level: 3, name: "The text read from your pages" })).toBeTruthy();
    expect(screen.getByRole("note", { name: NOTE }).textContent).toContain("that is missing from the text read from your pages.");
  });

  it("a page that cannot be read stops everything, by its number; a second try does not read the first page again", async () => {
    api.readPage
      .mockResolvedValueOnce({ text: "Dear Dana,", unreadable: null, model: "fake" })
      .mockRejectedValueOnce(new Error("Nothing could be read on this page. Try a clearer photo."))
      .mockResolvedValueOnce({ text: "Pay $42.10.", unreadable: null, model: "fake" });
    api.explainText.mockResolvedValue(RESULT);
    renderPage();
    await ready();
    await choose(photo("one.jpg"), photo("two.jpg"));
    fireEvent.click(screen.getByRole("button", { name: "Explain these 2 pages" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Page 2 could not be read. Nothing could be read on this page. Try a clearer photo. Nothing was explained.");
    expect(api.explainText).not.toHaveBeenCalled();
    expect(api.readPage).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Explain these 2 pages" }));
    await screen.findByRole("heading", { level: 2, name: "Bill from City Water" });
    expect(api.readPage).toHaveBeenCalledTimes(3);
    expect(api.explainText).toHaveBeenCalledWith("[Page 1]\nDear Dana,\n\n[Page 2]\nPay $42.10.");
  });

  it("more text than can be explained at once is not sent to be explained", async () => {
    api.getExplainInfo.mockResolvedValue({ ...INFO, max_chars: 40 });
    api.readPage.mockResolvedValue({ text: "A page with a good many words on it.", unreadable: null, model: "fake" });
    renderPage();
    await ready();
    await choose(photo("one.jpg"), photo("two.jpg"));
    fireEvent.click(screen.getByRole("button", { name: "Explain these 2 pages" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("These pages hold more text than can be explained at once (96 characters; 40 at most). Remove a page and try again.");
    expect(api.explainText).not.toHaveBeenCalled();
  });

  it("pasted text that is too long once its line breaks are counted is not sent", async () => {
    api.getExplainInfo.mockResolvedValue({ ...INFO, max_chars: 22 });
    renderPage();
    await ready();
    // 21 characters as typed, which the box allows; 23 as a form sends them
    fireEvent.change(screen.getByLabelText("Text of the document"), { target: { value: "Pay $42.10\nby Dec 5\n" + "." } });
    fireEvent.click(screen.getByRole("button", { name: "Explain this text" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("This text is longer than can be explained at once (23 characters with its line breaks; 22 at most). Take a part out and try again.");
    expect(api.explainText).not.toHaveBeenCalled();
  });

  it("pasted text is sent as text, trimmed, and compared with what was pasted", async () => {
    api.explainText.mockResolvedValue(RESULT);
    renderPage();
    await ready();
    fireEvent.change(screen.getByLabelText("Text of the document"), { target: { value: "  Your balance is due.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Explain this text" }));
    await screen.findByRole("heading", { level: 2, name: "Bill from City Water" });
    expect(api.explainText).toHaveBeenCalledWith("Your balance is due.");
    const original = screen.getByRole("heading", { level: 2, name: "Your document" }).closest("section");
    expect(within(original).queryByRole("img")).toBeNull();
    expect(within(original).getByRole("heading", { level: 3, name: "The text you pasted" })).toBeTruthy();
    expect(within(original).queryByText(/^Read by/)).toBeNull();
    expect(screen.getByRole("note", { name: NOTE }).textContent).not.toContain("was read from");
  });

  it("an error from the server is shown, and the pages stay to try again", async () => {
    api.explainPhoto.mockRejectedValue(new Error("Too many documents this hour; try again later"));
    renderPage();
    await ready();
    await choose(photo("one.jpg"));
    fireEvent.click(screen.getByRole("button", { name: "Explain this page" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Too many documents this hour; try again later");
    expect(screen.getByRole("list", { name: "Pages chosen" })).toBeTruthy();
  });
});

describe("what is going on is said beside the button that was pressed", () => {
  it("each part of the page has its own line, and only the part that was used fills it", async () => {
    renderPage();
    await ready();
    const lines = [...document.querySelectorAll(".ud-status")];
    expect(lines.map((l) => [l.getAttribute("role"), l.dataset.part, l.textContent])).toEqual([["status", "pages", ""], ["status", "text", ""]]);
    expect(part("Photos or a PDF").contains(lines[0])).toBe(true);
    expect(part("Or paste the text").contains(lines[1])).toBe(true);
    await choose(photo("one.jpg"));
    expect(status("pages")).toBe("1 page added. 1 page ready; nothing has been sent.");
    expect(status("text")).toBe("");
  });

  it("while the pages are read, the pages part says which page; the text part says nothing", async () => {
    const first = later();
    api.readPage.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ text: "Pay $42.10.", unreadable: null, model: "fake" });
    api.explainText.mockResolvedValue(RESULT);
    renderPage();
    await ready();
    await choose(photo("one.jpg"), photo("two.jpg"));
    fireEvent.click(screen.getByRole("button", { name: "Explain these 2 pages" }));
    await waitFor(() => expect(status("pages")).toBe("Reading page 1 of 2. Each page can take up to half a minute."));
    expect(status("text")).toBe("");
    await act(async () => {
      first.done({ text: "Dear Dana,", unreadable: null, model: "fake" });
    });
    await screen.findByRole("heading", { level: 2, name: "Bill from City Water" });
  });

  it("while pasted text is read, the text part says so, and the line about the pages is gone", async () => {
    const answer = later();
    api.explainText.mockReturnValueOnce(answer.promise);
    renderPage();
    await ready();
    await choose(photo("one.jpg"));
    expect(status("pages")).not.toBe("");
    fireEvent.change(screen.getByLabelText("Text of the document"), { target: { value: "Your balance is due." } });
    fireEvent.click(screen.getByRole("button", { name: "Explain this text" }));
    await waitFor(() => expect(status("text")).toBe("Reading it. This can take up to half a minute."));
    expect(status("pages")).toBe("");
    await act(async () => {
      answer.done(RESULT);
    });
    await screen.findByRole("heading", { level: 2, name: "Bill from City Water" });
  });

  it("what went wrong with the pages is said in the pages part; with the text, in the text part; never both", async () => {
    api.explainPhoto.mockRejectedValue(new Error("Too many documents this hour; try again later"));
    api.explainText.mockRejectedValue(new Error("The text could not be explained."));
    renderPage();
    await ready();
    await choose(photo("one.jpg"));
    fireEvent.click(screen.getByRole("button", { name: "Explain this page" }));
    const first = await screen.findByRole("alert");
    expect(part("Photos or a PDF").contains(first)).toBe(true);
    expect(within(part("Or paste the text")).queryByRole("alert")).toBeNull();
    fireEvent.change(screen.getByLabelText("Text of the document"), { target: { value: "Your balance is due." } });
    fireEvent.click(screen.getByRole("button", { name: "Explain this text" }));
    const second = await within(part("Or paste the text")).findByRole("alert");
    expect(second.textContent).toContain("The text could not be explained.");
    expect(within(part("Photos or a PDF")).queryByRole("alert")).toBeNull();
    expect(screen.getAllByRole("alert")).toHaveLength(1);
  });
});

describe("the explanation with the original", () => {
  const explained = async (result) => {
    api.explainText.mockResolvedValue(result);
    renderPage();
    await ready();
    fireEvent.change(screen.getByLabelText("Text of the document"), { target: { value: "Your balance is due." } });
    fireEvent.click(screen.getByRole("button", { name: "Explain this text" }));
    await screen.findByRole("heading", { level: 2, name: result.title });
  };

  it("what the server did not find is marked beside the part it is in, in words", async () => {
    await explained({ ...RESULT, unsupported: MARKED });
    const note = screen.getByRole("note", { name: NOTE });
    expect(note.textContent).toContain(`6 details in this explanation are not in the text you pasted. They are marked ${Q("Check the original")}.`);
    const section = screen.getByRole("heading", { level: 2, name: RESULT.title }).closest("section");
    const marks = [...section.querySelectorAll(".ud-mark")].map((p) => p.textContent.trim());
    expect(marks).toEqual([
      `Check the original. ${Q("$99")} (amount of money) is not in the text you pasted.`,
      `Check the original. ${Q("December 9")} (date) is not in the text you pasted.`,
      `Check the original. These are not in the text you pasted: ${Q("December 9")} (date), ${Q("5 pm")} (time).`,
      `Check the original. ${Q("12345679")} (number) is not in the text you pasted.`,
      `Check the original. ${Q("$5")} (amount of money) is not in the text you pasted.`,
    ]);
    // each one sits in the item it is about, and the item beside it has none
    expect(within(screen.getByText("Pay $42.10").closest("li")).getByRole("note").textContent).toContain(Q("5 pm"));
    expect(within(screen.getByText("Account 12345678").closest("li")).getByRole("note").textContent).toContain(Q("12345679"));
    expect(within(screen.getByText("Amount due: $42.10").closest("li")).queryByRole("note")).toBeNull();
    // the title's mark follows the title, the summary's follows the summary
    expect(screen.getByRole("heading", { level: 2, name: RESULT.title }).nextElementSibling.textContent).toContain(Q("$99"));
    expect(section.querySelector(".ex-summary").nextElementSibling.textContent).toContain(Q("December 9"));
  });

  it("a detail that could not be compared is marked apart from one that is not in the document, beside its part", async () => {
    await explained({ ...RESULT, unsupported: MARKED.slice(1, 2), not_checked: UNSURE });
    const note = screen.getByRole("note", { name: NOTE });
    expect(note.textContent).toContain(`1 detail in this explanation is not in the text you pasted. It is marked ${Q("Check the original")}.`);
    expect(note.textContent).toContain(`4 details in this explanation could not be compared. They are marked ${Q("Not checked")}.`);
    expect(note.textContent).toContain(FOUND_NO_OTHER("the text you pasted"));
    expect(note.className).toContain("ud-check--marked");
    const section = screen.getByRole("heading", { level: 2, name: RESULT.title }).closest("section");
    // the summary has one of each: two lines, the finding first, and they do not look the same
    const [finding, unsure] = [section.querySelector(".ex-summary").nextElementSibling, section.querySelector(".ex-summary").nextElementSibling.nextElementSibling];
    expect(finding.textContent.trim()).toBe(`Check the original. ${Q("December 9")} (date) is not in the text you pasted.`);
    expect(finding.className).toBe("ud-mark");
    expect(unsure.textContent.trim()).toBe(`Not checked: ${Q("14 days")} (length of time; this kind of detail is not compared). Look for it in the original.`);
    expect(unsure.className).toBe("ud-mark ud-mark--unsure");
    expect(unsure.querySelector(".anticon-question-circle")).toBeTruthy();
    expect(finding.querySelector(".anticon-warning")).toBeTruthy();
    // in the lists, each sits in the item it is about
    expect(within(screen.getByText("Pay $42.10").closest("li")).getByRole("note").textContent.trim()).toBe(
      `Not checked: ${Q("fifty dollars")} (amount of money; it is written in words). Look for it in the original.`
    );
    expect(within(screen.getByText("Amount due: $42.10").closest("li")).getByRole("note").textContent).toContain(Q("the 15th"));
    expect(within(screen.getByText("Account 12345678").closest("li")).queryByRole("note")).toBeNull();
  });

  it("only details that could not be compared: the note is not a finding and not a pass", async () => {
    await explained({ ...RESULT, not_checked: UNSURE.slice(0, 1) });
    const note = screen.getByRole("note", { name: NOTE });
    expect(note.className).toContain("ud-check--unsure");
    expect(note.textContent).toContain(`1 detail in this explanation could not be compared. It is marked ${Q("Not checked")}.`);
    expect(note.textContent).not.toContain("is not in the text you pasted");
    expect(note.querySelector(".anticon-check-circle")).toBeNull();
  });

  it("a mark for a part the page does not show is still shown, under the note that counts it (R65-W2)", async () => {
    const strays = [
      { part: "action", index: 5, kind: "date", value: "May 1" },
      { part: "footer", index: null, kind: "amount", value: "$7" },
    ];
    const strayUnsure = [{ part: "key_fact", index: 9, kind: "year", value: "2031", reason: "kind_not_compared" }];
    await explained({ ...RESULT, unsupported: [...MARKED.slice(0, 1), ...strays], not_checked: strayUnsure });
    const note = screen.getByRole("note", { name: NOTE });
    expect(note.textContent).toContain("3 details in this explanation are not in the text you pasted.");
    expect(note.textContent).toContain("1 detail in this explanation could not be compared.");
    const elsewhere = note.querySelector(".ud-check__elsewhere");
    expect(elsewhere.textContent).toContain("In a part of the explanation that is not shown on its own:");
    expect([...elsewhere.querySelectorAll(".ud-mark")].map((p) => p.textContent.trim())).toEqual([
      `Check the original. These are not in the text you pasted: ${Q("May 1")} (date), ${Q("$7")} (amount of money).`,
      `Not checked: ${Q("2031")} (year; this kind of detail is not compared). Look for it in the original.`,
    ]);
    // as many are shown as are counted: 3 findings (1 beside the title, 2 here) and 1 not compared
    const all = [...document.querySelectorAll(".ud-explained .ud-mark")].map((p) => p.textContent);
    expect(all.filter((s) => /Check the original/.test(s)).join(" ").match(/\u201c/g)).toHaveLength(3);
    expect(all.filter((s) => /Not checked/.test(s)).join(" ").match(/\u201c/g)).toHaveLength(1);
    // with a place for each, that part of the note is not there
    expect(screen.getByRole("heading", { level: 2, name: RESULT.title }).nextElementSibling.textContent).toContain(Q("$99"));
  });

  it("with a place for each mark, the note has no list of its own", async () => {
    await explained({ ...RESULT, unsupported: MARKED, not_checked: UNSURE });
    expect(screen.getByRole("note", { name: NOTE }).querySelector(".ud-check__elsewhere")).toBeNull();
  });

  it("the check could not be completed: the page says so and why, and marks nothing as found or as fine", async () => {
    await explained({ ...RESULT, checked: false, check_state: "incomplete", check_reason: "check_timed_out", unsupported: MARKED, not_checked: UNSURE });
    const note = screen.getByRole("note", { name: NOTE });
    expect(note.textContent.trim()).toBe(
      `The check could not be completed: it took too long.Nothing in this explanation was compared with your document. ${YOURSELF}`
    );
    expect(note.className).toContain("ud-check--incomplete");
    expect(note.querySelector(".anticon-warning")).toBeTruthy();
    // no mark beside any part, and none of the sentences of a finished comparison
    expect(document.querySelectorAll(".ud-mark")).toHaveLength(0);
    expect(document.querySelector(".ud-explained").textContent).not.toMatch(/The check found no|Check the original\.|Not checked:/);
    // the explanation itself is still shown
    expect(screen.getByText("Pay $42.10")).toBeTruthy();
  });

  it("no text of the document to compare with is an unfinished check, not 'nothing found'", async () => {
    await explained({ ...RESULT, text: "", checked: false, check_state: "incomplete", check_reason: "no_document_text" });
    const note = screen.getByRole("note", { name: NOTE });
    expect(note.textContent).toContain("The check could not be completed: there was no text of the document to compare with.");
    expect(note.textContent).not.toContain("The check found no");
  });

  it("nothing was compared: the page says so and marks nothing", async () => {
    await explained({ ...RESULT, checked: false, check_state: "not_compared", check_reason: "check_off", unsupported: MARKED, not_checked: UNSURE });
    const note = screen.getByRole("note", { name: NOTE });
    expect(note.textContent.trim()).toBe(`This explanation was not compared with your document.${YOURSELF}`);
    expect(note.className).toContain("ud-check--none");
    expect(document.querySelectorAll(".ud-mark")).toHaveLength(0);
  });

  it("the three outcomes never look like each other: a different first sentence and a different look", async () => {
    const seen = [];
    for (const result of [
      RESULT,
      { ...RESULT, unsupported: MARKED.slice(0, 1) },
      { ...RESULT, not_checked: UNSURE.slice(0, 1) },
      { ...RESULT, checked: false, check_state: "incomplete", check_reason: "check_failed" },
      { ...RESULT, checked: false, check_state: "not_compared", check_reason: "check_off" },
    ]) {
      const view = renderWithProviders(<UnderstandPage />, { route: "/explain" });
      api.explainText.mockResolvedValue(result);
      await within(view.container).findByRole("heading", { level: 2, name: "Before you send anything" });
      fireEvent.change(within(view.container).getByLabelText("Text of the document"), { target: { value: "Your balance is due." } });
      fireEvent.click(within(view.container).getByRole("button", { name: "Explain this text" }));
      const note = await within(view.container).findByRole("note", { name: NOTE });
      seen.push({ look: note.className, first: note.querySelector(".ud-check__first").textContent.trim() });
      view.unmount();
    }
    expect(new Set(seen.map((s) => s.look)).size).toBe(5);
    expect(new Set(seen.map((s) => s.first)).size).toBe(5);
  });

  it("the kinds named are the ones the server says it compares; an older server's list is used when that is all there is", async () => {
    api.getExplainInfo.mockResolvedValue({ ...INFO, check: { ...INFO.check, compared: ["date", "amount"] } });
    await explained(RESULT);
    expect(screen.getByRole("note", { name: NOTE }).textContent).toContain("The check found no date or amount of money in this explanation that is missing from the text you pasted.");
  });

  it("from a server that says only 'checked', the page still says no more than that", async () => {
    api.getExplainInfo.mockResolvedValue({ ...INFO, check: undefined, checks: ["date", "time"] });
    const old = { ...RESULT, unsupported: MARKED.slice(0, 1) };
    delete old.check_state;
    delete old.check_reason;
    delete old.not_checked;
    await explained(old);
    const note = screen.getByRole("note", { name: NOTE });
    expect(note.textContent).toContain("1 detail in this explanation is not in the text you pasted.");
    expect(note.textContent).toContain("The check found no other date or time in this explanation that is missing from the text you pasted.");
    expect(note.textContent).not.toMatch(OVERCLAIM);
  });

  it("important, and what could not be read, are said in words", async () => {
    await explained({ ...RESULT, unreadable: "The bottom line is cut off." });
    expect(screen.getByText(/This looks important/).closest("p").textContent).toMatch(/^\s*Important\./);
    expect(screen.getByText("Some parts could not be read.").closest("p").textContent).toContain("The bottom line is cut off.");
  });

  it("an answer is marked like the explanation; one that was not compared, or whose check did not finish, says so", async () => {
    await explained(RESULT);
    api.askAboutDocument
      .mockResolvedValueOnce({ answer: "By December 9.", model: "fake", checked: true, check_state: "compared", check_reason: null, unsupported: [{ kind: "date", value: "December 9" }], not_checked: [] })
      .mockResolvedValueOnce({ answer: "$42.10.", model: "fake", checked: true, check_state: "compared", check_reason: null, unsupported: [], not_checked: [] })
      .mockResolvedValueOnce({ answer: "City Water.", model: "fake" })
      .mockResolvedValueOnce({
        answer: "Within 14 days, or by December 9.",
        model: "fake",
        checked: true,
        check_state: "compared",
        check_reason: null,
        unsupported: [{ kind: "date", value: "December 9" }],
        not_checked: [{ kind: "length_of_time", value: "14 days", reason: "kind_not_compared" }],
      })
      .mockResolvedValueOnce({ answer: "A late fee of $5.", model: "fake", checked: false, check_state: "incomplete", check_reason: "check_failed", unsupported: [{ kind: "amount", value: "$5" }], not_checked: [] });
    const ask = async (q) => {
      fireEvent.change(screen.getByLabelText("Your question"), { target: { value: q } });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Ask" }));
      });
    };
    await ask("When do I pay?");
    expect(api.askAboutDocument).toHaveBeenCalledWith(RESULT.text, "When do I pay?");
    const first = screen.getByText("When do I pay?").closest(".ex-qa");
    expect(within(first).getByRole("note").textContent.trim()).toBe(`Check the original. ${Q("December 9")} (date) is not in the text you pasted.`);
    await ask("How much?");
    expect(within(screen.getByText("How much?").closest(".ex-qa")).queryByRole("note")).toBeNull();
    await ask("Who sent it?");
    const third = within(screen.getByText("Who sent it?").closest(".ex-qa")).getByRole("note");
    expect(third.textContent.trim()).toBe("This answer was not compared with the document.");
    expect(third.className).toBe("ud-mark ud-mark--none");
    // a finding and a detail that was not compared, in one answer: two lines, the finding first
    await ask("How long do I have?");
    const fourth = within(screen.getByText("How long do I have?").closest(".ex-qa")).getAllByRole("note");
    expect(fourth.map((n) => n.textContent.trim())).toEqual([
      `Check the original. ${Q("December 9")} (date) is not in the text you pasted.`,
      `Not checked: ${Q("14 days")} (length of time; this kind of detail is not compared). Look for it in the original.`,
    ]);
    expect(fourth.map((n) => n.className)).toEqual(["ud-mark ud-mark--marked", "ud-mark ud-mark--unsure"]);
    // a check that did not finish: said, and what it had listed is not shown as a result
    await ask("Is there a fee?");
    const fifth = within(screen.getByText("Is there a fee?").closest(".ex-qa")).getAllByRole("note");
    expect(fifth.map((n) => n.textContent.trim())).toEqual([
      "The check of this answer could not be completed: it stopped with an error. Nothing in it was compared with the document.",
    ]);
    expect(fifth[0].className).toBe("ud-mark ud-mark--incomplete");
    // the box says where the question goes
    expect(screen.getByLabelText("Your question").getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText(/Your question and the document's text are sent to OpenAI\./)).toBeTruthy();
  });

  it("with no text read, no question can be asked, and the page says why", async () => {
    await explained({ ...RESULT, text: "", checked: false, check_state: "incomplete", check_reason: "no_document_text" });
    expect(screen.queryByLabelText("Your question")).toBeNull();
    expect(screen.getByText("No text could be read, so questions about it cannot be answered.")).toBeTruthy();
    expect(screen.getByText("No text could be read.")).toBeTruthy();
  });

  it("a narrow screen shows one at a time: two buttons that say which", async () => {
    await explained(RESULT);
    const root = document.querySelector(".ud-result");
    const group = screen.getByRole("group", { name: "What to show" });
    const [explanation, original] = within(group).getAllByRole("button");
    expect([explanation.textContent, original.textContent]).toEqual(["Explanation", "Your document"]);
    expect(root.getAttribute("data-show")).toBe("explained");
    expect([explanation.getAttribute("aria-pressed"), original.getAttribute("aria-pressed")]).toEqual(["true", "false"]);
    fireEvent.click(original);
    expect(root.getAttribute("data-show")).toBe("original");
    expect([explanation.getAttribute("aria-pressed"), original.getAttribute("aria-pressed")]).toEqual(["false", "true"]);
  });

  it("Another document: the pages, the text and what was read are gone from the page", async () => {
    api.explainPhoto.mockResolvedValue(RESULT);
    renderPage();
    await ready();
    await choose(photo("one.jpg"));
    fireEvent.click(screen.getByRole("button", { name: "Explain this page" }));
    await screen.findByRole("heading", { level: 2, name: RESULT.title });
    fireEvent.click(screen.getByRole("button", { name: "Another document" }));
    await ready();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:page-1");
    expect(screen.queryByRole("list", { name: "Pages chosen" })).toBeNull();
    expect(screen.getByLabelText("Text of the document").value).toBe("");
    expect(screen.queryByText(RESULT.summary)).toBeNull();
  });

  it("Another document after pasted text: the box for text is empty again", async () => {
    api.explainText.mockResolvedValue(RESULT);
    renderPage();
    await ready();
    fireEvent.change(screen.getByLabelText("Text of the document"), { target: { value: "Your balance is due." } });
    fireEvent.click(screen.getByRole("button", { name: "Explain this text" }));
    await screen.findByRole("heading", { level: 2, name: RESULT.title });
    fireEvent.click(screen.getByRole("button", { name: "Another document" }));
    await ready();
    expect(screen.getByLabelText("Text of the document").value).toBe("");
    expect(screen.getByRole("button", { name: "Explain this text" })).toBeDisabled();
    expect(status("text")).toBe("");
  });
});

describe("/explain", () => {
  const render = (flags) =>
    renderWithProviders(<ExplainEntry />, { route: "/explain", preloadedState: { flags: flagsState(flags) } });

  it("without the flag is the page from before: a photo is sent when it is chosen, and the new routes are not asked", async () => {
    render({ conversation_v2: true });
    expect(screen.getByText("Understand a letter or form")).toBeTruthy();
    expect(screen.getByTestId("ex-photo")).toBeTruthy();
    expect(screen.queryByText("Before you send anything")).toBeNull();
    await waitFor(() => expect(api.getExplainInfo).not.toHaveBeenCalled());
  });

  it("with the flag is Understand a document", async () => {
    render({ conversation_v2: true, document_check: true });
    await ready();
    expect(screen.getByRole("heading", { level: 1, name: "Understand a document" })).toBeTruthy();
    expect(screen.queryByTestId("ex-photo")).toBeNull();
    expect(api.getExplainInfo).toHaveBeenCalledTimes(1);
  });
});
