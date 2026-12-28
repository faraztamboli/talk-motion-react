/**
 * The sign dictionary (Deaf-first WP17) and what a contributor allows (WP18), flag
 * `sign_dictionary`. The server decides what may be shown; these tests hold the pages to saying
 * truthfully what it answered, and to never answering a question for the person.
 */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { FLAG_NAMES, envDefaults } from "../../config/flags";
import flagsReducer from "../../app/features/flagsSlice";
import { ApiError, clearTokens, setTokens } from "../../api/http";
import "../videoSubtitles/testI18n";
import AvatarReport from "./AvatarReport";
import CheckPage from "./CheckPage";
import DictionaryPage from "./DictionaryPage";
import MyRecordingsPage from "./MyRecordingsPage";
import WordPage from "./WordPage";

const api = vi.hoisted(() =>
  Object.fromEntries(
    [
      "searchWords", "getWord", "addEntry", "removeVariant", "reportLibraryVideo", "getPermissions", "listOwnVideos", "listMine", "contribute", "answerPermission",
      "replaceVideo", "submitRecording", "withdrawRecording", "getDesk", "reviewRecording", "closeReport", "reportRecording",
      "reportGenerated", "listReviewers", "nameReviewer", "removeReviewer",
    ].map((n) => [n, vi.fn()])
  )
);
vi.mock("./api", () => api);
const library = vi.hoisted(() => ({ lookupSign: vi.fn() }));
vi.mock("../conversation/dictionaryApi", () => library);

const SITE = "https://video.talk-motion.com/video/";
const page = (items, more = {}) => ({ items, total: items.length, may_edit: false, may_review: false, ...more });
const BANK = { id: "w1", word: "bank", meanings: ["where money is kept", "the side of a river"], recordings: 1 };
const RIVER = { id: "w2", word: "river", meanings: ["water that flows"], recordings: 0 };
const WORD = {
  id: "w1",
  word: "bank",
  meanings: [
    {
      id: "m1",
      meaning: "where money is kept",
      variants: [
        {
          id: "v1", name: "Usual", region: "",
          recordings: [{ id: "r1", video_url: `${SITE}1.mp4`, credit: null, checked_at: "2026-12-20T10:00:00Z" }],
        },
        { id: "v2", name: "Older people", region: "South", recordings: [] },
      ],
    },
  ],
};
const ASKED = {
  wording: "w-1",
  statement: "I am the person in this video, and I am 18 or older.",
  items: [
    { key: "dictionary", text: "Show this video in the dictionary.", open: true },
    { key: "attribution", text: "Show my name beside this video.", open: true },
    { key: "training", text: "Use this video to train computer programs.", open: false },
  ],
};
const NO = { dictionary: false, attribution: false, training: false };
const MINE = {
  id: "r1", word: "bank", meaning: "where money is kept", variant: "Usual", video_url: `${SITE}1.mp4`, version: 1,
  status: "draft", shown: false, permissions: NO, note: "", updated_at: "2026-12-26T10:00:00Z",
};
const VIDEOS = [{ id: 7, url: `${SITE}7.mp4`, concept: "bank" }, { id: 8, url: `${SITE}8.mp4`, concept: "river" }];

const button = (name) => screen.getByRole("button", { name });
const box = (name) => screen.getByRole("checkbox", { name });
const storeWith = (on) =>
  configureStore({
    reducer: { flags: flagsReducer, apiAuth: (state = { status: "authenticated" }) => state },
    preloadedState: { flags: { ...flagsReducer(undefined, { type: "x" }), values: { ...envDefaults({}), sign_dictionary: on }, status: "ready" } },
  });
const at = (path, { on = true } = {}) =>
  render(
    <Provider store={storeWith(on)}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/learn/dictionary" element={<DictionaryPage />} />
          <Route path="/learn/dictionary/mine" element={<MyRecordingsPage />} />
          <Route path="/learn/dictionary/check" element={<CheckPage />} />
          <Route path="/learn/dictionary/:wordId" element={<WordPage />} />
        </Routes>
      </MemoryRouter>
    </Provider>
  );

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  library.lookupSign.mockReset().mockResolvedValue({ videos: [], fingerspell: true });
  api.searchWords.mockResolvedValue(page([BANK, RIVER]));
  api.getWord.mockResolvedValue(WORD);
  api.getPermissions.mockResolvedValue(ASKED);
  api.listOwnVideos.mockResolvedValue(VIDEOS);
  api.listMine.mockResolvedValue([MINE]);
  api.getDesk.mockResolvedValue({ waiting: [], reports: [] });
  api.listReviewers.mockRejectedValue(new ApiError(403, { detail: "Platform admin only" }));
});

