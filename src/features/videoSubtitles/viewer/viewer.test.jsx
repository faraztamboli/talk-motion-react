import "../testI18n";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const yt = vi.hoisted(() => ({ instances: [], time: 0, rate: 1 }));
vi.mock("../YouTubePlayerController", () => {
  class FakeController {
    constructor(container, options) {
      this.options = options;
      yt.instances.push(this);
    }
    load() {
      return Promise.resolve("vid");
    }
    getCurrentTime() {
      return yt.time;
    }
    getPlaybackRate() {
      return yt.rate;
    }
    seekTo(s) {
      yt.time = s;
    }
    destroy() {
      this.destroyed = true;
    }
  }
  return { YouTubePlayerController: FakeController, YT_STATE: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } };
});

const details = vi.hoisted(() => ({
  result: null,
  setPrivacy: null,
  setSignedInVideo: null,
  more: { data: { rows: [], total: 0 } },
  avatar: { data: undefined },
  avatarSupported: false,
  avatarArgs: null,
}));
vi.mock("../recordingsApi", () => ({
  serverSupportsAvatarTrack: () => details.avatarSupported,
  useGetAvatarTrackQuery: (args, opts) => {
    details.avatarArgs = { args, opts };
    return opts?.skip ? { data: undefined } : details.avatar;
  },
  useGetRecordingDetailsQuery: () => details.result,
  useListRecordingsQuery: () => details.more,
  useSetRecordingPrivacyMutation: () => [details.setPrivacy, { isLoading: false }],
  useSetRecordingSignedInVideoMutation: () => [details.setSignedInVideo, { isLoading: false }],
}));

// The 3D avatar needs WebGL; the player's choices are what is tested here.
vi.mock("./AvatarOverlay", () => ({ default: () => <div data-testid="avatar-overlay" /> }));

import useSignerSync from "./useSignerSync";
import SubtitledVideoPlayer from "./SubtitledVideoPlayer";
import RecordingViewer from "./RecordingViewer";
import { getPreferences, resetPreferencesForTests, setPreference, setPreferencesEnabled } from "../../preferences/store";

// The player reads the `preferences` flag from the store (WP3). Off unless a test turns it on.
const flagValues = {};
function render(ui, options) {
  const store = configureStore({ reducer: { flags: () => ({ values: { ...flagValues } }) } });
  return rtlRender(ui, { wrapper: ({ children }) => <Provider store={store}>{children}</Provider>, ...options });
}

const SHOTS = [
  { id: "1", startTime: 0, endTime: 10, videoUrl: "https://v/1.mp4" },
  { id: "2", startTime: 20, endTime: 30, videoUrl: "https://v/2.mp4" },
];

function fakeVideo(v = document.createElement("video")) {
  let paused = true;
  let current = 0;
  Object.defineProperty(v, "paused", { get: () => paused });
  Object.defineProperty(v, "readyState", { get: () => 4, configurable: true });
  Object.defineProperty(v, "currentTime", { get: () => current, set: (x) => { current = x; } });
  v.play = vi.fn(() => {
    paused = false;
    return Promise.resolve();
  });
  v.pause = vi.fn(() => {
    paused = true;
  });
  v.load = vi.fn(() => v.dispatchEvent(new Event("loadedmetadata")));
  return v;
}

