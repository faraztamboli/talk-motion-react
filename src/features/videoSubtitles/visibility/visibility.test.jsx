import "../testI18n";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { Modal } from "antd";

const server = vi.hoisted(() => ({ functions: new Set(), calls: [], replies: {} }));
vi.mock("../../../api/rpc", async () => {
  const actual = await vi.importActual("../../../api/rpc");
  return {
    ...actual,
    sessionToken: () => "tok",
    hasRpc: (name) => server.functions.has(name),
    rpc: vi.fn(async (name, args) => {
      server.calls.push({ name, args });
      const reply = server.replies[name];
      if (reply instanceof Error) throw reply;
      return typeof reply === "function" ? reply(...args) : reply;
    }),
  };
});
vi.mock("../viewer/SubtitledVideoPlayer", () => ({ default: () => <div data-testid="player">{window.location.href}</div> }));
vi.mock("../../destinations/RelatedActions", () => ({ default: () => null }));
vi.mock("../../../components/ui/AIContentGenerator", () => ({ default: () => null }));

import { classicApi } from "../../../app/classicApi";
import RecordingLibrary from "../library/RecordingLibrary";
import RecordingViewer from "../viewer/RecordingViewer";
import PublishStep from "../designer/PublishStep";
import { AddVideosModal } from "../../teach/courseModals";
import { normalizeDetails } from "../normalizeRecording";
import { linkAddress, linkSecret } from "./visibility";
import { FLAG_NAMES, envDefaults } from "../../../config/flags";

const SECRET = "a".repeat(39) + "1";
const SECOND = "b".repeat(39) + "2";
const row = (id, extra = {}) => ({
  id, title: `Video ${id}`, original_video_url: "https://youtu.be/dQw4w9WgXcQ", create_user: "ann", creator_fullname: "Ann A",
  is_public: 0, shot_count: 0, caption_count: 0, ...extra,
});
let video; // what the server knows about video 7
const details = () => ({
  ok: true, recording: row(7, { is_public: video.visibility === "public" ? 1 : 0 }), video_id: "dQw4w9WgXcQ",
  access: video.access, can_edit: video.access === "owner", shots: video.shots || [], captions: video.captions || [], captions_available: true,
  signed_in_video: Boolean(video.signedInVideo),
  ...(video.access === "owner" ? { visibility: video.visibility, link: video.link, people_by_name: video.people } : {}),
});

function app(ui, { flag = true, at = "/", path = "/" } = {}) {
  const store = configureStore({
    reducer: { [classicApi.reducerPath]: classicApi.reducer, flags: () => ({ values: { video_visibility: flag } }), user: () => ({ username: "ann" }) },
    middleware: (gdm) => gdm({ serializableCheck: false }).concat(classicApi.middleware),
  });
  let place;
  const Where = () => {
    place = useLocation();
    return null;
  };
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[at]}>
        <Where />
        <Routes>
          <Route path={path} element={ui} />
        </Routes>
      </MemoryRouter>
    </Provider>
  );
  return { place: () => place, asked: () => Object.values(store.getState()[classicApi.reducerPath].queries).map((q) => q.endpointName) };
}
const viewer = (options = {}) => app(<RecordingViewer />, { at: "/video-subtitles/library/7", path: "/video-subtitles/library/:recordingId", ...options });
const called = (name) => server.calls.filter((c) => c.name === name).map((c) => c.args);
const choice = (name) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
const answer = async (name) => fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name }));
const clipboard = (value) => Object.defineProperty(window.navigator, "clipboard", { value, configurable: true });
const openChoices = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /^Who can watch: / }));
  await screen.findByRole("group", { name: "Who can watch" });
};

beforeEach(() => {
  video = { access: "owner", visibility: "classroom", link: null, people: 0 };
  server.functions = new Set(["listVideoRecordings", "getVideoRecordingDetails", "setVideoRecordingVisibility", "getRecordingAvatarTrack"]);
  server.calls = [];
  server.replies = {
    getVideoRecordingDetails: details,
    listVideoRecordings: () => ({ ok: true, rows: [], total: 0 }),
    getRecordingAvatarTrack: () => ({ ok: true, cues: [] }),
    setVideoRecordingVisibility: (token, id, visibility, newLink) => {
      const link = visibility === "link" ? (newLink ? SECOND : SECRET) : null;
      video = { ...video, visibility, link };
      return { ok: true, video_recording_id: id, visibility, link, old_addresses: video.left || 0 };
    },
  };
});
afterEach(() => {
  Modal.destroyAll();
  delete window.navigator.clipboard;
});

