import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import "../videoSubtitles/testI18n";

const server = vi.hoisted(() => ({ replies: {}, calls: [], ready: true }));
vi.mock("../../api/rpc", async () => {
  const actual = await vi.importActual("../../api/rpc");
  return {
    ...actual,
    sessionToken: () => "tok",
    hasRpc: () => server.ready,
    rpc: vi.fn(async (name, args) => {
      server.calls.push({ name, args });
      const reply = server.replies[name];
      return typeof reply === "function" ? reply(args) : reply;
    }),
  };
});
vi.mock("../translator/avatar/signSets", async () => {
  const actual = await vi.importActual("../translator/avatar/signSets");
  return { ...actual, loadSetIndex: async (id) => new Set(id === "phone" ? ["water_cycle", "planet"] : ["planet"]) };
});
// The camera and the 3D avatar need a browser; the board's choices are what is tested here.
vi.mock("../landmarks/useLandmarker", () => ({
  default: () => ({ status: "idle", start: vi.fn(), stop: vi.fn(), devices: [], selectDevice: vi.fn() }),
}));
vi.mock("./BoardAvatar", () => ({ default: () => <div data-testid="board-avatar" /> }));
vi.mock("../models/SampleReplay", () => ({ default: () => <div data-testid="replay" /> }));
const tracked = vi.hoisted(() => ({ calls: [] }));
vi.mock("./videoTake", async () => {
  const actual = await vi.importActual("./videoTake");
  return {
    ...actual,
    takeFromVideo: vi.fn(async (video, start, end) => {
      tracked.calls.push([start, end]);
      const pt = { x: 0.5, y: 0.5, z: 0 };
      return Array.from({ length: 12 }, (_, i) => ({ t: 1000 + i * 40, data: { rightHandLandmarks: Array(21).fill(pt) } }));
    }),
  };
});

import { classicApi } from "../../app/classicApi";
import SignBoardPage from "./SignBoardPage";
import useSignBoardRole from "./useSignBoardRole";
import {
  excerpt,
  filterRows,
  formatSpelling,
  initials,
  nextToRecord,
  rowTab,
  tabCounts,
  takeToAvatarItem,
  toRecordedLayout,
} from "./boardLogic";
import { buildSidebarItems } from "../../data/sidebarNav";
import { noAuthLayoutPages } from "../../config/layoutConfig";

const row = (key, extra = {}) => ({
  key,
  label: key.replace(/_/g, " "),
  words: key.split("_"),
  kind: key.includes("_") ? "phrase" : "word",
  letters: key.replace(/_/g, "").length,
  uses: 10,
  videos: 2,
  seconds: 20,
  examples: [{ recording_id: 7, title: "Worms", text: `We talk about ${key.replace(/_/g, " ")}s today.` }],
  status: "todo",
  by: null,
  detail: null,
  mine: false,
  can_undo: false,
  rank: 1,
  ...extra,
});

