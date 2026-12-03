import "../testI18n";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { normalizeRecording } from "../normalizeRecording";

const api = vi.hoisted(() => ({ result: null, lastArgs: null, setPrivacy: null, del: null, byScope: null, picks: null }));
vi.mock("../recordingsApi", () => ({
  useListRecordingsQuery: (args) => {
    // The empty My videos page also lists 4 public videos to watch.
    if (args?.pageSize === 4) return api.byScope?.public || api.picks || { data: { rows: [], total: 0 } };
    api.lastArgs = args;
    return api.byScope ? api.byScope[args.scope] : api.result;
  },
  useSetRecordingPrivacyMutation: () => [api.setPrivacy],
  useDeleteRecordingMutation: () => [api.del],
}));
import RecordingLibrary from "./RecordingLibrary";

const rec = (id, extra = {}) =>
  normalizeRecording({
    id,
    title: `Recording ${id}`,
    original_video_url: "https://youtu.be/dQw4w9WgXcQ",
    create_user: "ann",
    creator_fullname: "Ann A",
    is_public: 0,
    shot_count: 3,
    caption_count: 1,
    ...extra,
  });

const renderLib = (mode) =>
  render(
    <MemoryRouter>
      <RecordingLibrary mode={mode} />
    </MemoryRouter>
  );

beforeEach(() => {
  api.setPrivacy = vi.fn(async () => ({ data: {} }));
  api.del = vi.fn(async () => ({ data: {} }));
});