it("the four choices are known as a flag, and off", () => {
  expect(FLAG_NAMES).toContain("video_visibility");
  expect(envDefaults({}).video_visibility).toBe(false);
});

describe("the address of a link", () => {
  it("has the secret where a browser does not send it to a web server", () => {
    const address = new URL(linkAddress("7", SECRET, "https://talk.example"));
    expect(address.pathname + address.search).toBe("/video-subtitles/library/7");
    expect(linkSecret({ hash: address.hash })).toBe(SECRET);
  });

  it("nothing else in an address is taken for a secret", () => {
    for (const hash of ["", "#", "#link=", "#link=short", "#captions", `#other=${SECRET}`, `#link=${SECRET}<x>`]) expect(linkSecret({ hash })).toBeNull();
    expect(linkSecret({ hash: "", state: { navFrom: "/x" } })).toBeNull();
    expect(linkSecret(undefined)).toBeNull();
  });
});

describe("opening a link", () => {
  it("the secret goes to the server and out of the address, before the player is there, and stays for a reload", async () => {
    video = { access: "link", captions: [{ language: "en", cues: [{ start_ms: 0, end_ms: 900, text: "Hello" }] }] };
    const { place } = viewer({ at: `/video-subtitles/library/7?from=mail#link=${SECRET}`, flag: false });
    expect(await screen.findByTestId("player")).toBeInTheDocument();
    expect(called("getVideoRecordingDetails").every((args) => args[2] === SECRET)).toBe(true);
    await waitFor(() => expect(called("getRecordingAvatarTrack")[0]).toEqual(["tok", 7, "en", SECRET]));
    expect(place().hash).toBe("");
    expect(place().search).toBe("?from=mail");
    expect(linkSecret(place())).toBe(SECRET);
  });

  it("without a link nothing more is sent than before", async () => {
    video = { access: "public", captions: [{ language: "en", cues: [{ start_ms: 0, end_ms: 900, text: "Hello" }] }] };
    viewer();
    await screen.findByTestId("player");
    expect(called("getVideoRecordingDetails")[0]).toEqual(["tok", 7]);
    await waitFor(() => expect(called("getRecordingAvatarTrack")[0]).toEqual(["tok", 7, "en"]));
  });

  it("an older server is not given an argument it does not know", async () => {
    server.functions.delete("setVideoRecordingVisibility");
    video = { access: "public" };
    const { place } = viewer({ at: `/video-subtitles/library/7#link=${SECRET}` });
    await screen.findByTestId("player");
    expect(called("getVideoRecordingDetails")[0]).toEqual(["tok", 7]);
    expect(place().hash).toBe("");
  });

  it("a link that was ended says so, and what to do", async () => {
    server.replies.getVideoRecordingDetails = { ok: false, code: "not_found", error: "no" };
    viewer({ at: `/video-subtitles/library/7#link=${SECRET}` });
    expect(await screen.findByText("This link doesn't open the video")).toBeInTheDocument();
    expect(screen.getByText(/Ask the person who sent it for a new link/)).toBeInTheDocument();
  });

  it("without a link the page says what it always said", async () => {
    server.replies.getVideoRecordingDetails = { ok: false, code: "not_found", error: "no" };
    viewer();
    expect(await screen.findByText("This recording isn't available")).toBeInTheDocument();
  });
});