beforeEach(() => {
  yt.instances = [];
  yt.time = 0;
  yt.rate = 1;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

async function setup(shots = SHOTS) {
  const hook = { result: { current: null } };
  function Harness() {
    const api = useSignerSync({ videoId: "dQw4w9WgXcQ", shots });
    hook.result.current = api;
    return (
      <div>
        <div ref={api.containerRef} />
        <video ref={api.signerRef} />
        <video ref={api.prefetchRef} />
      </div>
    );
  }
  render(<Harness />);
  await act(async () => {});
  const signer = fakeVideo(hook.result.current.signerRef.current);
  return { hook, signer };
}

describe("useSignerSync", () => {
  it("plays the right segment when YouTube plays and pauses it when YouTube pauses", async () => {
    const { hook, signer } = await setup();
    // The player effect needs the container on first run; trigger it via a videoId-only remount.
    const controller = yt.instances.at(-1) || null;
    expect(controller).not.toBeNull();
    yt.time = 3;
    await act(async () => {
      controller.options.onStateChange({ data: 1 });
    });
    expect(signer.src).toBe("https://v/1.mp4");
    expect(signer.currentTime).toBe(3);
    expect(signer.play).toHaveBeenCalled();
    expect(hook.result.current.activeShotId).toBe("1");

    await act(async () => {
      controller.options.onStateChange({ data: 2 });
    });
    expect(signer.pause).toHaveBeenCalled();

    // resume inside the same segment: the signer plays again (the old freeze)
    signer.play.mockClear();
    yt.time = 4;
    await act(async () => {
      controller.options.onStateChange({ data: 1 });
    });
    expect(signer.play).toHaveBeenCalled();
  });

  it("switches segments by id, corrects only real drift, and goes quiet between segments", async () => {
    const { hook, signer } = await setup();
    const controller = yt.instances.at(-1);
    yt.time = 1;
    await act(async () => controller.options.onStateChange({ data: 1 }));
    signer.currentTime = 1.2; // within tolerance
    yt.time = 1.3;
    await act(async () => vi.advanceTimersByTime(200));
    expect(signer.currentTime).toBe(1.2);
    yt.time = 5; // signer far behind
    await act(async () => vi.advanceTimersByTime(200));
    expect(signer.currentTime).toBe(5);
    yt.time = 15; // gap
    await act(async () => vi.advanceTimersByTime(200));
    expect(hook.result.current.activeShotId).toBeNull();
    yt.time = 22;
    await act(async () => vi.advanceTimersByTime(200));
    expect(signer.src).toBe("https://v/2.mp4");
    expect(signer.currentTime).toBe(2);
  });

  it("asks for a tap when the browser refuses to play", async () => {
    const { hook, signer } = await setup();
    signer.play = vi.fn(() => Promise.reject(Object.assign(new Error("no"), { name: "NotAllowedError" })));
    const controller = yt.instances.at(-1);
    yt.time = 2;
    await act(async () => controller.options.onStateChange({ data: 1 }));
    await act(async () => {});
    expect(hook.result.current.needsTap).toBe(true);
  });

  it("follows the playback rate", async () => {
    const { signer } = await setup();
    const controller = yt.instances.at(-1);
    await act(async () => controller.options.onPlaybackRateChange({ data: 1.5 }));
    expect(signer.playbackRate).toBe(1.5);
  });
});

describe("SubtitledVideoPlayer", () => {
  it("shows captions, lets the viewer hide them and the signer, and remembers it", async () => {
    vi.useRealTimers();
    const captions = [{ id: "1", language: "en", label: "English", cues: [{ id: "a", startMs: 0, endMs: 60000, text: "Hello there" }] }];
    render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={SHOTS} captions={captions} />);
    expect(screen.getByText("Hello there")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /captions on/i }));
    expect(screen.queryByText("Hello there")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /signer/i, pressed: true }));
    expect(JSON.parse(localStorage.getItem("tm_signer_layout"))).toMatchObject({ visible: false, captions: false });
  });

  it("says when there is no signing yet", () => {
    vi.useRealTimers();
    render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={[]} captions={[]} />);
    expect(screen.getByText(/no signing in this recording yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /signer/i })).not.toBeInTheDocument();
  });

  it("puts the signer side by side with the video, and remembers it", () => {
    vi.useRealTimers();
    localStorage.removeItem("tm_signer_layout");
    const { container } = render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={SHOTS} captions={[]} />);
    expect(container.querySelector(".tm-viewer.is-side")).toBeNull();
    fireEvent.click(screen.getByText(/side by side/i));
    expect(container.querySelector(".tm-viewer.is-side")).not.toBeNull();
    expect(container.querySelector(".tm-viewer-signer.is-side-slot")).not.toBeNull();
    expect(screen.queryByRole("combobox", { name: /signer size/i })).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("tm_signer_layout"))).toMatchObject({ mode: "side" });
    fireEvent.click(screen.getByText(/picture in picture/i));
    expect(container.querySelector(".tm-viewer.is-side")).toBeNull();
  });

  it("says signing is being prepared instead of 'no signing'", () => {
    vi.useRealTimers();
    render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={[]} captions={[]} preparing={1} />);
    expect(screen.getByText(/being prepared/i)).toBeInTheDocument();
    expect(screen.queryByText(/no signing in this recording yet/i)).not.toBeInTheDocument();
  });

  it("explains a recording without a YouTube video", () => {
    vi.useRealTimers();
    render(<SubtitledVideoPlayer videoId={null} shots={[]} captions={[]} />);
    expect(screen.getByText(/no youtube video/i)).toBeInTheDocument();
  });

  it("moves captions along with the video when there is no signer", async () => {
    const captions = [{ id: "1", language: "en", label: "English", cues: [{ id: "a", startMs: 5000, endMs: 9000, text: "Later on" }] }];
    render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={[]} captions={captions} />);
    await act(async () => {});
    expect(screen.queryByText("Later on")).not.toBeInTheDocument();
    yt.time = 6;
    await act(async () => {
      yt.instances.at(-1).options.onStateChange({ data: 1 });
      vi.advanceTimersByTime(400);
    });
    expect(screen.getByText("Later on")).toBeInTheDocument();
  });
});

