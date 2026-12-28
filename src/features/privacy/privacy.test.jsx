/**
 * /me/privacy (Deaf-first WP13, flag history_privacy): how long conversations are kept, backups,
 * a copy of the person's data, a request to delete the account.
 *
 * The numbers on the page come from the server; here they are deliberately not the usual ones
 * (41, 17, 75, 29), so a number written into the page would be seen. The server is stand-in
 * functions: what a real one does is in server/api/tests/test_history.py.
 */
import "../videoSubtitles/testI18n";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "../../test/renderWithProviders";
import PrivacyPage, { NOT_IN_THE_COPY, keepLabel } from "./PrivacyPage";

const api = vi.hoisted(() => ({
  getPrivacy: vi.fn(),
  setKeepDays: vi.fn(),
  requestAccountDeletion: vi.fn(),
  withdrawAccountDeletion: vi.fn(),
  downloadMyData: vi.fn(),
}));
vi.mock("./api", () => api);
const signs = vi.hoisted(() => ({ listMine: vi.fn() }));
vi.mock("../signDictionary/api", () => signs);

const facts = (over = {}) => ({
  keep_conversations_days: null,
  keep_choices: [30, 90, 365],
  covered: 7,
  older_than: { 30: 3, 90: 1, 365: 0 },
  backup_days: 41,
  not_kept_minutes: 17,
  not_kept_idle_minutes: 75,
  deletion_answer_days: 29,
  deletion_request: null,
  ...over,
});

const renderPage = () => renderWithProviders(<PrivacyPage />, { route: "/me/privacy" });
const section = (name) => screen.getByRole("region", { name });
const says = (text) => waitFor(() => expect(screen.getByRole("status").textContent).toBe(text));
const answer = async (name) => {
  const box = await screen.findByRole("alertdialog");
  await act(async () => {
    fireEvent.click(within(box).getByRole("button", { name }));
  });
};

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  signs.listMine.mockReset().mockRejectedValue(Object.assign(new Error("Not Found"), { status: 404 }));
});

