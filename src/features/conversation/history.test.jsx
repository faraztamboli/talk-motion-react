/**
 * The list of a person's conversations (Deaf-first WP13, flag history_privacy): search, dates,
 * bookmarks, the person's own title and note, deleting one or several, pages.
 *
 * The server here is a set of stand-in functions. What they are asked is checked; what a real
 * server answers is checked in the API's own tests (server/api/tests/test_history.py).
 */
import "../videoSubtitles/testI18n";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import ConversationHistory from "./pages/ConversationHistory";
import HistoryList, { dayAfter, dayStart, otherPeople } from "./pages/HistoryList";
import { rememberSituation, situationOf } from "./presets";

const api = vi.hoisted(() => ({
  listHistory: vi.fn(),
  setConversationMark: vi.fn(),
  deleteConversations: vi.fn(),
  downloadTranscript: vi.fn(),
  listConversations: vi.fn(),
  deleteConversation: vi.fn(),
}));
vi.mock("./api", () => api);
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));

const ME = "user-me";
const person = (id, name, userId = null) => ({ participant_id: id, display_name: name, user_id: userId });

function item(id, { owner = true, title = null, note = null, bookmarked = false, match = null, ...conversation } = {}) {
  return {
    conversation: {
      id,
      status: "ended",
      started_at: "2026-12-20T10:00:00Z",
      ended_at: "2026-12-20T10:12:00Z",
      owner_id: owner ? ME : "user-dana",
      settings: {},
      temporary: false,
      delete_after: null,
      words_deleted_at: null,
      participants: [person("p1", "Me", ME), person("p2", "Dana", "user-dana")],
      ...conversation,
    },
    mine: { title, note, bookmarked },
    is_owner: owner,
    match,
  };
}

// 41 days: not the number of the usual set-up, so a number written into the page would show.
const page = (items, next = null) => ({ items, next_cursor: next, backup_days: 41 });

function renderList(ui = <HistoryList />) {
  return renderWithProviders(ui, {
    route: "/conversation/history",
    preloadedState: {
      flags: flagsState({ conversation_v2: true, history_privacy: true }),
      apiAuth: { user: { id: ME }, status: "authenticated" },
    },
  });
}

const row = (title) => screen.getByRole("heading", { level: 2, name: title }).closest("li");
// The line that says, for everyone and for a screen reader, how many there are and what just happened.
const says = (text) => waitFor(() => expect(screen.getByRole("status").textContent).toBe(text));
const answer = async (name) => {
  const box = await screen.findByRole("alertdialog");
  await act(async () => {
    fireEvent.click(within(box).getByRole("button", { name }));
  });
};

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.listConversations.mockResolvedValue([]);
});

describe("days chosen in a date box", () => {
  it("start at the first moment of the day here, and 'to' includes its whole day", () => {
    const from = dayStart("2026-12-25");
    expect([from.getFullYear(), from.getMonth(), from.getDate(), from.getHours(), from.getMinutes()]).toEqual([2026, 11, 25, 0, 0]);
    const before = dayAfter("2026-12-31");
    expect([before.getFullYear(), before.getMonth(), before.getDate(), before.getHours()]).toEqual([2027, 0, 1, 0]);
    expect(dayStart("")).toBeNull();
    expect(dayStart("25/12/2026")).toBeNull();
    expect(dayAfter(undefined)).toBeNull();
  });
});

describe("who a conversation was with", () => {
  it("is everyone but the person reading, or the name typed for the other person on one phone", () => {
    const c = item("c1").conversation;
    expect(otherPeople(c, ME)).toEqual(["Dana"]);
    // read by Dana, whose conversation it is not: the starter is another person to her
    expect(otherPeople(c, "user-dana")).toEqual(["Me"]);
    expect(otherPeople({ participants: [person("p1", "Me", ME)], settings: { partner_label: "Pharmacist" } }, ME)).toEqual(["Pharmacist"]);
    expect(otherPeople({ participants: [], settings: {} }, ME)).toEqual([]);
  });
});