describe("SubtitledVideoPlayer with saved preferences (WP3)", () => {
  let spy;
  beforeEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    resetPreferencesForTests();
    flagValues.preferences = true;
    setPreferencesEnabled(true);
    // jsdom has no layout: the player is 1000 x 500, the signer 200 x 100 in the bottom-right corner.
    spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
      if (this.classList.contains("tm-viewer")) return { left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500 };
      if (this.classList.contains("tm-viewer-signer")) return { left: 780, top: 380, width: 200, height: 100, right: 980, bottom: 480 };
      return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    });
  });
  afterEach(() => {
    spy.mockRestore();
    delete flagValues.preferences;
    setPreferencesEnabled(false);
    resetPreferencesForTests();
  });

  it("moves the signer with the arrow keys, and Home puts it back in its corner", () => {
    const { container } = render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={SHOTS} captions={[]} />);
    const signer = screen.getByRole("group", { name: /arrow keys/i });
    expect(signer).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(signer, { key: "ArrowLeft" });
    expect(signer.style.left).toBe("73%"); // 78% - 5%
    expect(signer.style.top).toBe("76%");
    fireEvent.keyDown(signer, { key: "ArrowUp", shiftKey: true });
    expect(signer.style.top).toBe("75%"); // Shift: 1%
    for (let i = 0; i < 30; i += 1) fireEvent.keyDown(signer, { key: "ArrowRight" });
    expect(signer.style.left).toBe("80%"); // never past the edge (100% - 20% wide)
    expect(JSON.parse(localStorage.getItem("tm_signer_pos"))).toEqual({ x: 80, y: 75 });
    fireEvent.keyDown(signer, { key: "Home" });
    expect(signer.style.left).toBe("");
    expect(container.querySelector(".tm-viewer-signer.is-br, .tm-viewer-signer[class*=' is-']")).not.toBeNull();
  });

  it("keeps the signer window and captions in the saved preferences", () => {
    render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={SHOTS} captions={[]} />);
    fireEvent.click(screen.getByText(/side by side/i));
    expect(getPreferences().accessibility.signer_window.mode).toBe("side");
    expect(localStorage.getItem("tm_signer_layout")).toBeNull(); // the old key is left alone
    // Side by side has nothing to move: no keyboard stop.
    expect(screen.queryByRole("group", { name: /arrow keys/i })).not.toBeInTheDocument();
  });

  it("sizes and places captions from Accessibility, apart from the text size", () => {
    setPreference("accessibility.caption_size", "xl");
    setPreference("accessibility.caption_position", "top");
    setPreference("accessibility.text_size", "s");
    const { container } = render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={[]} captions={[]} />);
    const viewer = container.querySelector(".tm-viewer");
    expect(viewer).toHaveAttribute("data-caption-size", "xl");
    expect(viewer).toHaveAttribute("data-caption-position", "top");
  });

  it("leaves captions as they were when nothing has been chosen", () => {
    const { container } = render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={[]} captions={[]} />);
    const viewer = container.querySelector(".tm-viewer");
    expect(viewer).not.toHaveAttribute("data-caption-size");
    expect(viewer).not.toHaveAttribute("data-caption-position");
  });
});

