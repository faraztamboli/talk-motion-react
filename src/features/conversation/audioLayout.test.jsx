/**
 * The audio bar and unclear captions on a phone (W-4 with audio_intent; the reviewer measured the
 * newest caption at the typing box at 0/4 lines at 320 x 568 with the bar of #85).
 * On phones the bar is one status line and one row of buttons: the way of listening is named in
 * the status line and chosen under "More". "Heard" sits on the speaker's line. What a person can
 * read is measured in a browser: AUDIO_INTENT=1 node e2e/layout/caption-checks.mjs (phone
 * emulation, simulated keyboard; awaiting real-device verification).
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AudioBar } from "./components/ListeningControls";
import CaptionStream from "./components/CaptionStream";
import { COMPACT_QUERY } from "./useCompactLayout";

function withScreen(phone) {
  const original = window.matchMedia;
  window.matchMedia = (query) => ({
    matches: phone && query === COMPACT_QUERY,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  });
  return () => {
    window.matchMedia = original;
  };
}

const bar = (extra = {}) => (
  <AudioBar
    mic={{ state: "listening", reason: null }}
    hardware={{ hardwareOn: true, recogniser: "browser" }}
    canListen
    mode="turns"
    onMode={vi.fn()}
    signAvailable={false}
    onListen={vi.fn()}
    onPause={vi.fn()}
    onListenAnyway={vi.fn()}
    {...extra}
  />
);

describe("the audio bar on a phone (W-4)", () => {
  let restore = () => {};
  afterEach(() => restore());

  it("names the way of listening in the status line; choosing it is under More", () => {
    restore = withScreen(true);
    const onMode = vi.fn();
    render(bar({ onMode }));
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("Turn by turn");
    expect(screen.queryByRole("radio", { name: "Always" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("radio", { name: "Always" }));
    expect(onMode).toHaveBeenCalledWith("together");
    expect(screen.getByRole("group", { name: "How this device listens" })).toBeInTheDocument();
  });

  it("wider screens keep the three ways one tap away in the bar", () => {
    restore = withScreen(false);
    render(bar());
    expect(screen.getByRole("radio", { name: "Turn by turn" })).toBeChecked();
    expect(screen.getAllByRole("status")[0]).not.toHaveTextContent("· Turn by turn");
  });
});

describe("an unclear caption", () => {
  it("shows Heard on the speaker's line, before the words", () => {
    const { container } = render(
      <CaptionStream
        utterances={[{ id: 1, participant_id: "pat", source: "speech", text: "Your table is ready.", acceptance: { outcome: "uncertain", reasons: ["low_confidence"] } }]}
        partials={{}}
        participants={{ pat: { displayName: "Pat" } }}
        meId="me"
        review={{ enabled: true, decisions: {}, onCorrect: vi.fn(), onUndo: vi.fn(), onSign: vi.fn(), onAskAgain: vi.fn(), onDismiss: vi.fn() }}
      />
    );
    const speaker = container.querySelector(".conv-speaker");
    expect(speaker).toHaveTextContent("Pat");
    expect(speaker.querySelector(".tm-heard-tag")).toHaveTextContent("Heard");
  });
});