describe("board helpers", () => {
  it("says how long spelling takes in plain words", () => {
    expect(formatSpelling(45.4)).toBe("45 s");
    expect(formatSpelling(96)).toBe("1 min 36 s");
    expect(formatSpelling(120)).toBe("2 min");
    expect(formatSpelling(7500)).toBe("2 h 5 min");
  });

  it("finds where a word is said, even in another form, and cuts around it", () => {
    const long = `${"Intro words here. ".repeat(10)}Earthworms live in soil and eat leaves.${" More words follow.".repeat(10)}`;
    const e = excerpt(long, ["earthworm"], 30);
    expect(e.match).toBe("Earthworms");
    expect(e.before.startsWith("…")).toBe(true);
    expect(e.after.endsWith("…")).toBe(true);
    expect(excerpt("The Solar System is big", ["solar", "system"]).match).toBe("Solar System");
    expect(excerpt("Nothing here", ["planet"])).toEqual({ before: "Nothing here", match: "", after: "" });
  });

  it("sorts rows into tabs and counts them", () => {
    const rows = [row("a1"), row("b1", { status: "claimed", mine: true }), row("c1", { status: "claimed" }), row("d1", { status: "done" }), row("e1", { status: "skipped" })];
    expect(rows.map(rowTab)).toEqual(["todo", "mine", "todo", "done", "skipped"]);
    expect(tabCounts(rows)).toEqual({ todo: 3, mine: 1, done: 1, skipped: 1 });
    expect(filterRows(rows, "todo").map((r) => r.key)).toEqual(["a1", "b1", "c1"]);
    expect(filterRows(rows, "todo", " B1 ").map((r) => r.key)).toEqual(["b1"]);
    expect(nextToRecord(rows, "a1").key).toBe("b1");
    expect(nextToRecord([row("x"), row("y", { status: "claimed" })], "x")).toBeNull();
    expect(initials("Neelofar Tamboli")).toBe("NT");
  });

  it("turns a take into the avatar item the server will serve", () => {
    const pt = { x: 0.5, y: 0.25, z: 0.1, visibility: 1 };
    const take = [0, 50, 100].map((t) => ({ t, data: { rightHandLandmarks: Array(21).fill(pt), poseLandmarks: Array(33).fill(pt) } }));
    const item = takeToAvatarItem(take, "planet");
    expect(item).toMatchObject({ label: "planet", fps: 20, mirrored: true, fingerspelled: false });
    expect(item.frames[0].rh[0]).toEqual([0.5, 0.25, 0.1]);
    expect(item.frames[0].lh[0]).toEqual([0, 0, 0]);
    expect(item.frames[0].pose).toHaveLength(33);
  });

  it("puts takes from any picture shape into the avatar's 4:3 layout", () => {
    const take = [{ t: 0, data: { rightHandLandmarks: [{ x: 0.75, y: 0.4, z: 0.1 }, null], poseLandmarks: [{ x: 0.5, y: 0.2, z: 0 }] } }];
    const wide = toRecordedLayout(take, 16 / 9);
    expect(wide[0].data.rightHandLandmarks[0].x).toBeCloseTo(0.5 + 0.25 * (16 / 9) / (4 / 3), 6);
    expect(wide[0].data.rightHandLandmarks[0].y).toBe(0.4);
    expect(wide[0].data.rightHandLandmarks[0].z).toBeCloseTo(0.1 * (16 / 9) / (4 / 3), 6);
    expect(wide[0].data.rightHandLandmarks[1]).toBeNull();
    expect(wide[0].data.poseLandmarks[0].x).toBe(0.5);
    expect(toRecordedLayout(take, 4 / 3)).toBe(take);
    expect(toRecordedLayout(take, null)).toBe(take);
  });

  it("shows the board in the menu only for its members, on a page with the app layout", () => {
    const labels = (flags) => JSON.stringify(buildSidebarItems(flags));
    expect(labels({})).not.toContain("/signs-to-record");
    expect(labels({ sign_board: true })).toContain("/signs-to-record");
    expect(noAuthLayoutPages).toContain("signs-to-record");
  });
});

function renderPage() {
  const store = configureStore({
    reducer: { [classicApi.reducerPath]: classicApi.reducer },
    middleware: (gdm) => gdm({ serializableCheck: false, immutableCheck: false }).concat(classicApi.middleware),
  });
  return render(
    <Provider store={store}>
      <MemoryRouter>
        <SignBoardPage />
      </MemoryRouter>
    </Provider>
  );
}

const BOARD = (role = "expert", rows = null) => ({
  ok: true,
  me: { username: "neelo", role },
  rows: rows || [
    row("planet", { rank: 1, seconds: 69.7, uses: 43, videos: 3 }),
    row("water_cycle", { rank: 2, seconds: 30, clips: 2 }),
    row("soil", { rank: 3, status: "claimed", by: "pat", seconds: 12 }),
    row("earthworm", { rank: 4, status: "done", by: "pat", detail: "approved:phone", seconds: 40 }),
    row("squeaks", { rank: 5, status: "skipped", by: "neelo", detail: "A name (person, place, show)", mine: true, can_undo: true }),
  ],
  summary: { videos: 15, words: 7540, signed_share: 0.506, spelling_seconds: 5280.7, done: 1, saved_seconds: 40, to_do: 3 },
  people: { pat: { name: "Pat Signer", photo: null }, neelo: { name: "Neelofar T", photo: null } },
});