it("the flag is known, and off by default", () => {
  expect(FLAG_NAMES).toContain("sign_dictionary");
  expect(envDefaults({}).sign_dictionary).toBe(false);
  expect(envDefaults({ VITE_FLAG_SIGN_DICTIONARY: "true" }).sign_dictionary).toBe(true);
});

describe("finding a sign", () => {
  it("lists the words with their meanings, and says which have no checked recording", async () => {
    at("/learn/dictionary");
    const bank = (await screen.findByRole("link", { name: "bank" })).closest("li");
    expect(bank).toHaveTextContent("where money is kept; the side of a river");
    expect(bank).toHaveTextContent("1 checked recording");
    expect(screen.getByRole("link", { name: "river" }).closest("li")).toHaveTextContent("No checked recording yet");
    expect(screen.queryByRole("link", { name: "Check sign recordings" })).toBeNull();
    expect(screen.queryByText(/Add a word/)).toBeNull();
  });

  it("searches when asked to, and an older answer does not replace a newer one", async () => {
    let slow;
    at("/learn/dictionary");
    await screen.findByRole("link", { name: "bank" });
    api.searchWords.mockImplementation((q) => (q === "riv" ? new Promise((r) => { slow = r; }) : Promise.resolve(page([RIVER]))));
    const find = (text) => {
      fireEvent.change(screen.getByRole("textbox", { name: "Word or meaning" }), { target: { value: text } });
      fireEvent.click(button("Find"));
    };
    find("riv");
    await waitFor(() => expect(slow).toBeTypeOf("function"));
    find(" river ");
    await waitFor(() => expect(api.searchWords).toHaveBeenLastCalledWith("river", 0));
    await screen.findByText("1 word");
    await act(async () => slow(page([BANK, RIVER])));
    expect(screen.getByRole("link", { name: "river" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "bank" })).toBeNull();
  });

  it("a word that is not there: says so, and shows library videos only as not checked", async () => {
    api.searchWords.mockResolvedValue(page([]));
    library.lookupSign.mockResolvedValue({ videos: [{ url: `${SITE}x.mp4`, concept: "tree" }], fingerspell: false });
    at("/learn/dictionary?q=tree");
    await screen.findByText("“tree” is not in the dictionary yet.");
    const part = (await screen.findByRole("heading", { name: /^Not checked/ })).closest("section");
    expect(part).toHaveTextContent("No sign reviewer has checked them");
    expect(within(part).getByLabelText("Not checked: video 1 for tree").tagName).toBe("VIDEO");
  });

  it("a word that is there: no unchecked videos beside it", async () => {
    api.searchWords.mockResolvedValue(page([BANK]));
    library.lookupSign.mockResolvedValue({ videos: [{ url: `${SITE}x.mp4`, concept: "bank" }], fingerspell: false });
    at("/learn/dictionary?q=bank");
    await screen.findByRole("link", { name: "bank" });
    await act(async () => {});
    expect(library.lookupSign).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: /^Not checked/ })).toBeNull();
  });

  it("shows more words, after the ones that are there", async () => {
    api.searchWords.mockResolvedValueOnce(page([BANK], { total: 2 })).mockResolvedValueOnce(page([RIVER], { total: 2 }));
    at("/learn/dictionary");
    await screen.findByText("2 words");
    fireEvent.click(button("Show more words"));
    await screen.findByRole("link", { name: "river" });
    expect(api.searchWords).toHaveBeenLastCalledWith("", 1);
    expect(screen.getByRole("link", { name: "bank" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show more words" })).toBeNull();
  });

  it("no answer: says so, and tries again", async () => {
    api.searchWords.mockRejectedValueOnce(new ApiError(0));
    at("/learn/dictionary");
    await screen.findByText(/did not answer/);
    fireEvent.click(button("Try again"));
    await screen.findByRole("link", { name: "bank" });
  });

  it("who may edit can add a word; what was typed stays when that fails", async () => {
    api.searchWords.mockResolvedValue(page([], { may_edit: true }));
    api.addEntry.mockRejectedValueOnce(new ApiError(422, { detail: "The word can be at most 80 characters" })).mockResolvedValueOnce(WORD);
    at("/learn/dictionary");
    await screen.findByRole("link", { name: "Check sign recordings" });
    const field = (name) => screen.getByRole("textbox", { name, hidden: true });
    fireEvent.change(field("Word"), { target: { value: "bank" } });
    fireEvent.change(field("What it means here"), { target: { value: "where money is kept" } });
    const add = screen.getByRole("button", { name: "Add", hidden: true });
    expect(add).toBeDisabled();
    fireEvent.change(field("Name of this way to sign it"), { target: { value: "Usual" } });
    fireEvent.click(add);
    await screen.findByText("The word can be at most 80 characters");
    expect(field("Word")).toHaveValue("bank");
    fireEvent.click(screen.getByRole("button", { name: "Add", hidden: true }));
    await screen.findByRole("link", { name: "bank" });
    expect(api.addEntry).toHaveBeenLastCalledWith({ word: "bank", meaning: "where money is kept", variant: "Usual", region: "" });
  });
});

describe("a word", () => {
  it("shows each way to sign it, who checked it when, and no name that was not allowed", async () => {
    at("/learn/dictionary/w1");
    await screen.findByRole("heading", { level: 1, name: "bank" });
    expect(screen.getByRole("heading", { name: "Older people (South)" })).toBeInTheDocument();
    const video = screen.getByLabelText("Sign for bank: where money is kept. Usual, recording 1");
    expect(video).toHaveAttribute("src", `${SITE}1.mp4`);
    expect(video).toHaveAttribute("controls");
    expect(video).not.toHaveAttribute("autoplay");
    expect(screen.getByText(/Checked by a sign reviewer on .*2026/)).toBeInTheDocument();
    expect(screen.queryByText(/Signed by/)).toBeNull();
    expect(screen.getByText("No checked recording yet")).toBeInTheDocument();
    fireEvent.click(box("Slow"));
    expect(video.playbackRate).toBe(0.5);
    // library videos only when there is no checked recording at all
    expect(library.lookupSign).not.toHaveBeenCalled();
  });

  it("a video that cannot be played is said, not left as an empty picture", async () => {
    at("/learn/dictionary/w1");
    fireEvent.error(await screen.findByLabelText(/^Sign for bank/));
    expect(screen.getByText("This video cannot be played right now.")).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Sign for bank/)).toBeNull();
  });

  it("a name is shown when it was allowed", async () => {
    const named = structuredClone(WORD);
    named.meanings[0].variants[0].recordings[0].credit = "Dana";
    api.getWord.mockResolvedValue(named);
    at("/learn/dictionary/w1");
    await screen.findByText("Signed by Dana");
  });

  it("a wrong sign can be reported, with a reason; nothing is sent before one is chosen", async () => {
    api.reportRecording.mockResolvedValue(null);
    at("/learn/dictionary/w1");
    fireEvent.click(await screen.findByRole("button", { name: "Report a wrong sign: bank" }));
    fireEvent.click(await screen.findByRole("button", { name: "Send the report" }));
    await screen.findByText("Choose what is wrong.");
    expect(api.reportRecording).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "It is the sign for another meaning" }));
    fireEvent.click(button("Send the report"));
    await screen.findByText(/Thank you/);
    expect(api.reportRecording).toHaveBeenCalledWith("r1", "wrong_meaning", "");
    // the next report is about something else: nothing of this one is filled in
    fireEvent.click(button("Report a wrong sign: bank"));
    expect(screen.getAllByRole("radio").filter((r) => r.checked)).toEqual([]);
    expect(screen.queryByText(/Thank you/)).toBeNull();
  });

  it("a report that did not arrive is not thanked for, and what was chosen stays", async () => {
    api.reportRecording.mockRejectedValue(new ApiError(0));
    at("/learn/dictionary/w1");
    fireEvent.click(await screen.findByRole("button", { name: "Report a wrong sign: bank" }));
    fireEvent.click(await screen.findByRole("radio", { name: "It is the sign for another meaning" }));
    fireEvent.click(button("Send the report"));
    await screen.findByText(/did not answer/);
    expect(screen.queryByText(/Thank you/)).toBeNull();
    expect(screen.getByRole("radio", { name: "It is the sign for another meaning" })).toBeChecked();
  });
});