describe("the list of my conversations", () => {
  it("shows each conversation with its title or who it was with, and what is true of it, in words", async () => {
    api.listHistory.mockResolvedValue(
      page([
        item("c1", { title: "Pharmacy, Tuesday", note: "Ask about the refill.", bookmarked: true }),
        item("c2", { owner: false }),
        item("c3", { status: "open", ended_at: null }),
        item("c4", { temporary: true, delete_after: "2026-12-20T10:27:00Z" }),
        item("c5", { settings: { private: true }, words_deleted_at: "2026-12-20T10:30:00Z" }),
      ])
    );
    renderList();
    expect(await screen.findByRole("heading", { level: 1, name: /My conversations/ })).toBeTruthy();
    const first = await waitFor(() => row("Pharmacy, Tuesday"));
    expect(first.textContent).toContain("With Dana");
    expect(first.textContent).toContain("My note: Ask about the refill.");
    expect(within(first).getByText("Bookmarked")).toBeTruthy();
    expect(within(first).getByRole("button", { name: "Bookmark" }).getAttribute("aria-pressed")).toBe("true");
    expect(first.textContent).toContain("12 min");

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    expect(rows[1].textContent).toContain("Started by someone else");
    expect(within(rows[1]).getByRole("button", { name: "Remove from my list" })).toBeTruthy();
    expect(within(rows[1]).queryByRole("button", { name: "Delete" })).toBeNull();
    expect(within(rows[2]).getByRole("link", { name: "Continue" }).getAttribute("href")).toBe("/conversation/c3");
    expect(rows[2].textContent).toContain("Open");
    expect(rows[3].textContent).toMatch(/Not kept: deleted at \d/);
    // Private mode at a location: its words are deleted, so no title or note, and no transcript.
    expect(rows[4].textContent).toContain("Private mode");
    expect(rows[4].textContent).toContain("Words deleted");
    expect(within(rows[4]).queryByRole("button", { name: "Title and note" })).toBeNull();
    expect(rows[4].textContent).toContain("Private mode: no title or note");
    expect(within(rows[4]).queryByRole("button", { name: "Save transcript" })).toBeNull();

    await says("Showing 5 conversations.");
    expect(screen.getByRole("link", { name: /How long they are kept/ }).getAttribute("href")).toBe("/me/privacy");
    // Every box that selects a conversation says which one.
    expect(within(first).getByRole("checkbox").getAttribute("aria-label")).toMatch(/^Select: Pharmacy, Tuesday, /);
  });

  it("asks the server for what was searched: words, days in this device's time, bookmarked only", async () => {
    api.listHistory.mockResolvedValue(page([item("c1")]));
    renderList();
    await waitFor(() => expect(api.listHistory).toHaveBeenCalledTimes(1));
    expect(api.listHistory.mock.calls[0][0]).toEqual({ q: "", from: null, before: null, bookmarked: false, cursor: null, limit: 20 });

    api.listHistory.mockResolvedValue(
      page([item("c7", { match: { found_in: ["words", "note"], words: "the refill is ready on Friday" } })])
    );
    fireEvent.change(screen.getByLabelText("Search for"), { target: { value: "refill" } });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-12-24" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Bookmarked only" }));
    // Nothing is asked while the person is still typing: only Search asks.
    expect(api.listHistory).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
    });
    const asked = api.listHistory.mock.calls[1][0];
    expect(asked.q).toBe("refill");
    expect(asked.bookmarked).toBe(true);
    expect([asked.from.getFullYear(), asked.from.getMonth(), asked.from.getDate()]).toEqual([2026, 11, 1]);
    expect([asked.before.getMonth(), asked.before.getDate(), asked.before.getHours()]).toEqual([11, 25, 0]);
    expect(asked.cursor).toBeNull();

    // Where it was found is said in words, with the words that matched.
    const found = await waitFor(() => row("With Dana"));
    expect(found.textContent).toContain("Found in what was said, your note.");
    expect(found.querySelector("q").textContent).toBe("the refill is ready on Friday");
    await says("Showing 1 conversation.");

    // Nothing matches: said, with a way back.
    api.listHistory.mockResolvedValue(page([]));
    fireEvent.change(screen.getByLabelText("Search for"), { target: { value: "zebra" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
    });
    expect(await screen.findByText("No conversation matches what you asked for.")).toBeTruthy();
    await says("No conversation matches.");
    api.listHistory.mockResolvedValue(page([item("c1")]));
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Show all" })[0]);
    });
    expect(api.listHistory.mock.calls.at(-1)[0]).toMatchObject({ q: "", from: null, before: null, bookmarked: false });
    expect(screen.getByLabelText("Search for").value).toBe("");
  });

  it("shows more from where the last page ended, and keeps what is already there", async () => {
    api.listHistory.mockResolvedValueOnce(page([item("c1", { title: "One" }), item("c2", { title: "Two" })], "cursor-1"));
    renderList();
    await waitFor(() => row("Two"));
    await says("Showing 2 conversations. There are more.");
    api.listHistory.mockResolvedValueOnce(page([item("c3", { title: "Three" })], null));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    });
    expect(api.listHistory.mock.calls[1][0]).toMatchObject({ cursor: "cursor-1", q: "" });
    expect(screen.getAllByRole("listitem").map((li) => li.querySelector("h2").textContent.trim())).toEqual(["One", "Two", "Three"]);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    await says("Showing 3 conversations.");
  });

  it("an answer to an older search does not replace a newer one", async () => {
    let older;
    api.listHistory.mockReturnValueOnce(new Promise((resolve) => (older = resolve)));
    renderList();
    api.listHistory.mockResolvedValueOnce(page([item("c2", { title: "The newer answer" })]));
    fireEvent.change(screen.getByLabelText("Search for"), { target: { value: "new" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
    });
    await waitFor(() => row("The newer answer"));
    await act(async () => older(page([item("c1", { title: "The older answer" })])));
    expect(screen.queryByText("The older answer")).toBeNull();
    expect(row("The newer answer")).toBeTruthy();
  });

  it("keeps a title and a note that only this person sees, and a bookmark", async () => {
    api.listHistory.mockResolvedValue(page([item("c1")]));
    renderList();
    const li = await waitFor(() => row("With Dana"));
    fireEvent.click(within(li).getByRole("button", { name: "Title and note" }));
    const form = screen.getByRole("form", { name: "Your title and note for: With Dana" });
    expect(form.textContent).toContain("Only you see these. The other people in the conversation do not.");
    fireEvent.change(within(form).getByLabelText("Title"), { target: { value: "Dentist" } });
    fireEvent.change(within(form).getByLabelText("Note"), { target: { value: "Next visit in March." } });
    api.setConversationMark.mockResolvedValueOnce({ title: "Dentist", note: "Next visit in March.", bookmarked: false });
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    });
    expect(api.setConversationMark).toHaveBeenCalledWith("c1", { title: "Dentist", note: "Next visit in March." });
    const renamed = row("Dentist");
    expect(renamed.textContent).toContain("My note: Next visit in March.");
    expect(renamed.textContent).toContain("With Dana");
    expect(screen.queryByRole("form")).toBeNull();

    api.setConversationMark.mockResolvedValueOnce({ title: "Dentist", note: "Next visit in March.", bookmarked: true });
    await act(async () => {
      fireEvent.click(within(renamed).getByRole("button", { name: "Bookmark" }));
    });
    expect(api.setConversationMark).toHaveBeenLastCalledWith("c1", { bookmarked: true });
    expect(within(row("Dentist")).getByRole("button", { name: "Bookmark" }).getAttribute("aria-pressed")).toBe("true");

    // A change the server refuses leaves the form open with what was typed.
    fireEvent.click(within(row("Dentist")).getByRole("button", { name: "Title and note" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Dentist, again" } });
    api.setConversationMark.mockRejectedValueOnce(new Error("Not saved"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(screen.getByLabelText("Title").value).toBe("Dentist, again");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(row("Dentist")).toBeTruthy();
  });

  it("says what deleting does before it is done: for everyone if I started it, only my list if I did not", async () => {
    api.listHistory.mockResolvedValue(page([item("c1", { title: "Mine" }), item("c2", { title: "Theirs", owner: false })]));
    renderList();
    await waitFor(() => row("Mine"));

    fireEvent.click(within(row("Mine")).getByRole("button", { name: "Delete" }));
    let box = await screen.findByRole("alertdialog");
    expect(box.textContent).toContain("Delete this conversation and everything said in it?");
    expect(box.textContent).toContain("1 you started: deleted for everyone in them, with everything that was said.");
    expect(box.textContent).not.toContain("someone else started");
    expect(box.textContent).toContain("Copies in our nightly backups are gone within 41 days.");
    await answer("Cancel");
    expect(api.deleteConversations).not.toHaveBeenCalled();

    fireEvent.click(within(row("Theirs")).getByRole("button", { name: "Remove from my list" }));
    box = await screen.findByRole("alertdialog");
    expect(box.textContent).toContain("Take this conversation out of your list?");
    expect(box.textContent).toContain("1 someone else started: only taken out of your list. They stay for the other people.");
    expect(box.textContent).not.toContain("you started: deleted for everyone");
    api.deleteConversations.mockResolvedValueOnce({ deleted: [], removed_from_list: ["c2"], not_found: [] });
    await answer("Remove from my list");
    expect(api.deleteConversations).toHaveBeenCalledWith(["c2"]);
    expect(screen.queryByText("Theirs")).toBeNull();
    expect(row("Mine")).toBeTruthy();
    // What happened, then what is left: the first is not replaced by the second.
    await says("1 removed from your list. Showing 1 conversation.");
  });

  it("deletes several at once, saying how many of each kind, and what could not be found", async () => {
    api.listHistory.mockResolvedValue(
      page([item("c1", { title: "One" }), item("c2", { title: "Two" }), item("c3", { title: "Three", owner: false }), item("c4", { title: "Four" })])
    );
    renderList();
    await waitFor(() => row("One"));
    const bulk = screen.getByRole("button", { name: "Delete selected (0)" });
    expect(bulk.disabled).toBe(true);

    fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
    expect(screen.getByRole("button", { name: "Delete selected (4)" }).disabled).toBe(false);
    fireEvent.click(within(row("Four")).getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Delete selected (3)" }));
    const box = await screen.findByRole("alertdialog");
    expect(box.textContent).toContain("Delete 3 selected?");
    expect(box.textContent).toContain("2 you started: deleted for everyone in them");
    expect(box.textContent).toContain("1 someone else started: only taken out of your list.");
    api.deleteConversations.mockResolvedValueOnce({ deleted: ["c1"], removed_from_list: ["c3"], not_found: ["c2"] });
    await answer("Delete");
    expect(api.deleteConversations).toHaveBeenCalledWith(["c1", "c2", "c3"]);
    expect(screen.getAllByRole("listitem").map((li) => li.querySelector("h2").textContent.trim())).toEqual(["Four"]);
    await says("1 deleted. 1 removed from your list. 1 could not be found. Showing 1 conversation.");
    expect(screen.getByRole("button", { name: "Delete selected (0)" }).disabled).toBe(true);
    // The button that asked is switched off now and cannot take focus back: focus goes to the
    // line that says what happened, not to the top of the page (R66-W2).
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("status")));

    // A delete that fails leaves everything where it was.
    fireEvent.click(within(row("Four")).getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Delete selected (1)" }));
    api.deleteConversations.mockRejectedValueOnce(new Error("offline"));
    await answer("Delete");
    expect(row("Four")).toBeTruthy();
    // ...and focus goes back to the button that asked, which is still there
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete selected (1)" })));
  });

  it("after one conversation is deleted from its row, focus is on the line that says so (R66-W2)", async () => {
    api.listHistory.mockResolvedValue(page([item("c1", { title: "Mine" }), item("c2", { title: "Other" })]));
    renderList();
    await waitFor(() => row("Mine"));
    fireEvent.click(within(row("Mine")).getByRole("button", { name: "Delete" }));
    api.deleteConversations.mockResolvedValueOnce({ deleted: ["c1"], removed_from_list: [], not_found: [] });
    await answer("Delete");
    await says("1 deleted. Showing 1 conversation.");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("status")));
  });

  it("the backup time in the delete question is the server's number; without one, no number is given (R63-W1)", async () => {
    api.listHistory.mockResolvedValue({ items: [item("c1", { title: "Mine" })], next_cursor: null });
    renderList();
    await waitFor(() => row("Mine"));
    fireEvent.click(within(row("Mine")).getByRole("button", { name: "Delete" }));
    let box = await screen.findByRole("alertdialog");
    expect(box.textContent).toContain("Copies in our nightly backups are gone later: Privacy and my data says when.");
    expect(box.textContent).not.toMatch(/\d+ days/);
    await answer("Cancel");

    // a number that is not a whole number of days, or not above zero, is not shown either
    const unusable = [0, -3, 3.5, "35", null];
    for (const bad of unusable) {
      api.listHistory.mockResolvedValue({ items: [item("c1", { title: "Mine" })], next_cursor: null, backup_days: bad });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Search" }));
      });
      fireEvent.click(within(row("Mine")).getByRole("button", { name: "Delete" }));
      box = await screen.findByRole("alertdialog");
      expect(box.textContent).toContain("Privacy and my data says when.");
      expect(box.textContent).not.toMatch(/\d+(\.\d+)? days/);
      await answer("Cancel");
    }

    api.listHistory.mockResolvedValue({ items: [item("c1", { title: "Mine" })], next_cursor: null, backup_days: 9 });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
    });
    fireEvent.click(within(row("Mine")).getByRole("button", { name: "Delete" }));
    box = await screen.findByRole("alertdialog");
    expect(box.textContent).toContain("Copies in our nightly backups are gone within 9 days.");
  });

  it("after deleting everything that was shown while the server has more, asks for the list again (R63-W2)", async () => {
    api.listHistory.mockResolvedValueOnce(page([item("c1", { title: "One" }), item("c2", { title: "Two" })], "cursor-1"));
    renderList();
    await waitFor(() => row("Two"));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete selected (2)" }));
    api.deleteConversations.mockResolvedValueOnce({ deleted: ["c1", "c2"], removed_from_list: [], not_found: [] });
    let rest;
    api.listHistory.mockReturnValueOnce(new Promise((resolve) => (rest = resolve)));
    await answer("Delete");
    expect(api.listHistory).toHaveBeenCalledTimes(2);
    // from the start, with the same search: the old place in the list is gone with its rows
    expect(api.listHistory.mock.calls[1][0]).toMatchObject({ cursor: null, q: "", bookmarked: false });
    // while the rest is on its way, the page does not say there are none
    expect(screen.queryByText("No conversations yet.")).toBeNull();
    expect(screen.queryByText("No conversation matches what you asked for.")).toBeNull();
    await act(async () => rest(page([item("c3", { title: "Three" })])));
    expect(row("Three")).toBeTruthy();
    // what happened is still said, then what is shown now
    await says("2 deleted. Showing 1 conversation.");
  });

  it("after deleting everything when the server has no more, says there are none and asks nothing", async () => {
    api.listHistory.mockResolvedValueOnce(page([item("c1", { title: "One" })]));
    renderList();
    await waitFor(() => row("One"));
    fireEvent.click(within(row("One")).getByRole("button", { name: "Delete" }));
    api.deleteConversations.mockResolvedValueOnce({ deleted: ["c1"], removed_from_list: [], not_found: [] });
    await answer("Delete");
    expect(await screen.findByText("No conversations yet.")).toBeTruthy();
    expect(api.listHistory).toHaveBeenCalledTimes(1);
    await says("1 deleted.");
  });

  it("a search for one letter is not sent, and the page says so instead of showing everything (R63-N1)", async () => {
    api.listHistory.mockResolvedValue(page([item("c1")]));
    renderList();
    await says("Showing 1 conversation.");
    const box = screen.getByLabelText("Search for");
    fireEvent.change(box, { target: { value: " a " } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
    });
    expect(api.listHistory).toHaveBeenCalledTimes(1);
    await says("Type two letters or more to search. Nothing was searched for.");
    expect(box.getAttribute("aria-invalid")).toBe("true");

    // typing on takes the message away; two letters are searched for
    fireEvent.change(box, { target: { value: "ab" } });
    expect(box.getAttribute("aria-invalid")).toBeNull();
    await says("Showing 1 conversation.");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
    });
    expect(api.listHistory).toHaveBeenCalledTimes(2);
    expect(api.listHistory.mock.calls[1][0].q).toBe("ab");
  });

  it("says when the list cannot be loaded, and tries again when asked", async () => {
    api.listHistory.mockRejectedValueOnce(new Error("The server did not answer."));
    renderList();
    expect(await screen.findByText("Your conversations could not be loaded.")).toBeTruthy();
    expect(screen.getByText("The server did not answer.")).toBeTruthy();
    api.listHistory.mockResolvedValueOnce(page([item("c1", { title: "Back" })]));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    expect(row("Back")).toBeTruthy();
    expect(screen.queryByText("Your conversations could not be loaded.")).toBeNull();
  });

  it("with nothing yet, says so and offers to start one", async () => {
    api.listHistory.mockResolvedValue(page([]));
    renderList();
    expect(await screen.findByText("No conversations yet.")).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Select all shown" })).toBeNull();
    await says("");
  });

  it("drops the kept situation of a conversation the list shows as ended (R57-W3)", async () => {
    rememberSituation("c1", "healthcare");
    rememberSituation("c3", "restaurant");
    api.listHistory.mockResolvedValue(page([item("c1"), item("c3", { status: "open", ended_at: null })]));
    renderList();
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(2));
    expect(situationOf("c1")).toBeNull();
    expect(situationOf("c3")).toBe("restaurant");
  });
});