beforeEach(() => {
  server.replies = { getSignBoard: BOARD() };
  server.calls = [];
  server.ready = true;
});

describe("the menu entry", () => {
  const storeWith = (isLoggedIn) =>
    configureStore({
      reducer: { [classicApi.reducerPath]: classicApi.reducer, login: () => ({ isLoggedIn }) },
      middleware: (gdm) => gdm({ serializableCheck: false, immutableCheck: false }).concat(classicApi.middleware),
    });
  const hook = (store) => renderHook(() => useSignBoardRole(), { wrapper: ({ children }) => <Provider store={store}>{children}</Provider> });

  it("asks nothing while signed out", async () => {
    const { result } = hook(storeWith(false));
    await act(async () => {});
    expect(result.current).toBeNull();
    expect(server.calls).toEqual([]);
  });

  it("asks again when the server wasn't connected yet, instead of deciding 'not a member'", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      server.ready = false;
      server.replies.getSignBoardAccess = { ok: true, role: "expert" };
      const { result } = hook(storeWith(true));
      await act(async () => {});
      expect(result.current).toBeNull();
      server.ready = true;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(16000);
      });
      await waitFor(() => expect(result.current).toBe("expert"));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Signs to record", () => {
  it("takes a sign from one of our signed videos: mark the part, check it, save it", async () => {
    tracked.calls = [];
    server.replies.claimBoardSign = { ok: true };
    server.replies.saveBoardSign = { ok: true, key: "water_cycle" };
    server.replies.findBoardSignClips = {
      ok: true,
      clips: [
        { recording_id: 9, title: "Rain", shot_id: 4, video_url: "https://video.example/4.mp4", content_type: "video/mp4", text: "The water cycle goes round.", start: 2, end: 6.5 },
        { recording_id: 12, title: "Clouds", shot_id: 7, video_url: "https://video.example/7.mp4", content_type: "video/mp4", text: "A water cycle again", start: 0, end: 4 },
      ],
    };
    renderPage();
    await screen.findByText("planet");
    expect(screen.getByText("Signed in our videos")).toBeInTheDocument();
    const cycle = screen.getByText("water cycle").closest(".tm-board-row");
    fireEvent.click(within(cycle).getByRole("button", { name: /take it from a video \(2\)/i }));
    expect(await screen.findByText("Where it's said (2)")).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(document.querySelector(".tm-board-clips video").getAttribute("crossorigin")).toBe("anonymous");
    expect(screen.getByText(/your part: 0:02.0 to 0:06.5 \(4.5 s\)/)).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("option")[1]);
    expect(await screen.findByText(/your part: 0:00.0 to 0:04.0/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /use this part/i }));
    expect(await screen.findByText("The signer's hands, as tracked", { selector: "span" })).toBeInTheDocument();
    expect(tracked.calls).toEqual([[0, 4]]);
    fireEvent.click(screen.getByRole("button", { name: /save this sign/i }));
    expect(await screen.findByText("Added. Thank you!")).toBeInTheDocument();
    const saved = server.calls.find((c) => c.name === "saveBoardSign").args;
    expect(saved[1]).toBe("water_cycle");
    expect(saved[2]).toHaveLength(12);
    expect(saved[3]).toBe(12);
  }, 20000);

  it("shows the progress and the words, most spelling first, with how each is used", async () => {
    const { container } = renderPage();
    expect(await screen.findByText("planet")).toBeInTheDocument();
    expect(screen.getByText("51%")).toBeInTheDocument();
    expect(screen.getByText("1 h 28 min")).toBeInTheDocument();
    expect(screen.getByText(/Spelled 43 times in 3 videos: about 1 min 10 s of spelling/)).toBeInTheDocument();
    const words = [...container.querySelectorAll(".tm-board-row-word")].map((n) => n.textContent);
    expect(words).toEqual(["planet", "water cycle", "soil"]); // the to-do tab: done and skipped are elsewhere
    expect(container.querySelector(".tm-board-example mark").textContent).toBe("planets");
    expect(screen.getByText("Phrase")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText("Ready-made version to check")).toHaveLength(2));
    expect(screen.getByText("Pat Signer is recording this")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /people/i })).not.toBeInTheDocument();
  });

  it("claims a word when the expert presses Record, and says who has it if someone was quicker", async () => {
    server.replies.claimBoardSign = ([, key]) => (key === "planet" ? { ok: false, code: "taken", by: "pat", error: "taken" } : { ok: true });
    renderPage();
    await screen.findByText("planet");
    const planet = screen.getByText("planet").closest(".tm-board-row");
    fireEvent.click(within(planet).getByRole("button", { name: /record/i }));
    expect(await screen.findByText("Pat Signer is already recording “planet”. Pick another word.")).toBeInTheDocument();

    const cycle = screen.getByText("water cycle").closest(".tm-board-row");
    fireEvent.click(within(cycle).getByRole("button", { name: /record/i }));
    await waitFor(() => expect(server.calls.filter((c) => c.name === "claimBoardSign").map((c) => c.args[1])).toEqual(["planet", "water_cycle"]));
    expect(await screen.findByText("Turn on your camera to record")).toBeInTheDocument();
    expect(screen.getByText("Get ready")).toBeInTheDocument();
  });

  it("keeps a word spelled with a reason, and lists it under Kept spelled", async () => {
    server.replies.skipBoardSign = { ok: true };
    renderPage();
    await screen.findByText("planet", {}, { timeout: 5000 });
    const planet = screen.getByText("planet").closest(".tm-board-row");
    fireEvent.click(within(planet).getByRole("button", { name: /keep spelled/i }));
    fireEvent.click(await screen.findByRole("button", { name: "It's a name" }, { timeout: 5000 }));
    await waitFor(() => expect(server.calls.find((c) => c.name === "skipBoardSign")?.args).toEqual(["tok", "planet", "A name (person, place, show)"]), { timeout: 5000 });

    fireEvent.click(screen.getByText(/Kept spelled \(1\)/));
    expect(await screen.findByText("Neelofar T kept it spelled: A name (person, place, show)", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /put back on the list/i })).toBeInTheDocument();
  }, 20000);

  it("shows what was added and by whom", async () => {
    renderPage();
    await screen.findByText("planet");
    fireEvent.click(screen.getByText(/Added \(1\)/));
    expect(await screen.findByText("Pat Signer chose the phone recording version")).toBeInTheDocument();
    expect(screen.getByText(/Saves 40 s of spelling/)).toBeInTheDocument();
  });

  it("finds a word", async () => {
    const { container } = renderPage();
    await screen.findByText("planet");
    fireEvent.change(screen.getByPlaceholderText("Find a word"), { target: { value: "cyc" } });
    expect([...container.querySelectorAll(".tm-board-row-word")].map((n) => n.textContent)).toEqual(["water cycle"]);
  });

  it("lets admins manage people", async () => {
    server.replies.getSignBoard = BOARD("admin");
    server.replies.listBoardMembers = { ok: true, members: [{ username: "neelo", role: "admin", name: "Neelofar T" }] };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /people/i }));
    expect(await screen.findByText("Who can record signs")).toBeInTheDocument();
    expect(await screen.findByText("Neelofar T")).toBeInTheDocument();
  });

  it("tells someone who isn't an expert how to join", async () => {
    server.replies.getSignBoard = { ok: false, code: "not_allowed", error: "no" };
    renderPage();
    expect(await screen.findByText("This page is for TalkMotion's sign experts")).toBeInTheDocument();
    expect(screen.getByText(/Ask a TalkMotion admin to add you/)).toBeInTheDocument();
  });
});