describe("who can watch", () => {
  it("shows the four choices, which one it is, and saves another at one press", async () => {
    viewer();
    await openChoices();
    const group = screen.getByRole("group", { name: "Who can watch" });
    expect(within(group).getAllByRole("button").map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true", "false", "false"]);
    fireEvent.click(choice("My classes")); // the present one: nothing to do
    fireEvent.click(choice("Only me"));
    await waitFor(() => expect(choice("Only me")).toHaveAttribute("aria-pressed", "true"));
    expect(called("setVideoRecordingVisibility")).toEqual([["tok", 7, "private", false]]);
    expect(screen.queryByLabelText("Link to this video")).toBeNull();
    expect(await screen.findByRole("button", { name: "Who can watch: Only me" })).toBeInTheDocument();
  });

  it("everyone: only after a question", async () => {
    viewer();
    await openChoices();
    fireEvent.click(choice("Everyone on TalkMotion"));
    expect(await screen.findByText("It will be listed in the library for everyone signed in.")).toBeInTheDocument();
    expect(called("setVideoRecordingVisibility")).toEqual([]);
    await answer("Make it public");
    await waitFor(() => expect(called("setVideoRecordingVisibility")).toEqual([["tok", 7, "public", false]]));
  });

  it("a link can be copied, and replaced by a new one after a question", async () => {
    const writeText = vi.fn(async () => {});
    clipboard({ writeText });
    viewer();
    await openChoices();
    fireEvent.click(choice("Anyone with the link"));
    const field = await screen.findByLabelText("Link to this video");
    expect(field.value).toBe(linkAddress("7", SECRET));
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(linkAddress("7", SECRET)));
    expect(await screen.findByText("Link copied")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Make a new link" }));
    expect(await screen.findByText(/The link you gave to people will stop working. You can then/)).toBeInTheDocument();
    expect(called("setVideoRecordingVisibility")).toHaveLength(1);
    await answer("Make a new link");
    await waitFor(() => expect(screen.getByLabelText("Link to this video").value).toBe(linkAddress("7", SECOND)));
    expect(called("setVideoRecordingVisibility")[1]).toEqual(["tok", 7, "link", true]);
    expect(await screen.findByText("There is a new link. The old one does not work any more.")).toBeInTheDocument();
  });

  it("where nothing can be copied, it says so and the link is there to select", async () => {
    clipboard(undefined);
    video = { ...video, visibility: "link", link: SECRET };
    viewer();
    await openChoices();
    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    expect(await screen.findByText(/Select it in the field and copy it yourself/)).toBeInTheDocument();
  });

  it("ending a link is asked first, also on the way to everyone", async () => {
    video = { ...video, visibility: "link", link: SECRET };
    viewer();
    await openChoices();
    fireEvent.click(choice("Everyone on TalkMotion"));
    expect(await screen.findByText(/for everyone signed in\. The link you gave to people will stop working\./)).toBeInTheDocument();
    await answer("Cancel");
    fireEvent.click(choice("My classes"));
    expect(await screen.findByText("End the link?")).toBeInTheDocument();
    expect(called("setVideoRecordingVisibility")).toEqual([]);
    await waitFor(() => expect(screen.getAllByRole("alertdialog")).toHaveLength(1));
    await answer("End the link");
    await waitFor(() => expect(called("setVideoRecordingVisibility")).toEqual([["tok", 7, "classroom", false]]));
  });

  it("says how many people keep access, and that saved copies stay", async () => {
    video = { ...video, people: 1 };
    viewer();
    await openChoices();
    expect(screen.getByText(/^1 person has access by name or bought this video\. They keep it/)).toHaveTextContent(/Copies that someone already saved cannot be taken back/);
  });

  it("says when old addresses of clips still open them", async () => {
    video = { ...video, visibility: "public", left: 2 };
    viewer();
    await openChoices();
    expect(screen.queryByText(/could not be given a new address/)).toBeNull();
    fireEvent.click(choice("Only me"));
    expect(await screen.findByText(/2 of the signing clips could not be given a new address/)).toBeInTheDocument();
  });

  it("a change that failed is said, and the choice shown is still the server's", async () => {
    server.replies.setVideoRecordingVisibility = { ok: false, code: "unavailable", error: "x" };
    viewer();
    await openChoices();
    fireEvent.click(choice("Only me"));
    expect(await screen.findByText("This choice is not available yet. Nothing was changed.")).toBeInTheDocument();
    server.replies.setVideoRecordingVisibility = new Error("boom");
    fireEvent.click(choice("Only me"));
    expect(await screen.findByText("boom")).toBeInTheDocument();
    expect(choice("My classes")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Who can watch: Only me")).toBeNull();
    // Half of a change may have been made: what the server says now is asked again.
    expect(called("getVideoRecordingDetails").length).toBeGreaterThanOrEqual(3);
  });

  it("someone else's video has no choices and no secret", async () => {
    video = { access: "public" };
    viewer();
    await screen.findByTestId("player");
    expect(screen.queryByRole("button", { name: /Who can watch/ })).toBeNull();
    expect(normalizeDetails(details()).recording).toMatchObject({ visibility: null, link: null, peopleByName: null });
  });

  it.each([["the flag is off", { flag: false }], ["the server is older", { old: true }]])("%s: the public switch as before", async (_, { flag = true, old }) => {
    if (old) {
      server.functions.delete("setVideoRecordingVisibility");
      video = { ...video, visibility: undefined };
    }
    viewer({ flag });
    expect(await screen.findByRole("switch", { name: "Who can watch" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Who can watch/ })).toBeNull();
  });
});

describe("in the studio's last step", () => {
  const publish = (flag) => app(<PublishStep recording={{ id: "7", videoId: "v" }} details={normalizeDetails(details())} />, { flag });

  it("has the same four choices", () => {
    publish(true);
    expect(within(screen.getByRole("group", { name: "Who can watch" })).getAllByRole("button")).toHaveLength(4);
  });

  it("without the flag, the two as before", () => {
    publish(false);
    expect(within(screen.getByRole("group", { name: "Who can watch" })).getAllByRole("button")).toHaveLength(2);
  });
});

describe("in the lists", () => {
  const listed = (rows) => {
    server.replies.listVideoRecordings = (token, scope, search, offset, limit, formats = []) => {
      const found = rows.filter((r) => (!formats.includes("signed") || r.shot_count || r.signed_in_video) && (!formats.includes("captions") || r.caption_count));
      return { ok: true, rows: found, total: found.length };
    };
  };
  const lists = () => called("listVideoRecordings").filter((args) => args[4] === 24);

  it("my videos: the choice is in words and opens the four choices of that video", async () => {
    listed([row(7, { visibility: "classroom" }), row(8, { visibility: "private" })]);
    const { asked } = app(<RecordingLibrary mode="personal" />);
    expect(await screen.findByText("My classes")).toBeInTheDocument();
    expect(asked()).not.toContain("getRecordingDetails"); // nothing is asked before a video is chosen
    expect(screen.getByText("Only me")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(called("getVideoRecordingDetails")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Who can watch: My classes. Change" }));
    const dialog = await screen.findByRole("dialog", { name: "Video 7" });
    fireEvent.click(await within(dialog).findByRole("button", { name: /^Only me/ }));
    await waitFor(() => expect(called("setVideoRecordingVisibility")).toEqual([["tok", 7, "private", false]]));
    await waitFor(() => expect(lists()).toHaveLength(2)); // the list is asked again
    fireEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Video 7" })).toBeNull());
  });

  it("the library says what each video has and has not, and that the signing is not checked", async () => {
    listed([row(1, { shot_count: 2, caption_count: 1 }), row(2, { signed_in_video: 1 }), row(3)]);
    app(<RecordingLibrary mode="public" />);
    const card = async (n) => within((await screen.findByText(`Video ${n}`)).closest(".tm-lib-card"));
    expect((await card(1)).getByText("Signer added")).toBeInTheDocument();
    expect((await card(1)).getByText("Captions")).toBeInTheDocument();
    expect((await card(1)).queryByText(/^No /)).toBeNull();
    expect((await card(2)).getAllByText("Signed in the video").length).toBeGreaterThan(0);
    expect((await card(3)).getByText("No signer")).toBeInTheDocument();
    expect((await card(3)).getByText("No captions")).toBeInTheDocument();
    expect(screen.getByText("TalkMotion has not checked the signing in these videos.")).toBeInTheDocument();
  });

  it("only videos with a signer, with captions, with both; how many is said; and back to all", async () => {
    listed([row(1, { shot_count: 2 }), row(2, { caption_count: 1 }), row(3)]);
    app(<RecordingLibrary mode="public" />);
    await screen.findByText("Video 3");
    expect(lists()[0]).toEqual(["tok", "public", "", 0, 24]);
    expect(screen.getByRole("status")).toHaveTextContent(/^$/);
    const only = within(screen.getByRole("group", { name: "Show only videos with" }));
    fireEvent.click(only.getByRole("checkbox", { name: "With a signer" }));
    await waitFor(() => expect(screen.queryByText("Video 3")).toBeNull());
    expect(screen.getByRole("status")).toHaveTextContent("1 video");
    fireEvent.click(only.getByRole("checkbox", { name: "With captions" }));
    expect(await screen.findByText("No videos here have what you ticked.")).toBeInTheDocument();
    expect(lists().at(-1)[5]).toEqual(["signed", "captions"]);
    fireEvent.click(screen.getByRole("button", { name: "Show all videos" }));
    expect(await screen.findByText("Video 3")).toBeInTheDocument();
    expect(only.getByRole("checkbox", { name: "With a signer" })).not.toBeChecked();
  });

  it("a filter that finds nothing in my videos does not look like having none", async () => {
    listed([row(7, { visibility: "classroom" })]);
    app(<RecordingLibrary mode="personal" />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "With captions" }));
    expect(await screen.findByText("No videos here have what you ticked.")).toBeInTheDocument();
    expect(screen.queryByText("Make your first video.")).toBeNull();
    expect(screen.queryByRole("button", { name: /Make your first recording/ })).toBeNull();
  });

  it("a filter starts again at the first page", async () => {
    server.replies.listVideoRecordings = (token, scope, search, offset) => ({ ok: true, rows: [row(offset + 1, { shot_count: 1 })], total: 60 });
    app(<RecordingLibrary mode="public" />);
    await screen.findByText("Video 1");
    fireEvent.click(screen.getByTitle("2"));
    await screen.findByText("Video 25");
    fireEvent.click(screen.getByRole("checkbox", { name: "With a signer" }));
    await screen.findByText("Video 1");
    expect(lists().at(-1)).toEqual(["tok", "public", "", 0, 24, ["signed"]]);
  });

  it.each([["without the flag", false], ["with an older server", true]])("%s the lists are as before", async (_, flag) => {
    if (flag) server.functions.delete("setVideoRecordingVisibility");
    listed([row(7, flag ? {} : { visibility: "private" }), row(3)]);
    app(<RecordingLibrary mode="personal" />, { flag });
    await screen.findByText("Video 7");
    expect(screen.getAllByRole("switch", { name: "Who can watch" })).toHaveLength(2);
    expect(screen.getAllByText("Private").length).toBeGreaterThan(0);
    expect(screen.queryByText("Only me")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText(/has not checked/)).toBeNull();
    expect(screen.queryByText("No captions")).toBeNull();
  });

  it("adding videos to a course: says which one the class would not see", async () => {
    listed([row(7, { visibility: "private" }), row(8, { visibility: "link" })]);
    app(<AddVideosModal open course={{ id: 1, name: "Signs", lessons: [] }} onClose={() => {}} />);
    await screen.findByText("Video 8");
    const warnings = screen.getAllByText("Only you can watch it: the class will not see it");
    expect(warnings).toHaveLength(1);
    expect(warnings[0].closest("label")).toHaveTextContent("Video 7");
  });
});

describe("a video's page says what it has", () => {
  it("no signer and no captions", async () => {
    video = { access: "public" };
    viewer();
    await screen.findByTestId("player");
    expect(screen.getByText("No signer")).toBeInTheDocument();
    expect(screen.getByText("No captions")).toBeInTheDocument();
    expect(screen.queryByText(/has not checked/)).toBeNull();
  });

  it.each([
    ["a signer beside it", { shots: [{ id: 1, status: "complete", video_url: "https://v/1.mp4", original_video_start: 0, original_video_end: 5 }] }],
    ["signing in the video itself", { signedInVideo: true }],
  ])("%s: not checked by TalkMotion", async (_, extra) => {
    video = { access: "public", ...extra };
    viewer();
    await screen.findByTestId("player");
    expect(screen.getByText("TalkMotion has not checked the signing in this video.")).toBeInTheDocument();
    expect(screen.queryByText("No signer")).toBeNull();
  });

  it("signing that is still being prepared is not called missing", async () => {
    video = { access: "public", shots: [{ id: 1, status: "processing", original_video_start: 0, original_video_end: 5 }] };
    viewer();
    await screen.findByTestId("player");
    expect(screen.queryByText("No signer")).toBeNull();
    await act(async () => {});
  });
});