describe("/conversation/history", () => {
  const render = (flags) =>
    renderWithProviders(<ConversationHistory />, {
      route: "/conversation/history",
      preloadedState: { flags: flagsState(flags), apiAuth: { user: { id: ME }, status: "authenticated" } },
    });

  it("without the flag is the list of kept transcripts as before: no search, nothing new asked", async () => {
    render({ conversation_v2: true });
    await waitFor(() => expect(api.listConversations).toHaveBeenCalledTimes(1));
    expect(api.listHistory).not.toHaveBeenCalled();
    expect(screen.queryByRole("search")).toBeNull();
    expect(screen.queryByRole("link", { name: /How long they are kept/ })).toBeNull();
  });

  it("without the flag it also drops the kept situation of a conversation it shows as ended (R61-T2)", async () => {
    rememberSituation("c1", "healthcare");
    rememberSituation("c3", "restaurant");
    const kept = (id, status) => ({ id, status, started_at: "2026-12-20T10:00:00Z", ended_at: status === "ended" ? "2026-12-20T10:12:00Z" : null, owner_id: ME, settings: {}, participants: [] });
    api.listConversations.mockResolvedValue([kept("c1", "ended"), kept("c3", "open")]);
    render({ conversation_v2: true });
    // both are shown (each row of the old list has a "Save as text" button)
    await waitFor(() => expect(document.querySelectorAll(".ant-list-item")).toHaveLength(2));
    expect(api.listHistory).not.toHaveBeenCalled();
    expect(situationOf("c1")).toBeNull();
    expect(situationOf("c3")).toBe("restaurant");
  });

  it("with the flag is the new list", async () => {
    api.listHistory.mockResolvedValue(page([]));
    render({ conversation_v2: true, history_privacy: true });
    await waitFor(() => expect(api.listHistory).toHaveBeenCalledTimes(1));
    expect(api.listConversations).not.toHaveBeenCalled();
    expect(screen.getByRole("search", { name: "Search your conversations" })).toBeTruthy();
  });
});
