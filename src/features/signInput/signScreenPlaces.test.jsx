/**
 * Around the signing panels (Deaf-first WP16, flag sign_screen): the draft in Conversation Mode
 * says when a sign is missing from it, and the Translate page never says such a sentence by itself
 * and folds the choice of a model away.
 */
import "../videoSubtitles/testI18n";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, screen } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import SignDraftTray from "./SignDraftTray";
import TranslatorPage from "../translator/TranslatorPage";

const seen = vi.hoisted(() => ({ tray: null, page: null, offer: null }));
vi.mock("./SignWordsPanel", () => ({
  default: (props) => {
    seen.tray = props;
    return null;
  },
}));
vi.mock("../translator/SignToSpeechPanel", () => ({
  default: (props) => {
    seen.page = props;
    return null;
  },
}));
vi.mock("../translator/SpeechToSignPanel", () => ({ default: () => null }));
vi.mock("../../hooks/useConfirmToSpeak", () => ({ default: () => ({ draft: null, offer: seen.offer, speak: () => {}, dismiss: () => {} }) }));
vi.mock("./fingerspell/useSignModels", () => ({ default: () => [], fingerspellingModel: () => null }));
vi.mock("../models/ModelPicker", () => ({ default: () => <span>model picker</span> }));

const LEFT_OUT = "A sign that was not recognised is left out here";
const page = (signScreen) =>
  renderWithProviders(<TranslatorPage />, {
    route: "/converter",
    preloadedState: { flags: flagsState({ sign_screen: signScreen, legacy_models_visible: true }) },
  });

beforeEach(() => {
  localStorage.clear();
  seen.offer = vi.fn();
});
afterEach(() => localStorage.clear());

describe("the draft in Conversation Mode", () => {
  const drafted = (meta, signScreen = true) => {
    const fn = () => {};
    renderWithProviders(<SignDraftTray onSpeak={fn} onEdit={fn} onReject={fn} onClose={fn} />, {
      preloadedState: { flags: flagsState({ sign_input: true, sign_screen: signScreen }) },
    });
    act(() => seen.tray.onSentence("I agree", ["I", "agree"], { minConfidence: 0.9, confidence: 0.9, draftId: "d1", ...meta }));
    expect(screen.getByText("Ready to say")).toBeInTheDocument();
  };
  it("says that a sign is missing from it", () => {
    drafted({ leftOut: 1 });
    expect(screen.getByText(LEFT_OUT)).toBeInTheDocument();
  });
  it("is brought into view when it is ready, with the flag only", () => {
    const original = Element.prototype.scrollIntoView;
    const into = vi.fn();
    Element.prototype.scrollIntoView = function scrollIntoView() {
      into(this.className);
    };
    try {
      drafted({}, false);
      expect(into).not.toHaveBeenCalled();
      cleanup();
      drafted({});
      expect(into.mock.calls).toEqual([["tm-si-draft"]]);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
  it("does not say so when nothing is missing", () => {
    drafted({});
    expect(screen.queryByText(LEFT_OUT)).toBeNull();
  });
});

describe("the Translate page", () => {
  it("a sentence with a sign missing, or with one that was not recognised at first, is never clear enough to be spoken by itself", () => {
    page(true);
    const clear = (meta) => {
      seen.offer.mockClear();
      act(() => seen.page.onSentence("I agree", ["I", "agree"], meta));
      expect(seen.offer).toHaveBeenCalledTimes(1);
      return seen.offer.mock.calls[0][2].clear;
    };
    expect(clear({ minConfidence: 0.99 })).toBe(true);
    expect(clear({ minConfidence: 0.99, leftOut: 1 })).toBe(false);
    expect(clear({ minConfidence: 0.99, hadUnrecognised: true })).toBe(false);
    expect(clear({ minConfidence: 0.4 })).toBe(false);
  });

  it("folds the choice of a model away once there is one, and opens it while there is none", () => {
    const { unmount } = page(true);
    expect(screen.getByText("model picker").closest("details")).toHaveAttribute("open");
    unmount();
    localStorage.setItem("tm_translator_model", "7");
    page(true);
    const folded = screen.getByText("model picker").closest("details");
    expect(folded).toHaveTextContent("Advanced");
    expect(folded).not.toHaveAttribute("open");
  });

  it("without the flag the choice of a model stands where it was", () => {
    page(false);
    expect(screen.getByText("model picker").closest("details")).toBeNull();
    expect(screen.queryByText("Advanced")).toBeNull();
  });
});
