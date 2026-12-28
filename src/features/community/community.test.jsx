/**
 * The community (Deaf-first WP22), flag `community`. The server decides who may read, write and
 * decide; these tests hold the pages to saying truthfully what it answered, to never ticking or
 * choosing anything for the person, and to asking before something is gone.
 */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { FLAG_NAMES, envDefaults } from "../../config/flags";
import { ApiError } from "../../api/http";
import { renderWithProviders } from "../../test/renderWithProviders";
import "../videoSubtitles/testI18n";
import ModeratePage from "./ModeratePage";
import PostsPage from "./PostsPage";
import ThreadPage from "./ThreadPage";

const api = vi.hoisted(() =>
  Object.fromEntries(
    [
      "getMe", "join", "leave", "listPosts", "getThread", "writePost", "writeAnswer", "deletePost", "reportPost",
      "blockPerson", "unblockPerson", "getDesk", "decide", "undoAction", "listModerators", "nameModerator", "removeModerator",
    ].map((n) => [n, vi.fn()])
  )
);
vi.mock("./api", () => api);
const videos = vi.hoisted(() => ({ answer: {} }));
vi.mock("../videoSubtitles/recordingsApi", () => ({ useListRecordingsQuery: () => videos.answer }));

const RULES = [{ key: "respect", text: "Be kind." }, { key: "spam", text: "No advertising." }];
const ME = {
  name: "Dana", must_agree_again: false, may_write: true, closed_because: null, suspended: null, moderator: false,
  rules: RULES, rules_version: "r-1", rules_agreed: true, blocked: [], reports: [],
};
const SAM = { id: "m-sam", name: "Sam" };
const POST = {
  id: "p1", parent_id: null, author: SAM, mine: false, text: "Hello\neveryone", video_id: null, at: "2026-12-27T10:00:00Z",
  answers: 2, hidden: null, hidden_rule: null,
};
const MINE = { ...POST, id: "p2", author: { id: "m-dana", name: "Dana" }, mine: true, text: "", video_id: 473, answers: 0 };
const ANSWER = { ...POST, id: "a1", parent_id: "p1", text: "Hi Sam", answers: 0 };
const REPORT = { id: "r1", reason: "respect", note: "rude", at: "2026-12-27T11:00:00Z", copy_text: "Bad words", copy_video_id: null };
const ITEM = { about: "post", urgent: false, name: "Sam", suspended: null, decided_before: 0, post: { ...POST, text: "Bad words" }, reports: [REPORT], people: 1, yours: false };

const button = (name) => screen.getByRole("button", { name });
const at = (route, user = {}) =>
  renderWithProviders(
    <Routes>
      <Route path="/community/posts" element={<PostsPage />} />
      <Route path="/community/posts/:postId" element={<ThreadPage />} />
      <Route path="/community/moderate" element={<ModeratePage />} />
    </Routes>,
    { route, preloadedState: { apiAuth: { user } } }
  );
const says = (text) => screen.findByText(text);
const status = () => screen.getAllByRole("status")[0];

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset().mockResolvedValue(null));
  videos.answer = { data: { rows: [], total: 0 } };
  api.getMe.mockResolvedValue(ME);
  api.listPosts.mockResolvedValue({ posts: [POST, MINE], next: null });
  api.getThread.mockResolvedValue({ post: POST, answers: [ANSWER] });
  api.getDesk.mockResolvedValue({ items: [], more: false, recent: [] });
  api.listModerators.mockRejectedValue(new ApiError(403, { detail: "Platform admin only" }));
});

describe("the flag", () => {
  it("is known and off", () => {
    expect(FLAG_NAMES).toContain("community");
    expect(envDefaults({}).community).toBe(false);
  });
});