describe("SubtitledVideoPlayer with the avatar", () => {
  const TRACK = {
    available: true,
    supported: true,
    cues: [{ startMs: 0, endMs: 2000, text: "Hi", gloss: ["hi"] }],
    total: 1,
    ready: 1,
    pending: 0,
    failed: 0,
  };
  beforeEach(() => {
    vi.useRealTimers();
    localStorage.removeItem("tm_signing_source");
    localStorage.removeItem("tm_avatar_keep_up");
  });

  it("offers the avatar next to the recorded signer, signer first, and remembers the choice", () => {
    const { container } = render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={SHOTS} captions={[]} avatarTrack={TRACK} />);
    expect(screen.getByText("Signing", { selector: ".tm-viewer-source-label" })).toBeInTheDocument();
    expect(screen.getByText("ASL signer")).toBeInTheDocument();
    expect(container.querySelector(".tm-viewer-signer-video")).not.toBeNull();
    expect(screen.queryByTestId("avatar-overlay")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Avatar"));
    expect(screen.getByTestId("avatar-overlay")).toBeInTheDocument();
    expect(container.querySelector(".tm-viewer-signer-video")).toBeNull();
    expect(screen.getByText(/made by computer from the captions/i)).toBeInTheDocument();
    expect(localStorage.getItem("tm_signing_source")).toBe("avatar");

    fireEvent.click(screen.getByText("Off"));
    expect(screen.queryByTestId("avatar-overlay")).not.toBeInTheDocument();
    expect(container.querySelector(".tm-viewer-signer-video")).toBeNull();
  });

  it("plays the avatar on a captions-only video, says it is computer-made, and lets the viewer turn off waiting", () => {
    render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={[]} captions={[]} avatarTrack={{ ...TRACK, pending: 2 }} />);
    expect(screen.getByTestId("avatar-overlay")).toBeInTheDocument();
    expect(screen.queryByText("ASL signer")).not.toBeInTheDocument();
    expect(screen.queryByText(/no signing in this recording yet/i)).not.toBeInTheDocument();
    expect(screen.getByText(/still preparing 2 of the captions/i)).toBeInTheDocument();
    const keepUp = screen.getByRole("checkbox", { name: /pause the video when the avatar needs to catch up/i });
    expect(keepUp).toBeChecked();
    fireEvent.click(keepUp);
    expect(localStorage.getItem("tm_avatar_keep_up")).toBe("0");
  });

  it("lets the viewer pick experimental signs, with a warning and the credit", () => {
    localStorage.setItem("tm_avatar_sign_set", "phone");
    render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={[]} captions={[]} avatarTrack={TRACK} />);
    expect(screen.getByRole("combobox", { name: /which signs the avatar uses/i })).toBeInTheDocument();
    expect(screen.getByText(/not yet checked by a Deaf signer/i)).toBeInTheDocument();
    expect(screen.getByText(/PopSign ASL v1.0 .* CC BY 4.0/i)).toBeInTheDocument();
    localStorage.removeItem("tm_avatar_sign_set");
  });

  it("uses TalkMotion signs by default, without a warning", () => {
    render(<SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={[]} captions={[]} avatarTrack={TRACK} />);
    expect(screen.getByText("TalkMotion signs")).toBeInTheDocument();
    expect(screen.queryByText(/not yet checked by a Deaf signer/i)).not.toBeInTheDocument();
  });

  it("leaves everything as before when the avatar can't sign the captions", () => {
    localStorage.setItem("tm_signing_source", "off");
    const { container } = render(
      <SubtitledVideoPlayer videoId="dQw4w9WgXcQ" shots={SHOTS} captions={[]} avatarTrack={{ ...TRACK, supported: false }} />
    );
    expect(screen.queryByText("Avatar")).not.toBeInTheDocument();
    expect(container.querySelector(".tm-viewer-signer-video")).not.toBeNull(); // a remembered "Off" can't hide it here
  });
});