describe("a mistake and a library video", () => {
  const typo = (n) => ({ ...WORD, meanings: [{ ...WORD.meanings[0], variants: WORD.meanings[0].variants.slice(-n).map((v) => ({ ...v, recordings: [], removable: true })) }] });

  it("what was typed wrong can be removed by who may, after a question", async () => {
    api.getWord.mockResolvedValueOnce(typo(2)).mockResolvedValueOnce(typo(1));
    api.removeVariant.mockResolvedValue(null);
    at("/learn/dictionary/w1");
    fireEvent.click(await screen.findByRole("button", { name: "Remove this way to sign it: bank: where money is kept (Usual)" }));
    const sure = await screen.findByRole("alertdialog");
    expect(api.removeVariant).not.toHaveBeenCalled();
    fireEvent.click(within(sure).getByRole("button", { name: "Remove it" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Usual" })).toBeNull());
    expect(api.removeVariant).toHaveBeenCalledWith("v1");
    // the last one: the word is gone with it
    fireEvent.click(screen.getByRole("button", { name: /^Remove this way to sign it/ }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Remove it" }));
    await screen.findByRole("heading", { level: 1, name: "Sign dictionary" });
  });

  it("nobody else sees that", async () => {
    at("/learn/dictionary/w1");
    await screen.findByRole("heading", { name: "Usual" });
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });

  it("a library video can be reported, and which word it is for is not asked", async () => {
    api.searchWords.mockResolvedValue(page([]));
    api.reportLibraryVideo.mockResolvedValue(null);
    library.lookupSign.mockResolvedValue({ videos: [{ url: `${SITE}x.mp4`, concept: "tree" }], fingerspell: false });
    at("/learn/dictionary?q=tree");
    fireEvent.click(await screen.findByRole("button", { name: "Report a wrong sign: tree" }));
    expect(screen.queryByRole("textbox", { name: /Which word/ })).toBeNull();
    fireEvent.click(await screen.findByRole("radio", { name: "This is not the sign for this word" }));
    fireEvent.click(button("Send the report"));
    await screen.findByText(/Thank you/);
    expect(api.reportLibraryVideo).toHaveBeenCalledWith("tree", `${SITE}x.mp4`, "wrong_sign", "");
    expect(api.reportGenerated).not.toHaveBeenCalled();
  });
});

describe("offering a recording", () => {
  const open = async () => {
    api.listMine.mockResolvedValue([]);
    at("/learn/dictionary/mine?variant=v1&for=bank%3A%20where%20money%20is%20kept%20(Usual)");
    await screen.findByRole("heading", { name: "Offer a recording for bank: where money is kept (Usual)" });
  };
  const choose = (id) => fireEvent.change(screen.getByRole("combobox", { name: "Which of your videos?" }), { target: { value: id } });

  it("nothing is ticked beforehand, each use is its own question, and training is not asked", async () => {
    await open();
    expect(screen.getAllByRole("checkbox").filter((c) => c.checked)).toEqual([]);
    expect(box("Show this video in the dictionary.")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /train/ })).toBeNull();
    expect(screen.getByText(/not used to train computer programs/)).toBeInTheDocument();
  });

  it("says what saving without a yes does to a video that is in the library already", async () => {
    await open();
    expect(screen.getByText(/stops showing this video in its video library and in the lessons/)).toBeInTheDocument();
    fireEvent.click(box("Show this video in the dictionary."));
    expect(screen.queryByText(/stops showing this video/)).toBeNull();
  });

  it("is saved with exactly the answers given and the wording that was shown", async () => {
    api.contribute.mockResolvedValue(MINE);
    await open();
    const save = button("Save (nobody sees it yet)");
    choose("7");
    expect(save).toBeDisabled(); // who is in the video has to be said
    fireEvent.click(box(ASKED.statement));
    expect(save).toBeEnabled();
    choose("8"); // another video: the statement was about the first
    expect(box(ASKED.statement)).not.toBeChecked();
    fireEvent.click(box(ASKED.statement));
    fireEvent.click(box("Show this video in the dictionary."));
    api.listMine.mockResolvedValue([MINE]);
    fireEvent.click(save);
    await screen.findByText("Saved. Send it to be checked when you are ready.");
    expect(api.contribute).toHaveBeenCalledWith({
      variant_id: "v1", video_id: 8, statement: true, wording: "w-1",
      permissions: { dictionary: true, attribution: false, training: false },
    });
    expect(api.submitRecording).not.toHaveBeenCalled(); // saving sends nothing to a reviewer
    expect(screen.queryByRole("heading", { name: /^Offer a recording/ })).toBeNull();
  });

  it("when training may be asked about, it is one more question, not ticked", async () => {
    api.getPermissions.mockResolvedValue({ ...ASKED, items: ASKED.items.map((p) => ({ ...p, open: true })) });
    await open();
    expect(box("Use this video to train computer programs.")).not.toBeChecked();
    expect(screen.queryByText(/not used to train/)).toBeNull();
    fireEvent.click(box("Show this video in the dictionary."));
    expect(box("Use this video to train computer programs.")).not.toBeChecked();
  });

  it("no videos: says so", async () => {
    api.listOwnVideos.mockResolvedValue([]);
    await open();
    expect(screen.getByText(/no sign videos/)).toBeInTheDocument();
  });
});

describe("my recordings", () => {
  const mine = async (more) => {
    api.listMine.mockResolvedValue([{ ...MINE, ...more }]);
    at("/learn/dictionary/mine");
    return (await screen.findByRole("heading", { name: "bank: where money is kept (Usual)" })).closest("li");
  };

  it.each([
    [{ status: "draft" }, /Not sent to be checked/],
    [{ status: "in_review", permissions: { ...NO, dictionary: true } }, /Waiting for a sign reviewer/],
    [{ status: "in_review" }, /Not being checked/],
    [{ status: "approved", shown: true, permissions: { ...NO, dictionary: true } }, /Checked, and shown/],
    [{ status: "approved" }, /Checked, but not shown/],
    [{ status: "returned", note: "The hand leaves the picture" }, /Sent back.*The hand leaves the picture/],
    [{ status: "withdrawn", video_url: null }, /Taken back/],
  ])("says where it stands: %o", async (state, words) => {
    expect(await mine(state)).toHaveTextContent(words);
  });

  it("an answer is saved by itself, and what the server says is shown", async () => {
    await mine({ status: "approved", shown: true, permissions: { ...NO, dictionary: true } });
    api.answerPermission.mockResolvedValue({ ...MINE, status: "approved" });
    fireEvent.click(box("Show this video in the dictionary."));
    await screen.findByText("Saved: not allowed any more.");
    expect(api.answerPermission).toHaveBeenCalledTimes(1);
    expect(api.answerPermission).toHaveBeenCalledWith("r1", "dictionary", false, "w-1");
    expect(screen.getByText(/Checked, but not shown/)).toBeInTheDocument();
  });

  it("an answer that could not be saved is not shown as given", async () => {
    await mine();
    api.answerPermission.mockRejectedValue(new ApiError(0));
    fireEvent.click(box("Show this video in the dictionary."));
    await screen.findByText(/did not answer/);
    expect(box("Show this video in the dictionary.")).not.toBeChecked();
  });

  it("a yes to training that was given once can be taken back, also when it is no longer asked", async () => {
    await mine({ permissions: { ...NO, training: true } });
    expect(box("Use this video to train computer programs.")).toBeChecked();
  });

  it("is sent to be checked only by the person, and only when it may be shown", async () => {
    await mine();
    expect(button(/^Send it to be checked/)).toBeDisabled();
    expect(screen.getByText(/It can be checked once you allow it/)).toBeInTheDocument();
  });

  it("another video needs the statement about who is in it again", async () => {
    await mine();
    api.replaceVideo.mockResolvedValue({ ...MINE, version: 2, video_url: `${SITE}8.mp4` });
    fireEvent.click(button(/^Use another video/));
    const choice = screen.getByRole("combobox", { name: "Which of your videos?" });
    const save = choice.closest("form").querySelector('button[type="submit"]');
    fireEvent.change(choice, { target: { value: "8" } });
    expect(save).toBeDisabled();
    fireEvent.click(box(ASKED.statement));
    fireEvent.click(save);
    await waitFor(() => expect(api.replaceVideo).toHaveBeenCalledWith("r1", 8));
  });

  it("taking it back is asked once more, and then it is over", async () => {
    await mine({ status: "approved", shown: true, permissions: { ...NO, dictionary: true } });
    api.withdrawRecording.mockResolvedValue({ ...MINE, status: "withdrawn", video_url: null });
    fireEvent.click(button(/^Take it back/));
    await screen.findByText("Take this recording back?");
    expect(api.withdrawRecording).not.toHaveBeenCalled();
    fireEvent.click(button("Take it back"));
    await screen.findByText(/The dictionary does not use it any more/);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("without the flag: no and take back are there, a yes and sending are not (R94-D2)", async () => {
    api.listMine.mockResolvedValue([
      { ...MINE, permissions: { ...NO, dictionary: true }, status: "approved", shown: true },
      { ...MINE, id: "r2", word: "river", meaning: "water that flows" },
    ]);
    at("/learn/dictionary/mine", { on: false });
    const bank = (await screen.findByRole("heading", { name: "bank: where money is kept (Usual)" })).closest("li");
    const river = screen.getByRole("heading", { name: "river: water that flows (Usual)" }).closest("li");
    expect(screen.getByText(/not switched on for your account now/)).toBeInTheDocument();
    expect(within(bank).getAllByRole("checkbox", { name: /dictionary|name/ })).toHaveLength(1);
    expect(within(river).queryByRole("checkbox", { name: /dictionary|name/ })).toBeNull();
    expect(river).toHaveTextContent("You allow nothing with this recording.");
    expect(within(river).queryByRole("button", { name: /^Send it/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Use another video/ })).toBeNull();
    expect(screen.queryByText(/Your videos cannot be read/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Back to the dictionary" })).toBeNull();
    expect(api.listOwnVideos).not.toHaveBeenCalled();
    api.answerPermission.mockResolvedValue({ ...MINE, status: "approved" });
    fireEvent.click(within(bank).getByRole("checkbox", { name: "Show this video in the dictionary." }));
    await waitFor(() => expect(api.answerPermission).toHaveBeenCalledWith("r1", "dictionary", false, "w-1"));
    expect(within(river).getByRole("button", { name: /^Take it back/ })).toBeEnabled();
  });

  it("without the flag and without a recording there is no such page", async () => {
    api.listMine.mockRejectedValue(new ApiError(404, { detail: "Not Found" }));
    api.getPermissions.mockRejectedValue(new ApiError(404, { detail: "Not Found" }));
    at("/learn/dictionary/mine", { on: false });
    await waitFor(() => expect(screen.queryByText("My sign recordings")).toBeNull());
  });

  it("a video that is gone, and one that is held back, are said", async () => {
    const gone = await mine({ status: "approved", permissions: { ...NO, dictionary: true }, video_gone: true });
    expect(gone).toHaveTextContent(/no longer among your sign videos/);
    expect(within(gone).queryByLabelText(/^Your recording for/)).toBeNull();
    expect(within(gone).getByRole("button", { name: /^Use another video/ })).toBeEnabled();
  });
  it("one whose video is gone cannot be sent, whatever was allowed", async () => {
    const gone = await mine({ status: "draft", permissions: { ...NO, dictionary: true }, video_gone: true });
    expect(within(gone).queryByRole("button", { name: /^Send it/ })).toBeNull();
    expect(within(gone).getByRole("button", { name: /^Take it back/ })).toBeEnabled();
  });
  it("one that is held back", async () => {
    const held = await mine({ status: "approved", permissions: { ...NO, dictionary: true }, held: true });
    expect(held).toHaveTextContent(/somebody reported that it should not be here/);
    expect(held).not.toHaveTextContent(/you do not allow it/);
  });

  it("without the older part of TalkMotion a recording can still be taken back", async () => {
    api.listOwnVideos.mockRejectedValue(new ApiError(503, { detail: "x" }));
    await mine();
    expect(screen.getByText(/Your videos cannot be read right now/)).toBeInTheDocument();
    expect(button(/^Take it back/)).toBeEnabled();
    expect(screen.queryByRole("button", { name: /^Use another video/ })).toBeNull();
  });
});

describe("checking", () => {
  const WAITING = {
    id: "r1", word: "bank", meaning: "where money is kept", variant: "Usual", region: "", video_url: `${SITE}1.mp4`, version: 3,
    updated_at: "2026-12-26T10:00:00Z", own: false,
  };
  const REPORT = {
    id: "p1", recording_id: "r9", word: "river", video_url: `${SITE}9.mp4`, version: 2, status: "approved", generated: false,
    reason: "wrong_sign", note: "", created_at: "2026-12-26T10:00:00Z",
  };

  it("is only for named reviewers", async () => {
    api.getDesk.mockRejectedValue(new ApiError(403, { detail: "Sign reviewers only" }));
    at("/learn/dictionary/check");
    await screen.findByText(/Only people named as sign reviewers/);
    expect(screen.queryByRole("heading", { name: "Waiting to be checked" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Sign reviewers" })).toBeNull();
  });

  it("a decision is about the version that was shown, and sending back needs the reason", async () => {
    api.getDesk.mockResolvedValue({ waiting: [WAITING], reports: [] });
    api.reviewRecording.mockResolvedValue(null);
    at("/learn/dictionary/check");
    expect(await screen.findByRole("button", { name: /^Send it back/ })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: /What is not right/ }), { target: { value: "Wrong hand" } });
    fireEvent.click(button(/^Send it back/));
    await waitFor(() => expect(api.reviewRecording).toHaveBeenCalledWith("r1", 3, "returned", "Wrong hand"));
    await screen.findByText(/^Sent back:/);
  });

  it("a refused decision is not reported as saved, and the list is read again", async () => {
    api.getDesk.mockResolvedValue({ waiting: [WAITING], reports: [] });
    api.reviewRecording.mockRejectedValue(new ApiError(409, { detail: "This recording was changed. Look at it again." }));
    at("/learn/dictionary/check");
    fireEvent.click(await screen.findByRole("button", { name: /^The sign is right/ }));
    await screen.findByText("This recording was changed. Look at it again.");
    expect(screen.queryByText(/^Saved/)).toBeNull();
    expect(api.getDesk).toHaveBeenCalledTimes(2);
  });

  it("one's own recording cannot be decided about", async () => {
    api.getDesk.mockResolvedValue({ waiting: [{ ...WAITING, own: true }], reports: [] });
    at("/learn/dictionary/check");
    await screen.findByText(/This is your own recording/);
    expect(screen.queryByRole("button", { name: /^The sign is right/ })).toBeNull();
  });

  it("says so when only the oldest are shown", async () => {
    api.getDesk.mockResolvedValue({ waiting: [WAITING], waiting_count: 1, reports: [REPORT], report_count: 140 });
    at("/learn/dictionary/check");
    const reports = (await screen.findByRole("heading", { name: "Reports of wrong signs" })).closest("section");
    expect(within(reports).getByText(/^These are the 1 oldest of 140\./)).toBeInTheDocument();
    expect(screen.getAllByText(/oldest of/)).toHaveLength(1);
  });

  it("a report: the recording can be taken out, or the report closed", async () => {
    const avatar = { ...REPORT, id: "p2", recording_id: null, word: "tree", video_url: null, version: null, status: null, generated: true };
    api.getDesk.mockResolvedValue({ waiting: [], reports: [REPORT, avatar] });
    api.closeReport.mockResolvedValue(null);
    at("/learn/dictionary/check");
    const tree = (await screen.findByRole("heading", { name: "tree" })).closest("li");
    expect(tree).toHaveTextContent("Signed by the computer (avatar)");
    expect(within(tree).queryByRole("button", { name: /^Take it out/ })).toBeNull();
    const river = screen.getByRole("heading", { name: "river" }).closest("li");
    fireEvent.change(within(river).getByRole("textbox"), { target: { value: "It is another word" } });
    fireEvent.click(within(river).getByRole("button", { name: /^Take it out/ }));
    await waitFor(() => expect(api.reviewRecording).toHaveBeenCalledWith("r9", 2, "returned", "It is another word"));
    fireEvent.click(await screen.findByRole("button", { name: "Close the report. tree" }));
    await waitFor(() => expect(api.closeReport).toHaveBeenCalledWith("p2"));
  });

  it("what a report is about: a library video is not called the avatar, and what holds a recording back is said", async () => {
    const lib = { ...REPORT, id: "p3", recording_id: null, word: "tree", video_url: `${SITE}t.mp4`, version: null, status: null, library: true };
    api.getDesk.mockResolvedValue({ waiting: [], reports: [lib, { ...REPORT, reason: "not_allowed" }] });
    at("/learn/dictionary/check");
    const tree = (await screen.findByRole("heading", { name: "tree" })).closest("li");
    expect(tree).toHaveTextContent("A video from TalkMotion's library, which nobody has checked");
    expect(tree).not.toHaveTextContent(/avatar|A recording in the dictionary|out of the dictionary/);
    expect(within(tree).getByLabelText("The reported recording for tree")).toBeInTheDocument();
    expect(within(tree).queryByRole("button", { name: /^Take it out/ })).toBeNull();
    const river = screen.getByRole("heading", { name: "river" }).closest("li");
    expect(river).toHaveTextContent(/out of the dictionary until every report of this kind about it is closed/);
    expect(screen.getByText(/about your own recordings are not listed here/)).toBeInTheDocument();
  });

  it("an admin sees that nobody has been named, and names somebody with a reason", async () => {
    api.getDesk.mockRejectedValue(new ApiError(403, {}));
    api.listReviewers.mockResolvedValue([]);
    api.nameReviewer.mockResolvedValue([{ user_id: "u1", username: "robin", display_name: "Robin", basis: "Fluent", added_at: "2026-12-26T10:00:00Z" }]);
    at("/learn/dictionary/check");
    await screen.findByText(/Nobody has been named yet/);
    fireEvent.change(screen.getByRole("textbox", { name: "Username" }), { target: { value: "robin" } });
    expect(button("Name as a sign reviewer")).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: /Why can this person/ }), { target: { value: "Fluent" } });
    fireEvent.click(button("Name as a sign reviewer"));
    await screen.findByRole("button", { name: "Remove. Robin" });
    expect(api.nameReviewer).toHaveBeenCalledWith("robin", "Fluent");
  });
});

describe("beside the signing avatar", () => {
  const show = (sign_dictionary, props) => {
    const store = configureStore({
      reducer: { flags: flagsReducer },
      preloadedState: { flags: { ...flagsReducer(undefined, { type: "x" }), values: { ...envDefaults({}), sign_dictionary } } },
    });
    return render(<Provider store={store}><AvatarReport {...props} /></Provider>);
  };
  const report = () => screen.queryByRole("button", { name: "Report a wrong sign" });

  it("only with the flag, an account, and not in a private conversation", () => {
    setTokens({ access_token: "a", refresh_token: "r" });
    const views = [[false, {}, false], [true, { privateMode: true }, false], [true, {}, true]];
    for (const [flag, props, there] of views) {
      const { unmount } = show(flag, props);
      expect(Boolean(report()), JSON.stringify([flag, props])).toBe(there);
      unmount();
    }
    clearTokens();
    show(true);
    expect(report()).toBeNull();
  });

  it("asks which word it was", async () => {
    setTokens({ access_token: "a", refresh_token: "r" });
    api.reportGenerated.mockResolvedValue(null);
    show(true);
    fireEvent.click(report());
    fireEvent.click(await screen.findByRole("radio", { name: "This is not the sign for this word" }));
    fireEvent.click(button("Send the report"));
    await screen.findByText("Write which word was signed wrong.");
    fireEvent.change(screen.getByRole("textbox", { name: "Which word was signed wrong?" }), { target: { value: " tree " } });
    fireEvent.click(button("Send the report"));
    await screen.findByText(/Thank you/);
    expect(api.reportGenerated).toHaveBeenCalledWith("tree", "wrong_sign", "");
    clearTokens();
  });
});