describe("joining", () => {
  beforeEach(() => api.getMe.mockResolvedValue({ ...ME, name: null, may_write: false }));

  it("asks for a name, for 18 or older, and for the rules; nothing is ticked beforehand", async () => {
    at("/community/posts");
    await says("Join the community");
    expect(api.listPosts).not.toHaveBeenCalled();
    expect(screen.getByText("Be kind.")).toBeInTheDocument();
    const [adult, rules] = screen.getAllByRole("checkbox");
    expect(adult.checked || rules.checked).toBe(false);
    const name = screen.getByLabelText("Your name here");
    const press = () => fireEvent.click(button("Join"));
    press();
    expect(screen.getByRole("alert")).toHaveTextContent("Write the name people will see.");
    fireEvent.change(name, { target: { value: " Dana " } });
    press();
    expect(screen.getByRole("alert")).toHaveTextContent("only for people who are 18 or older");
    fireEvent.click(adult);
    press();
    expect(screen.getByRole("alert")).toHaveTextContent("Read the rules");
    expect(api.join).not.toHaveBeenCalled();
    fireEvent.click(rules);
    api.join.mockResolvedValue(ME);
    api.getMe.mockResolvedValue(ME);
    press();
    await says(/Hello/);
    expect(api.join).toHaveBeenCalledWith("Dana", "r-1");
  });

  it("a name that is taken is said, and what was filled in stays", async () => {
    at("/community/posts");
    await says("Join the community");
    fireEvent.change(screen.getByLabelText("Your name here"), { target: { value: "Sam" } });
    screen.getAllByRole("checkbox").forEach((b) => fireEvent.click(b));
    api.join.mockRejectedValue(new ApiError(409, { detail: "Someone here already has this name. Choose another one." }));
    fireEvent.click(button("Join"));
    await says(/already has this name/);
    expect(screen.getByLabelText("Your name here")).toHaveValue("Sam");
    expect(screen.getAllByRole("checkbox").every((b) => b.checked)).toBe(true);
  });

  it.each([["rules", /its rules are not agreed/], ["moderators", /not enough moderators/]])("closed (%s): it says so, and asks for nothing", async (why, words) => {
    api.getMe.mockResolvedValue({ ...ME, name: null, may_write: false, closed_because: why });
    at("/community/posts");
    await says(words);
    expect(screen.queryByText("Join the community")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("new rules are read again before writing", async () => {
    api.getMe.mockResolvedValue({ ...ME, may_write: false, must_agree_again: true });
    at("/community/posts");
    await says("The rules have changed");
    expect(screen.queryByLabelText("Write a post")).toBeNull();
    expect(screen.getByText(/Hello/)).toBeInTheDocument();
    expect(screen.getAllByLabelText("Your name here")[0]).toHaveValue("Dana");
    expect(button("Agree and go on")).toBeInTheDocument();
  });
});

describe("the posts", () => {
  it("show who, when, the words, and a signed video that is not only a picture", async () => {
    at("/community/posts");
    const text = await says(/Hello/);
    expect(text).toHaveTextContent(/Hello\s+everyone/);
    expect(text).toHaveAttribute("dir", "auto");
    const [theirs, mine] = screen.getAllByRole("article");
    expect(within(theirs).getByRole("heading", { name: "Sam" })).toBeInTheDocument();
    expect(within(theirs).getByRole("link", { name: /^Read the answers \(2\) to Sam/ })).toHaveAttribute("href", "/community/posts/p1");
    expect(within(theirs).queryByRole("button", { name: /^Delete/ })).toBeNull();
    expect(within(mine).getByRole("link", { name: "Watch the signed video: Dana" })).toHaveAttribute("href", "/video-subtitles/library/473");
    expect(within(mine).getByText(/no words with this video/)).toBeInTheDocument();
    expect(within(mine).getByRole("link", { name: /^Answer to Dana/ })).toBeInTheDocument();
    for (const name of [/^Report/, /^Block/]) expect(within(mine).queryByRole("button", { name })).toBeNull();
    expect(screen.queryByRole("link", { name: /moderators/ })).toBeNull();
  });

  it.each([[{ moderator: true }, {}, "Read the reports (moderators)"], [{}, { is_platform_admin: true }, "Name the moderators"]])("the moderators' page is offered to who may use it: %j %j", async (more, user, name) => {
    api.getMe.mockResolvedValue({ ...ME, ...more });
    at("/community/posts", user);
    expect(await screen.findByRole("link", { name })).toHaveAttribute("href", "/community/moderate");
  });

  it("writes words or a video, and says that everyone sees it", async () => {
    videos.answer = { data: { rows: [
      { id: "7", title: "Open", visibility: "public" }, { id: "8", title: "Only me", visibility: "private" },
      { id: "9", title: "Old server, open", visibility: null, isPublic: true }, { id: "10", title: "Old server", visibility: null, isPublic: false },
    ], total: 4 } };
    at("/community/posts");
    const box = await screen.findByLabelText("Write a post");
    const send = () => fireEvent.click(button("Post it"));
    send();
    expect(screen.getByRole("alert")).toHaveTextContent("Write something, or choose a signed video.");
    const list = screen.getByLabelText(/A signed video of yours/);
    expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual(["No video", "Open", "Old server, open"]);
    fireEvent.change(list, { target: { value: "7" } });
    send();
    await waitFor(() => expect(status()).toHaveTextContent("Everyone in the community can see it."));
    expect(api.writePost).toHaveBeenCalledWith("", 7);
    expect(api.listPosts).toHaveBeenCalledTimes(2);
    fireEvent.change(box, { target: { value: " Good morning " } });
    expect(screen.getByText("1986 of 2000 characters left.")).toBeInTheDocument();
    send();
    await waitFor(() => expect(api.writePost).toHaveBeenLastCalledWith("Good morning", null));
    await waitFor(() => expect(box).toHaveValue(""));
  });

  it("words that could not be sent stay in the box", async () => {
    api.writePost.mockRejectedValue(new ApiError(429, { detail: "That is a lot in one hour. Try again later." }));
    at("/community/posts");
    const box = await screen.findByLabelText("Write a post");
    fireEvent.change(box, { target: { value: "Keep me" } });
    fireEvent.click(button("Post it"));
    expect(await screen.findByRole("alert")).toHaveTextContent("That is a lot in one hour. Try again later. Your words are still here.");
    expect(box).toHaveValue("Keep me");
  });

  it("without the list of videos a person can still write", async () => {
    videos.answer = { isError: true };
    at("/community/posts");
    await says(/Your videos cannot be shown now/);
    expect(button("Post it")).toBeEnabled();
  });

  it("older posts are added below, each once", async () => {
    api.listPosts.mockResolvedValueOnce({ posts: [POST, MINE], next: "c1" });
    at("/community/posts");
    await says(/Hello/);
    api.listPosts.mockResolvedValueOnce({ posts: [MINE, { ...POST, id: "p3", text: "Older" }], next: null });
    fireEvent.click(button("Show older posts"));
    await says("Older");
    expect(api.listPosts).toHaveBeenLastCalledWith("c1");
    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Show older posts" })).toBeNull();
  });

  it.each([[{ closed_because: "moderators" }, /not enough moderators/], [{ suspended: { rule: "spam", until: "2027-01-03T10:00:00Z" } }, /You cannot write here until January 3, 2027/], [{ suspended: { rule: "spam", until: null } }, /until a moderator ends this/]])(
    "a person who may not write reads why, and still reads the posts: %j",
    async (more, words) => {
      api.getMe.mockResolvedValue({ ...ME, may_write: false, ...more });
      at("/community/posts");
      await says(words);
      if (more.suspended) expect(screen.getByText(/It is about this rule: No advertising\./)).toBeInTheDocument();
      expect(screen.queryByLabelText("Write a post")).toBeNull();
      expect(screen.getByText(/Hello/)).toBeInTheDocument();
      expect(button("Report: Sam")).toBeInTheDocument();
    }
  );

  it.each([["waiting", null, /It was reported, and a moderator has to look at it/], ["rule", "respect", /because of this rule: Be kind\./]])("its author is told that it is hidden (%s)", async (hidden, hidden_rule, words) => {
    api.listPosts.mockResolvedValue({ posts: [{ ...MINE, hidden, hidden_rule }], next: null });
    at("/community/posts");
    await says(words);
  });

  it("is deleted only after a question, and the answers are mentioned", async () => {
    at("/community/posts");
    await says(/Hello/);
    fireEvent.click(button(/^Delete/));
    const ask = await screen.findByRole("alertdialog", { name: "Delete this post?" });
    expect(ask).toHaveTextContent("Other people's answers to it go too.");
    expect(api.deletePost).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(status()).toHaveTextContent("It is deleted."));
    expect(api.deletePost).toHaveBeenCalledWith("p2");
    expect(api.listPosts).toHaveBeenCalledTimes(2); // the page shows what is there now
  });

  it("something that was refused is not called done, and everything is read again", async () => {
    at("/community/posts");
    await says(/Hello/);
    api.deletePost.mockRejectedValue(new ApiError(404, { detail: "Not Found" }));
    api.listPosts.mockResolvedValue({ posts: [POST], next: null });
    fireEvent.click(button(/^Delete/));
    const ask = await screen.findByRole("alertdialog", { name: "Delete this post?" });
    fireEvent.click(within(ask).getByRole("button", { name: "Delete" }));
    await says("This is no longer there.");
    expect(status()).toHaveTextContent(/^$/);
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });

  it("blocks after a question", async () => {
    at("/community/posts");
    await says(/Hello/);
    fireEvent.click(button("Block: Sam"));
    const ask = await screen.findByRole("alertdialog", { name: "Block Sam?" });
    expect(ask).toHaveTextContent("They are not told.");
    fireEvent.click(within(ask).getByRole("button", { name: "Block" }));
    await waitFor(() => expect(status()).toHaveTextContent("You have blocked Sam."));
    expect(api.blockPerson).toHaveBeenCalledWith("m-sam");
  });

  it("no answer from the server: said, and tried again", async () => {
    api.getMe.mockRejectedValueOnce(new TypeError("network"));
    at("/community/posts");
    await says(/TalkMotion did not answer/);
    fireEvent.click(button("Try again"));
    await says(/Hello/);
    expect(screen.queryByText(/TalkMotion did not answer/)).toBeNull();
  });
});

describe("a report", () => {
  const open = async () => {
    at("/community/posts");
    await says(/Hello/);
    fireEvent.click(button("Report: Sam"));
    return screen.findByRole("dialog", { name: "Report what Sam wrote" });
  };

  it("needs a reason, which nobody chose beforehand, and tells of danger what a moderator cannot do", async () => {
    const box = await open();
    expect(within(box).queryAllByRole("radio", { checked: true })).toHaveLength(0);
    expect(within(box).getByRole("checkbox")).not.toBeChecked();
    fireEvent.click(within(box).getByRole("button", { name: "Send the report" }));
    expect(within(box).getByRole("alert")).toHaveTextContent("Choose what is wrong.");
    expect(within(box).queryByText(/emergency services/)).toBeNull();
    for (const name of ["Someone may hurt themselves", "A child may be at risk", "Violence"]) {
      fireEvent.click(within(box).getByRole("radio", { name }));
      expect(within(box).getByText(/contact the emergency services/)).toBeInTheDocument();
    }
    fireEvent.change(within(box).getByRole("textbox"), { target: { value: " look " } });
    fireEvent.click(within(box).getByRole("button", { name: "Send the report" }));
    await waitFor(() => expect(status()).toHaveTextContent("A moderator will read your report."));
    expect(api.reportPost).toHaveBeenCalledWith("p1", "violence", "look");
    expect(api.blockPerson).not.toHaveBeenCalled();
  });

  it.each([[true, "You have blocked Sam."], [false, "Sam could not be blocked. Try that again."]])("with blocking in the same step (it works: %s)", async (works, words) => {
    const box = await open();
    fireEvent.click(within(box).getByRole("radio", { name: "Something else" }));
    fireEvent.click(within(box).getByRole("checkbox"));
    if (!works) api.blockPerson.mockRejectedValue(new ApiError(500, {}));
    fireEvent.click(within(box).getByRole("button", { name: "Send the report" }));
    await waitFor(() => expect(status()).toHaveTextContent(words));
    expect(status()).toHaveTextContent("Thank you.");
    // First the report: after the block the post is out of sight.
    expect(api.reportPost.mock.invocationCallOrder[0]).toBeLessThan(api.blockPerson.mock.invocationCallOrder[0]);
  });

  it("that was not taken stays open, and nobody is blocked", async () => {
    const box = await open();
    api.reportPost.mockRejectedValue(new ApiError(429, { detail: "That is a lot in one hour. Try again later." }));
    fireEvent.click(within(box).getByRole("radio", { name: "Something else" }));
    fireEvent.click(within(box).getByRole("checkbox"));
    fireEvent.click(within(box).getByRole("button", { name: "Send the report" }));
    expect(await within(box).findByRole("alert")).toHaveTextContent("Try again later.");
    expect(api.blockPerson).not.toHaveBeenCalled();
  });
});

describe("you and this community", () => {
  it("tells what became of the reports, unblocks, and leaves after a question", async () => {
    api.getMe.mockResolvedValue({
      ...ME, blocked: [SAM],
      reports: [
        { about: "post", reason: "spam", at: "2026-12-20T10:00:00Z", outcome: "hidden" },
        { about: "answer", reason: "hate", at: "2026-12-21T10:00:00Z", outcome: "kept" },
        { about: "person", reason: "other", at: "2026-12-22T10:00:00Z", outcome: null },
      ],
    });
    at("/community/posts");
    await says(/A moderator hid it\./);
    expect(screen.getByText(/decided that it can stay/)).toBeInTheDocument();
    expect(screen.getByText(/No moderator has decided yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Unblock: Sam", hidden: true }));
    await waitFor(() => expect(api.unblockPerson).toHaveBeenCalledWith("m-sam"));
    await waitFor(() => expect(status()).toHaveTextContent("You see Sam again."));
    fireEvent.click(screen.getByRole("button", { name: "Leave the community", hidden: true }));
    const ask = await screen.findByRole("alertdialog", { name: "Leave, and delete everything you wrote here?" });
    expect(api.leave).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Leave the community" }));
    await waitFor(() => expect(api.leave).toHaveBeenCalled());
  });

  it("changes the name", async () => {
    at("/community/posts");
    await says(/Hello/);
    const change = screen.getByRole("button", { name: "Change the name", hidden: true });
    expect(change).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Your name here"), { target: { value: "Dana R" } });
    fireEvent.click(change);
    await waitFor(() => expect(api.join).toHaveBeenCalledWith("Dana R", "r-1"));
  });
});

describe("a post and its answers", () => {
  it("shows both, and sends an answer to this post", async () => {
    at("/community/posts/p1");
    await says("Hi Sam");
    expect(screen.getByRole("heading", { name: "Answers (2)" })).toBeInTheDocument();
    expect(screen.getByText("These are the newest 1.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Read the answers/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Write an answer to Sam"), { target: { value: "Welcome" } });
    fireEvent.click(button("Send the answer"));
    await waitFor(() => expect(status()).toHaveTextContent("Your answer is there."));
    expect(api.writeAnswer).toHaveBeenCalledWith("p1", "Welcome", null);
  });

  it("not there, or not for this person: the same words, whichever it is", async () => {
    api.getThread.mockRejectedValue(new ApiError(404, { detail: "Not Found" }));
    at("/community/posts/p9");
    await says("This post is not here, or not for you to see.");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("a server in trouble is not a missing post", async () => {
    api.getThread.mockRejectedValueOnce(new ApiError(500, { detail: "The server had a problem." }));
    at("/community/posts/p1");
    await says("The server had a problem.");
    expect(screen.queryByText(/This post is not here/)).toBeNull();
    fireEvent.click(button("Try again"));
    await says("Hi Sam");
  });

  it("nobody answers a hidden post, and somebody who has not joined reads nothing", async () => {
    api.getThread.mockResolvedValue({ post: { ...MINE, hidden: "waiting" }, answers: [] });
    const view = at("/community/posts/p2");
    await says(/It was reported/);
    expect(screen.queryByRole("textbox")).toBeNull();
    view.unmount();
    api.getThread.mockClear();
    api.getMe.mockResolvedValue({ ...ME, name: null, may_write: false });
    at("/community/posts/p1");
    await says(/Only members can read this/);
    expect(api.getThread).not.toHaveBeenCalled();
  });
});

describe("the moderators' page", () => {
  beforeEach(() => {
    api.getMe.mockResolvedValue({ ...ME, moderator: true });
    api.getDesk.mockResolvedValue({ items: [ITEM], more: false, recent: [] });
  });
  const save = () => fireEvent.click(button(/^Save the decision/));

  it("is only for named moderators", async () => {
    api.getMe.mockResolvedValue(ME);
    at("/community/moderate");
    await says("Only people named as moderators can read reports.");
    expect(api.getDesk).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "Moderators" })).toBeNull();
  });

  it("a moderator who cannot write now is told why the reports are closed to them", async () => {
    api.getMe.mockResolvedValue({ ...ME, suspended: { rule: "spam", until: null } });
    at("/community/moderate");
    await says("You cannot write here now. Until that ends you cannot read or decide about reports either.");
    expect(screen.queryByText("Only people named as moderators can read reports.")).toBeNull();
    expect(api.getDesk).not.toHaveBeenCalled();
  });

  it("says how many people reported it, and that reports about oneself are elsewhere", async () => {
    const twice = [REPORT, { ...REPORT, id: "r9", reason: "spam", copy_text: "" }];
    api.getDesk.mockResolvedValue({ more: false, recent: [], items: [
      { ...ITEM, reports: twice, people: 1 },
      { ...ITEM, reports: twice.map((r) => ({ ...r, id: r.id + "b" })), people: 2 },
      { ...ITEM, reports: [{ ...REPORT, id: "r8" }] },
    ] });
    at("/community/moderate");
    await waitFor(() => expect(screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual([
      "Reports (2), all from one person", "Reports (2), from 2 people", "Reports (1)",
    ]));
    expect(screen.getByText(/Reports about you are not shown here; the other moderators have them\./)).toBeInTheDocument();
  });

  it("a person who cannot write already: until when, and that a shorter time changes nothing", async () => {
    api.getDesk.mockResolvedValue({ more: false, recent: [], items: [{ ...ITEM, suspended: { rule: "spam", until: "2027-02-03T12:00:00Z" } }] });
    at("/community/moderate");
    await says(/This person cannot write until .*2027/);
    const shorter = /A shorter time does not shorten what is decided already/;
    expect(screen.queryByText(shorter)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Hide it, and stop this person from writing" }));
    expect(screen.getByText(shorter)).toBeInTheDocument();
  });

  it("a person who can write: nothing is said about a shorter time", async () => {
    at("/community/moderate");
    await says("Bad words");
    fireEvent.click(screen.getByRole("radio", { name: "Hide it, and stop this person from writing" }));
    expect(screen.queryByText(/A shorter time/)).toBeNull();
  });

  it("hidden and stopped in one decision: each is taken back by itself", async () => {
    const did = { id: 6, action: "suspend", name: "Sam", by: "Robin", rule: "spam", days: 7, note: "", at: "2026-12-27T12:00:00Z", undo: ["show_again", "end_suspension"] };
    api.getDesk.mockResolvedValue({ items: [], more: false, recent: [did] });
    at("/community/moderate");
    await says(/For 7 days\./);
    expect(button("Show it again: Sam")).toBeInTheDocument();
    fireEvent.click(button("Let them write again: Sam"));
    const ask = await screen.findByRole("alertdialog", { name: "Let Sam write again?" });
    await act(async () => fireEvent.click(within(ask).getByRole("button", { name: "Let them write again" })));
    expect(api.undoAction.mock.calls).toEqual([[6, "end_suspension"]]);
  });

  it("a moderator who cannot write is marked in the list of moderators", async () => {
    api.getMe.mockResolvedValue({ ...ME, moderator: true });
    const one = { user_id: "u1", username: "robin", display_name: "Robin", basis: "Runs the club", added_at: "2026-12-27T10:00:00Z", suspended: null };
    api.listModerators.mockResolvedValue([one, { ...one, user_id: "u2", username: "kim", display_name: "Kim", suspended: { rule: "spam", until: null } }]);
    at("/community/moderate");
    await says(/they decide nothing and do not count/);
    const row = (name) => button(`Remove: ${name}`).closest("li");
    expect(row("Kim")).toHaveTextContent("Cannot write now");
    expect(row("Robin")).not.toHaveTextContent("Cannot write now");
  });

  it("shows what was reported and why, and chooses nothing beforehand", async () => {
    at("/community/moderate");
    await says("Bad words");
    expect(screen.getByRole("heading", { name: "A post by Sam" })).toBeInTheDocument();
    expect(screen.getByText("Insults, threats or bullying")).toBeInTheDocument();
    expect(screen.getByText("rude")).toBeInTheDocument();
    expect(screen.queryAllByRole("radio", { checked: true })).toHaveLength(0);
    save();
    expect(screen.getByRole("alert")).toHaveTextContent("Choose what to do.");
    fireEvent.click(screen.getByRole("radio", { name: "Hide it" }));
    save();
    expect(screen.getByRole("alert")).toHaveTextContent("Choose the rule it is about.");
    expect(api.decide).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/^Which rule/), { target: { value: "respect" } });
    save();
    await waitFor(() => expect(status()).toHaveTextContent("Your decision is saved."));
    expect(api.decide).toHaveBeenCalledWith({ report_id: "r1", decision: "hide", rule: "respect", days: null, note: "" });
    expect(api.getDesk).toHaveBeenCalledTimes(2);
  });

  it("it can stay: no rule is sent, also when one was chosen before", async () => {
    at("/community/moderate");
    await says("Bad words");
    fireEvent.click(screen.getByRole("radio", { name: "Hide it" }));
    fireEvent.change(screen.getByLabelText(/^Which rule/), { target: { value: "respect" } });
    fireEvent.click(screen.getByRole("radio", { name: "It can stay" }));
    save();
    await waitFor(() => expect(api.decide).toHaveBeenCalledWith({ report_id: "r1", decision: "keep", rule: null, days: null, note: "" }));
  });

  it.each([["7", 7], ["30", 30], ["", null]])("stops a person from writing for a time (%s)", async (choice, days) => {
    at("/community/moderate");
    await says("Bad words");
    fireEvent.click(screen.getByRole("radio", { name: "Hide it, and stop this person from writing" }));
    fireEvent.change(screen.getByLabelText(/^Which rule/), { target: { value: "spam" } });
    fireEvent.change(screen.getByLabelText("For how long?"), { target: { value: choice } });
    save();
    await waitFor(() => expect(api.decide).toHaveBeenCalledWith(expect.objectContaining({ decision: "suspend", rule: "spam", days })));
  });

  it("another moderator was first: said, and the list is read again", async () => {
    at("/community/moderate");
    await says("Bad words");
    api.decide.mockRejectedValue(new ApiError(409, { detail: "Another moderator has already decided about this" }));
    api.getDesk.mockResolvedValue({ items: [], more: false, recent: [] });
    fireEvent.click(screen.getByRole("radio", { name: "It can stay" }));
    save();
    await says("Another moderator has already decided about this");
    expect(screen.getByText("There are no open reports.")).toBeInTheDocument();
    expect(screen.queryByText("Your decision is saved.")).toBeNull();
  });

  it("their own, a deleted one, a person, and one that is urgent", async () => {
    api.getDesk.mockResolvedValue({
      more: true, recent: [],
      items: [
        { ...ITEM, urgent: true, decided_before: 2, suspended: { rule: "spam", until: null }, post: { ...ITEM.post, hidden: "waiting" } },
        { ...ITEM, yours: true, reports: [{ ...REPORT, id: "r2", copy_text: "Mine" }] },
        { ...ITEM, post: null, name: null, reports: [{ ...REPORT, id: "r3", copy_text: "Gone" }] },
        { ...ITEM, about: "person", post: null, reports: [{ ...REPORT, id: "r4", copy_text: "" }] },
      ],
    });
    at("/community/moderate");
    await says("Mine");
    const [urgent, own, gone, person] = screen.getAllByRole("heading", { level: 3 }).map((h) => h.closest("li"));
    expect(urgent).toHaveTextContent("Someone may be in danger. Look at this first.");
    expect(urgent).toHaveTextContent("Nobody else can see it until you decide.");
    expect(urgent).toHaveTextContent("decided against something of theirs before: 2 times");
    expect(urgent).toHaveTextContent("This person cannot write until a moderator ends it.");
    expect(own).toHaveTextContent("Only you reported this. Another moderator has to decide.");
    expect(within(own).queryByRole("radio")).toBeNull();
    expect(gone).toHaveTextContent("A post by someone who has left");
    expect(gone).toHaveTextContent("This is the copy from the report.");
    expect(within(gone).getAllByRole("radio")).toHaveLength(1); // only that nothing needs to be done
    expect(within(person).getAllByRole("radio").map((r) => r.closest("label").textContent)).toEqual(["Nothing needs to be done", "Stop this person from writing"]);
    expect(screen.getByText(/There are more/)).toBeInTheDocument();
  });

  it("a decision is taken back after a question", async () => {
    const did = { id: 5, action: "hide", name: "Sam", by: "Robin", rule: "spam", days: null, note: "again", at: "2026-12-27T12:00:00Z", undo: ["show_again"] };
    api.getDesk.mockResolvedValue({ items: [], more: false, recent: [did, { ...did, id: 4, action: "suspend", days: 7, undo: [] }] });
    at("/community/moderate");
    await says("Hidden");
    expect(screen.getByText(/For 7 days\./)).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1); // only the first of the two can be taken back
    fireEvent.click(button("Show it again: Sam"));
    const ask = await screen.findByRole("alertdialog", { name: "Show this to everyone again?" });
    expect(api.undoAction).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(within(ask).getByRole("button", { name: "Show it again" })));
    expect(api.undoAction).toHaveBeenCalledWith(5, "show_again");
  });

  it("platform admins name moderators, and are told what too few of them means", async () => {
    api.getMe.mockResolvedValue({ ...ME, closed_because: "moderators" });
    api.listModerators.mockResolvedValue([]);
    api.nameModerator.mockResolvedValue([{ user_id: "u1", username: "robin", display_name: "Robin", basis: "Runs the club", added_at: "2026-12-27T10:00:00Z" }]);
    at("/community/moderate");
    await says("Nobody has been named yet.");
    expect(screen.getByText(/not enough moderators/)).toBeInTheDocument();
    const add = button("Name as a moderator");
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: " robin " } });
    fireEvent.change(screen.getByLabelText("Why can this person be a moderator?"), { target: { value: "Runs the club" } });
    fireEvent.click(add);
    await says("Robin");
    expect(api.nameModerator).toHaveBeenCalledWith("robin", "Runs the club");
    await waitFor(() => expect(api.getMe).toHaveBeenCalledTimes(2)); // whether it is open may have changed
    fireEvent.click(button("Remove: Robin"));
    const ask = await screen.findByRole("alertdialog", { name: "Stop this person from being a moderator?" });
    fireEvent.click(within(ask).getByRole("button", { name: "Remove" }));
    await says("Nobody has been named yet.");
    expect(api.removeModerator).toHaveBeenCalledWith("u1");
  });
});