describe("the privacy page", () => {
  it("states what is kept and for how long with the server's own numbers", async () => {
    api.getPrivacy.mockResolvedValue(facts());
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: /Privacy and my data/ })).toBeTruthy();
    const keep = await waitFor(() => section("How long my conversations are kept"));
    expect(within(keep).getAllByRole("radio").map((r) => r.closest("label").textContent)).toEqual([
      "Until I delete them",
      "30 days",
      "90 days",
      "1 year",
    ]);
    expect(within(keep).getByRole("radio", { name: "Until I delete them" }).checked).toBe(true);
    expect(keep.textContent).toContain("This is about 7 conversations now.");
    expect(keep.textContent).toContain("A conversation you bookmarked is kept until you delete it yourself.");
    expect(keep.textContent).toContain("deleted for everyone in it");
    // What the server does, in the page's words (R63-W3): counted from the end; an open one too;
    // only the person's own bookmark keeps it.
    expect(keep.textContent).toContain(
      "The time is counted from when a conversation ended. One that was never ended is counted from the last thing said in it, or from when it started if nothing was said."
    );
    expect(keep.textContent).toContain("That includes one that is still open.");
    expect(keep.textContent).toContain(
      "Only your own bookmark does this: another person's bookmark does not keep a conversation you started."
    );
    expect(keep.textContent).not.toContain("The time is counted from the last thing said in a conversation.");
    expect(keep.textContent).toContain("It is not about conversations someone else started, conversations at a location, or lessons.");

    const temp = section("A conversation that is not kept");
    expect(temp.textContent).toContain("It is deleted for everyone in it 17 minutes after it ends, with everything that was said.");
    expect(temp.textContent).toContain("If nobody ends it and nothing is said for 75 minutes, it is ended for you.");

    const backups = section("Backups");
    expect(backups.textContent).toBe(
      "BackupsTalkMotion makes a backup copy every night and keeps each one for 41 days. Something you delete is gone from TalkMotion at once, and from the last backup that holds it within 41 days."
    );
    // No number of the usual set-up is written into the page.
    expect(document.querySelector(".priv-root").textContent).not.toMatch(/\b(35|15|60) (days|minutes)\b/);
    expect(screen.getByRole("link", { name: "My conversations" }).getAttribute("href")).toBe("/conversation/history");
  });

  it("names the way to the person's sign recordings, only when there are some", async () => {
    api.getPrivacy.mockResolvedValue(facts());
    const { unmount } = renderPage();
    await waitFor(() => section("Backups"));
    expect(screen.queryByRole("region", { name: "My sign recordings" })).toBeNull();
    unmount();
    signs.listMine.mockResolvedValue([]); // may offer one, and has not
    const empty = renderPage();
    await waitFor(() => section("Backups"));
    await act(async () => {});
    expect(screen.queryByRole("region", { name: "My sign recordings" })).toBeNull();
    empty.unmount();
    signs.listMine.mockResolvedValue([{ id: "r1" }]);
    renderPage();
    const mine = await screen.findByRole("region", { name: "My sign recordings" });
    expect(within(mine).getByRole("link", { name: "See them and take them back" }).getAttribute("href")).toBe("/learn/dictionary/mine");
  });

  it("changes nothing until Save, and asks first when a shorter time would delete conversations now", async () => {
    api.getPrivacy.mockResolvedValue(facts());
    renderPage();
    const keep = await waitFor(() => section("How long my conversations are kept"));
    const save = within(keep).getByRole("button", { name: "Save" });
    expect(save.disabled).toBe(true);

    fireEvent.click(within(keep).getByRole("radio", { name: "30 days" }));
    expect(api.setKeepDays).not.toHaveBeenCalled();
    expect(within(keep).getByRole("note").textContent).toBe(
      "With 30 days, 3 conversations are older than that and will be deleted within about a minute of saving."
    );
    fireEvent.click(within(keep).getByRole("button", { name: "Save" }));
    const box = await screen.findByRole("alertdialog");
    expect(box.textContent).toContain("Delete 3 conversations now?");
    expect(box.textContent).toContain("They are deleted for everyone in them. This cannot be undone. Bookmark the ones you want to keep first.");
    expect(api.setKeepDays).not.toHaveBeenCalled();
    await answer("Cancel");
    expect(api.setKeepDays).not.toHaveBeenCalled();

    // One conversation: said as one.
    fireEvent.click(within(keep).getByRole("radio", { name: "90 days" }));
    expect(within(keep).getByRole("note").textContent).toMatch(/^With 90 days, 1 conversation is older than that/);

    // Back to how it was: nothing to save, no warning.
    fireEvent.click(within(keep).getByRole("button", { name: "Leave it as it was" }));
    expect(within(keep).getByRole("radio", { name: "Until I delete them" }).checked).toBe(true);
    expect(within(keep).queryByRole("note")).toBeNull();
    expect(within(keep).getByRole("button", { name: "Save" }).disabled).toBe(true);

    // Confirmed: saved, and the page shows what the server now says.
    fireEvent.click(within(keep).getByRole("radio", { name: "30 days" }));
    fireEvent.click(within(keep).getByRole("button", { name: "Save" }));
    api.setKeepDays.mockResolvedValueOnce(facts({ keep_conversations_days: 30, covered: 4, older_than: { 30: 0, 90: 0, 365: 0 } }));
    await answer("Save and delete them");
    expect(api.setKeepDays).toHaveBeenCalledWith(30);
    await says("Saved. Conversations you started are kept for 30 days.");
    expect(within(keep).getByRole("radio", { name: "30 days" }).checked).toBe(true);
    expect(keep.textContent).toContain("This is about 4 conversations now.");
    expect(within(keep).getByRole("button", { name: "Save" }).disabled).toBe(true);
  });

  it("saves a time that deletes nothing now without a question, and a longer one too", async () => {
    api.getPrivacy.mockResolvedValue(facts({ keep_conversations_days: 30, older_than: { 30: 0, 90: 0, 365: 0 } }));
    renderPage();
    const keep = await waitFor(() => section("How long my conversations are kept"));
    expect(within(keep).getByRole("radio", { name: "30 days" }).checked).toBe(true);
    fireEvent.click(within(keep).getByRole("radio", { name: "1 year" }));
    expect(within(keep).queryByRole("note")).toBeNull();
    api.setKeepDays.mockResolvedValueOnce(facts({ keep_conversations_days: 365 }));
    await act(async () => {
      fireEvent.click(within(keep).getByRole("button", { name: "Save" }));
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(api.setKeepDays).toHaveBeenCalledWith(365);
    await says("Saved. Conversations you started are kept for 1 year.");

    fireEvent.click(within(keep).getByRole("radio", { name: "Until I delete them" }));
    api.setKeepDays.mockResolvedValueOnce(facts());
    await act(async () => {
      fireEvent.click(within(keep).getByRole("button", { name: "Save" }));
    });
    expect(api.setKeepDays).toHaveBeenLastCalledWith(null);
    await says("Saved. Your conversations are kept until you delete them.");

    // A save the server refuses leaves the choice as the person made it, unsaved.
    fireEvent.click(within(keep).getByRole("radio", { name: "90 days" }));
    api.setKeepDays.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(within(keep).getByRole("button", { name: "Save" }));
    await answer("Save and delete them");
    expect(within(keep).getByRole("radio", { name: "90 days" }).checked).toBe(true);
    expect(within(keep).getByRole("button", { name: "Save" }).disabled).toBe(false);
  });

  it("gives a copy of my data, says what is not in it, and says when older conversations were left out", async () => {
    api.getPrivacy.mockResolvedValue(facts());
    renderPage();
    const copy = await waitFor(() => section("A copy of my data"));
    expect(copy.textContent).toContain("It is made when you ask and TalkMotion does not store the file.");
    expect(copy.textContent).toContain("Anyone who can open this device can read it.");
    const left = within(copy).getAllByRole("listitem").map((li) => li.textContent);
    expect(left).toEqual(NOT_IN_THE_COPY.map(([, words]) => words));
    expect(left).toHaveLength(6);
    expect(left[0]).toMatch(/^Videos, captions and subtitle designs/);
    expect(left).toContain("Copies in backups.");

    api.downloadMyData.mockResolvedValueOnce({ conversations: 12, leftOut: false });
    await act(async () => {
      fireEvent.click(within(copy).getByRole("button", { name: "Download a copy of my data" }));
    });
    await says("Your copy is saved on this device. It has 12 conversations in it.");

    api.downloadMyData.mockResolvedValueOnce({ conversations: 1, leftOut: false });
    await act(async () => {
      fireEvent.click(within(copy).getByRole("button", { name: "Download a copy of my data" }));
    });
    await says("Your copy is saved on this device. It has 1 conversation in it.");

    api.downloadMyData.mockResolvedValueOnce({ conversations: 500, leftOut: true });
    await act(async () => {
      fireEvent.click(within(copy).getByRole("button", { name: "Download a copy of my data" }));
    });
    await says(
      "Your copy is saved on this device. It has 500 conversations in it. Your older conversations are not in it: there are too many for one file."
    );

    // Refused (too many in an hour): nothing is claimed.
    api.downloadMyData.mockRejectedValueOnce(new Error("Too many copies in an hour, try again later"));
    await act(async () => {
      fireEvent.click(within(copy).getByRole("button", { name: "Download a copy of my data" }));
    });
    expect(screen.getByRole("status").textContent).toMatch(/^Your copy is saved on this device\. It has 500/);
  });

  it("asking to delete the account is a request a person carries out, asked for twice, and can be taken back", async () => {
    api.getPrivacy.mockResolvedValue(facts());
    renderPage();
    const del = await waitFor(() => section("Delete my account"));
    expect(del.textContent).toContain("A person at TalkMotion carries it out: it does not happen by itself.");
    // The time is the privacy policy's, as the server gives it (here 29, not the usual 30).
    expect(del.textContent).toContain("Our privacy policy says a request like this is answered within 29 days. No e-mail is sent about it.");
    expect(del.textContent).toContain("Until it is done your account works as before, and you can take the request back here.");
    // Nothing on the page says the account is deleted.
    expect(del.textContent).not.toMatch(/has been deleted|is deleted|30 days/i);

    fireEvent.click(within(del).getByRole("button", { name: "Ask to delete my account" }));
    const box = await screen.findByRole("alertdialog");
    expect(box.textContent).toContain("Ask TalkMotion to delete your account?");
    expect(api.requestAccountDeletion).not.toHaveBeenCalled();
    await answer("Cancel");
    expect(api.requestAccountDeletion).not.toHaveBeenCalled();

    fireEvent.click(within(del).getByRole("button", { name: "Ask to delete my account" }));
    api.requestAccountDeletion.mockResolvedValueOnce({ requested_at: "2026-12-25T09:30:00Z" });
    await answer("Ask to delete it");
    expect(api.requestAccountDeletion).toHaveBeenCalledTimes(1);
    await says("Your request is recorded. A person at TalkMotion will carry it out.");
    expect(within(del).getByRole("note").textContent).toMatch(/^You asked on .+\. It has not been carried out yet\.$/);
    expect(within(del).queryByRole("button", { name: "Ask to delete my account" })).toBeNull();

    api.withdrawAccountDeletion.mockResolvedValueOnce(null);
    await act(async () => {
      fireEvent.click(within(del).getByRole("button", { name: "Take back my request" }));
    });
    expect(api.withdrawAccountDeletion).toHaveBeenCalledTimes(1);
    await says("Your request is taken back. Your account stays.");
    expect(within(del).getByRole("button", { name: "Ask to delete my account" })).toBeTruthy();
    expect(within(del).queryByRole("note")).toBeNull();
  });

  it("shows a request made earlier, on another device", async () => {
    api.getPrivacy.mockResolvedValue(facts({ deletion_request: { requested_at: "2026-12-20T08:00:00Z" } }));
    renderPage();
    const del = await waitFor(() => section("Delete my account"));
    expect(within(del).getByRole("note").textContent).toMatch(/^You asked on /);
    expect(within(del).getByRole("button", { name: "Take back my request" })).toBeTruthy();
  });

  it("says when it cannot be loaded and shows no facts it does not have", async () => {
    api.getPrivacy.mockRejectedValueOnce(new Error("The server did not answer."));
    renderPage();
    expect(await screen.findByText("This page could not be loaded.")).toBeTruthy();
    expect(screen.queryByRole("region")).toBeNull();
    // (the page itself: notices from before may still be elsewhere in the document)
    expect(document.querySelector(".priv-root").textContent).not.toMatch(/\d+ (days|minutes)/);
    api.getPrivacy.mockResolvedValueOnce(facts());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    expect(section("Backups")).toBeTruthy();
  });
});

describe("how long, in words", () => {
  it("is a year for 365 days and days otherwise", () => {
    const t = (key, fallback) => (typeof fallback === "string" ? fallback : fallback.defaultValue.replace("{{n}}", fallback.n));
    expect(keepLabel(null, t)).toBe("Until I delete them");
    expect(keepLabel(30, t)).toBe("30 days");
    expect(keepLabel(365, t)).toBe("1 year");
  });
});
