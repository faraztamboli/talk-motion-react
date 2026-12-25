/**
 * The sign tray's own refusal (Deaf-first WP12, TM-INV-001; R57-T1). In a situation where
 * nothing is spoken by itself the switch is disabled. This test takes the disabling away, as a
 * broken or changed switch component would, and checks that turning it on still does nothing:
 * the person's own setting is not written and nothing is spoken by itself.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../../test/renderWithProviders";
import { resetPreferencesForTests } from "../preferences/store";
import SignDraftTray from "./SignDraftTray";

const recognizer = vi.hoisted(() => ({ props: null }));
vi.mock("antd", async (importOriginal) => {
  const antd = await importOriginal();
  // A switch that does not honour `disabled`.
  const Switch = ({ checked, onChange }) => (
    <button role="switch" aria-checked={checked ? "true" : "false"} onClick={() => onChange(!checked)}>
      switch
    </button>
  );
  return { ...antd, Switch };
});
vi.mock("./useSignRecognizer", () => ({
  default: (props) => {
    recognizer.props = props;
    const fn = () => {};
    return {
      onFrame: fn, words: [], pendingCount: 0, lastMiss: null, error: null, signing: false, sending: false,
      send: fn, clear: fn, reset: fn, undo: fn, remove: fn, choose: fn, confirm: fn, dismissError: fn,
      recognitionMode: "server", fullFace: false,
    };
  },
}));
vi.mock("../landmarks/useLandmarker", () => ({
  default: () => ({ isActive: false, status: "idle", start: vi.fn(), stop: vi.fn() }),
}));
vi.mock("./fingerspell/useFingerspellRecognizer", () => ({ default: () => ({}) }));
vi.mock("./fingerspell/useSignModels", () => ({ default: () => [], fingerspellingModel: () => null }));
vi.mock("../landmarks/LandmarkerView", () => ({ default: () => null }));
vi.mock("../models/ModelPicker", () => ({ default: () => <span>model picker</span> }));

const clearSign = () =>
  act(() =>
    recognizer.props.onSentence("water please", ["water", "please"], { modelVersion: "legacy:7", confidence: 0.95, minConfidence: 0.9, draftId: "d1" })
  );

describe("the sign tray where nothing is spoken by itself", () => {
  beforeEach(() => {
    localStorage.clear();
    resetPreferencesForTests();
    recognizer.props = null;
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it("a switch that can be pressed all the same turns nothing on and writes nothing", () => {
    const onSpeak = vi.fn();
    renderWithProviders(<SignDraftTray onSpeak={onSpeak} onEdit={() => {}} onReject={() => {}} onClose={() => {}} noAutoSpeak="Health care" />, {
      flags: { sign_input: true },
    });
    const toggle = screen.getByRole("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
    expect(localStorage.getItem("tm_conv_sign_autospeak")).toBeNull();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    clearSign();
    for (let i = 0; i < 10; i++) act(() => vi.advanceTimersByTime(1000));
    expect(onSpeak).not.toHaveBeenCalled();
  });

  it("the same switch works where the person's own setting decides", () => {
    renderWithProviders(<SignDraftTray onSpeak={() => {}} onEdit={() => {}} onReject={() => {}} onClose={() => {}} />, { flags: { sign_input: true } });
    fireEvent.click(screen.getByRole("switch"));
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem("tm_conv_sign_autospeak")).toBe("1");
  });
});