describe("RecordingLibrary", () => {
  it("invites a first recording when My Videos is empty, with videos to watch", () => {
    const empty = { data: { rows: [], total: 0 }, isLoading: false, isFetching: false };
    const publicVideos = { data: { rows: [rec(7, { is_public: 1 }), rec(8, { is_public: 1 })], total: 2 }, isLoading: false, isFetching: false };
    api.byScope = { mine: empty, public: publicVideos };
    const { container } = renderLib("personal");
    expect(screen.getByRole("heading", { name: "Make your first video." })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /make your first recording/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /find videos to watch/i })).toBeInTheDocument();
    // Real videos to watch, and the picture is one of them.
    expect(screen.getByRole("heading", { name: "Videos you can watch now" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Recording 7" })).toHaveAttribute("href", "/video-subtitles/library/7");
    expect(container.querySelector('.tm-demo img[src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"]')).not.toBeNull();
    // No search box and no second "Make a video" button on an empty page.
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^make a video$/i })).not.toBeInTheDocument();
    api.byScope = null;
  });

  it("explains an empty Shared with me tab", () => {
    api.result = { data: { rows: [], total: 0 }, isLoading: false, isFetching: false };
    renderLib("personal");
    fireEvent.click(screen.getByText(/shared with me/i));
    expect(screen.getByText("Nothing shared with you yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Find a class" })).toHaveAttribute("href", "/classrooms/find");
  });


  it("gives owners privacy, edit and delete on their own recordings", async () => {
    api.result = { data: { rows: [rec(1, { is_public: 1 }), rec(2)], total: 2 }, isLoading: false, isFetching: false };
    renderLib("personal");
    const switches = screen.getAllByRole("switch");
    expect(switches[0]).toBeChecked();
    expect(switches[1]).not.toBeChecked();
    expect(screen.getAllByRole("link", { name: /edit/i })[0]).toHaveAttribute("href", "/video-subtitles/designer/1");
    fireEvent.click(switches[1]);
    fireEvent.click(await screen.findByRole("button", { name: /yes/i }));
    await waitFor(() => expect(api.setPrivacy).toHaveBeenCalledWith({ id: "2", isPublic: true }));
    fireEvent.click(screen.getAllByRole("button", { name: /delete recording/i })[0]);
    const confirm = await screen.findByRole("tooltip");
    fireEvent.click(within(confirm).getByRole("button", { name: /^delete$/i }));
    await waitFor(() => expect(api.del).toHaveBeenCalledWith("1"));
  });

  it("switches to recordings shared with me, without owner actions", () => {
    api.result = { data: { rows: [rec(5)], total: 1 }, isLoading: false, isFetching: false };
    renderLib("personal");
    fireEvent.click(screen.getByText(/shared with me/i));
    expect(api.lastArgs.scope).toBe("shared");
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.getByText("Ann A")).toBeInTheDocument();
  });

  it("shows the public library with creators, search and pages", () => {
    api.result = { data: { rows: Array.from({ length: 24 }, (_, i) => rec(i + 1)), total: 60 }, isLoading: false, isFetching: false };
    renderLib("public");
    expect(api.lastArgs.scope).toBe("public");
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.getAllByText("Ann A")).toHaveLength(24);
    expect(screen.getByRole("listitem", { name: "3" })).toBeInTheDocument(); // pagination: 60 / 24 = 3 pages
    fireEvent.click(screen.getByRole("listitem", { name: "2" }));
    expect(api.lastArgs.page).toBe(2);
    fireEvent.change(screen.getByLabelText(/search by title/i), { target: { value: "story" } });
    fireEvent.click(screen.getByRole("button", { name: /search/i }));
    expect(api.lastArgs).toMatchObject({ search: "story", page: 1 });
  });

  it("helps when a search in Find videos finds nothing", () => {
    api.byScope = null;
    api.picks = { data: { rows: [rec(7, { is_public: 1 })], total: 1 }, isLoading: false, isFetching: false };
    api.result = { data: { rows: [], total: 0 }, isLoading: false, isFetching: false };
    renderLib("public");
    fireEvent.change(screen.getByLabelText(/search by title/i), { target: { value: "zebra" } });
    fireEvent.click(screen.getByRole("button", { name: /search/i }));
    expect(screen.getByRole("heading", { name: "Nothing matches “zebra”." })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /make a video about it/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Or try one of these" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Recording 7" })).toHaveAttribute("href", "/video-subtitles/library/7");
    fireEvent.click(screen.getByRole("button", { name: "Show all videos" }));
    expect(api.lastArgs).toMatchObject({ search: "", page: 1 });
    expect(screen.getByLabelText(/search by title/i)).toHaveValue("");
    api.picks = null;
  });

  it("invites the first public video when the library is empty", () => {
    api.result = { data: { rows: [], total: 0 }, isLoading: false, isFetching: false };
    renderLib("public");
    expect(screen.getByRole("heading", { name: "No public videos yet." })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /make a video/i })).toBeInTheDocument();
  });

  it("offers the way back when a search in My videos finds nothing", () => {
    api.result = { data: { rows: [rec(1)], total: 1 }, isLoading: false, isFetching: false };
    const view = renderLib("personal");
    fireEvent.change(screen.getByLabelText(/search by title/i), { target: { value: "zebra" } });
    api.result = { data: { rows: [], total: 0 }, isLoading: false, isFetching: false }; // what the search returns
    fireEvent.click(screen.getByRole("button", { name: /search/i }));
    expect(screen.getByRole("heading", { name: "Nothing matches “zebra”." })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /make a video about it/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all my videos" }));
    expect(api.lastArgs).toMatchObject({ scope: "mine", search: "" });
    view.unmount();
  });

  it("falls back to a placeholder when a thumbnail fails, and never crashes on odd rows", () => {
    api.result = { data: { rows: [rec(9, { original_video_url: "not a youtube url" })], total: 1 }, isLoading: false, isFetching: false };
    const { container } = renderLib("public");
    expect(container.querySelector(".tm-lib-thumb .tm-thumb__icon")).toBeInTheDocument();
  });

  it("explains Find videos in a picture and badges videos that have a signer", () => {
    api.result = { data: { rows: [rec(1, { shot_count: 2 }), rec(2, { shot_count: 0 })], total: 2 }, isLoading: false, isFetching: false };
    const { container } = renderLib("public");
    expect(screen.getByRole("heading", { level: 1, name: /Watch and learn, in sign/ })).toBeInTheDocument();
    expect(container.querySelector('.tm-demo img[src="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"]')).not.toBeNull();
    expect(screen.getAllByText("Has an ASL signer")).toHaveLength(1); // only the video with a take
    expect(screen.queryByText(/segments?/)).not.toBeInTheDocument(); // no jargon
    expect(screen.queryByText("Needs a signer")).not.toBeInTheDocument(); // that's for owners
  });

  it("badges videos signed in the video itself, and tells their owners so", () => {
    api.result = { data: { rows: [rec(1, { shot_count: 0, signed_in_video: 1 })], total: 1 }, isLoading: false, isFetching: false };
    renderLib("personal");
    expect(screen.getByText("Signed in the video", { selector: ".ant-tag" })).toBeInTheDocument();
    expect(screen.queryByText("Needs a signer")).not.toBeInTheDocument();
    expect(screen.queryByText("Signer added")).not.toBeInTheDocument();
    expect(screen.getByText("Signed in the video", { selector: ".tm-visually-hidden" })).toBeInTheDocument();
  });

  it("tells owners which of their videos still need a signer", () => {
    api.result = { data: { rows: [rec(1, { shot_count: 2 }), rec(2, { shot_count: 0 })], total: 2 }, isLoading: false, isFetching: false };
    renderLib("personal");
    expect(screen.getByText("Signer added")).toBeInTheDocument();
    expect(screen.getByText("Needs a signer")).toBeInTheDocument();
    expect(screen.getAllByText("Captions")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /Make a video/ })).toHaveAttribute("href", "/video-subtitles/designer");
  });

  it("shows load errors with a retry", () => {
    const refetch = vi.fn();
    api.result = { error: { code: "disconnected", message: "x" }, isLoading: false, isFetching: false, refetch };
    renderLib("public");
    expect(screen.getByText(/couldn't be loaded/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(refetch).toHaveBeenCalled();
  });
});