describe("RecordingViewer", () => {
  const renderViewer = () =>
    render(
      <MemoryRouter initialEntries={["/video-subtitles/library/7"]}>
        <Routes>
          <Route path="/video-subtitles/library/:recordingId" element={<RecordingViewer />} />
        </Routes>
      </MemoryRouter>
    );

  const recording = (overrides = {}) => ({
    id: "7",
    title: "Storytime in ASL",
    description: "",
    videoId: "dQw4w9WgXcQ",
    isPublic: false,
    owner: "ann",
    creator: { username: "ann", fullname: "Ann A" },
    youtubeAuthor: "Library",
    ...overrides,
  });

  beforeEach(() => {
    vi.useRealTimers();
    details.setPrivacy = vi.fn(async () => ({ data: {} }));
    details.avatar = { data: undefined };
    details.avatarSupported = false;
    localStorage.removeItem("tm_signing_source");
  });

  it("the video's title is the page's one level 1 heading, and its parts are level 2", () => {
    details.result = { data: { recording: recording({ description: "A story." }), playable: [], shots: [], captions: [], canEdit: false }, isLoading: false };
    renderViewer();
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Storytime in ASL"]);
    expect(screen.getByRole("heading", { level: 2, name: "About this video" })).toBeInTheDocument();
    expect(screen.queryAllByRole("heading", { level: 3 })).toEqual([]);
  });

  it("asks for the avatar track of the English captions, and offers the avatar", () => {
    details.avatarSupported = true;
    details.avatar = {
      data: { available: true, supported: true, cues: [{ startMs: 0, endMs: 1000, text: "Hi", gloss: ["hi"] }], total: 1, ready: 1, pending: 0, failed: 0 },
    };
    details.result = {
      data: {
        recording: recording(),
        playable: [],
        shots: [],
        captions: [{ id: "1", language: "en-US", label: "English", cues: [{ id: "a", startMs: 0, endMs: 1000, text: "Hi" }] }],
        canEdit: false,
      },
      isLoading: false,
    };
    renderViewer();
    expect(details.avatarArgs.args).toEqual({ id: "7", language: "en-US" });
    expect(details.avatarArgs.opts.skip).toBe(false);
    expect(screen.getByTestId("avatar-overlay")).toBeInTheDocument();
  });

  it("doesn't ask for an avatar track without English captions", () => {
    details.avatarSupported = true;
    details.result = { data: { recording: recording(), playable: [], shots: [], captions: [], canEdit: false }, isLoading: false };
    renderViewer();
    expect(details.avatarArgs.opts.skip).toBe(true);
    expect(screen.queryByTestId("avatar-overlay")).not.toBeInTheDocument();
  });

  it("explains a recording that isn't available", () => {
    details.result = { error: { code: "not_found", message: "x" }, isLoading: false, refetch: vi.fn() };
    renderViewer();
    expect(screen.getByText(/isn't available/i)).toBeInTheDocument();
  });

  it("offers a retry when loading failed", () => {
    const refetch = vi.fn();
    details.result = { error: { code: "timeout", message: "slow" }, isLoading: false, refetch };
    renderViewer();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(refetch).toHaveBeenCalled();
  });

  it("shows owners the real privacy state and an edit button", () => {
    details.result = { data: { recording: recording({ isPublic: true }), playable: SHOTS, captions: [], canEdit: true }, isLoading: false };
    renderViewer();
    expect(screen.getByRole("heading", { name: "Storytime in ASL" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /who can watch/i })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Signed in the video" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: /edit/i })).toBeInTheDocument();
  });

  it("offers the owner a way to record signing when there is none", () => {
    details.result = { data: { recording: recording(), playable: [], shots: [], captions: [], canEdit: true }, isLoading: false };
    renderViewer();
    expect(screen.getByText(/no signing in this recording yet/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /record signing/i })).toBeInTheDocument();
  });

  it("says a video is signed in the video itself, without asking for signing", () => {
    details.result = {
      data: { recording: recording({ signedInVideo: true }), playable: [], shots: [], captions: [], canEdit: false },
      isLoading: false,
    };
    renderViewer();
    expect(screen.getByText("Signed in the video")).toBeInTheDocument();
    expect(screen.queryByText(/no signing in this recording yet/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Signed in the video" })).not.toBeInTheDocument(); // owners only
  });

  it("lets the owner mark the video as signed in the video", async () => {
    details.setSignedInVideo = vi.fn(async () => ({ data: { signedInVideo: true } }));
    details.result = { data: { recording: recording(), playable: [], shots: [], captions: [], canEdit: true }, isLoading: false };
    renderViewer();
    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: "Signed in the video" }));
    });
    expect(details.setSignedInVideo).toHaveBeenCalledWith({ id: recording().id, signedInVideo: true });
  });

  it("tells viewers when signing is still being prepared", () => {
    details.result = {
      data: { recording: recording(), playable: [], shots: [{ id: "9", startTime: 0, endTime: 52, status: "processing", videoUrl: null }], captions: [], canEdit: true },
      isLoading: false,
    };
    renderViewer();
    expect(screen.getByText(/being prepared/i)).toBeInTheDocument();
  });

  it("hides owner controls from everyone else", () => {
    details.result = { data: { recording: recording(), playable: SHOTS, captions: [], canEdit: false }, isLoading: false };
    renderViewer();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^edit$/i })).not.toBeInTheDocument();
    expect(screen.getByText("Ann A")).toBeInTheDocument();
  });

  it("shows what the video has, what it is about, and more to watch", () => {
    const more = (id, title, shots) => ({ id: String(id), title, thumbnailUrl: `https://i.ytimg.com/vi/vid${id}/hqdefault.jpg`, shotCount: shots });
    details.more = { data: { rows: [more(7, "This one", 2), more(8, "Colors", 0), more(9, "Rainbow Fish", 3)], total: 3 } };
    details.result = {
      data: {
        recording: recording({ description: "A dinosaur story told in ASL.", youtubeTitle: "Dinosaur Expedition" }),
        playable: SHOTS,
        captions: [{ id: "c", startTime: 0, endTime: 2, text: "Hi" }],
        canEdit: false,
      },
      isLoading: false,
    };
    renderViewer();
    expect(screen.getByText("ASL signer")).toBeInTheDocument();
    expect(screen.getByText("Captions")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "About this video" })).toBeInTheDocument();
    expect(screen.getByText("A dinosaur story told in ASL.")).toBeInTheDocument();
    expect(screen.getByText(/Original video: “Dinosaur Expedition” · Library/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "More videos to watch" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "This one" })).not.toBeInTheDocument(); // not the one playing
    expect(screen.getByRole("link", { name: "Rainbow Fish" })).toHaveAttribute("href", "/video-subtitles/library/9");
    details.more = { data: { rows: [], total: 0 } };
  });
});
