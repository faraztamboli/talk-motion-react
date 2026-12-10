import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import conversationReducer, { addConversationEntry } from "../../app/features/conversationSlice";

vi.mock("../../api/rpc", () => ({
  rpc: vi.fn(async () => null),
  hasRpc: () => false,
  sessionToken: () => "tok",
  rpcErrorMessage: (err, fallback) => fallback,
}));
vi.mock("../../hooks/useFlag", () => ({ useFlag: () => true }));
vi.mock("../signInput/fingerspell/useSignModels", () => ({ default: () => [] }));
vi.mock("../models/ModelPicker", () => ({
  default: ({ value, onChange, onResolve }) => (
    <button
      type="button"
      onClick={() => {
        onChange("5");
        onResolve?.({ id: "5", trained: globalThis.__modelTrained !== false });
      }}
    >
      {value ? `model ${value}` : "pick a model"}
    </button>
  ),
}));
vi.mock("../../hooks/usePhone", () => ({ default: () => globalThis.__phone === true }));
vi.mock("../signInput/useBrowserModel", () => ({ default: () => ({ status: "server", ready: false, predict: vi.fn() }) }));

import TranslatorPage from "./TranslatorPage";

function renderPage(path = "/converter") {
  const store = configureStore({
    reducer: { conversation: conversationReducer, apiAuth: () => ({ status: "unavailable" }) },
  });
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <TranslatorPage />
      </MemoryRouter>
    </Provider>
  );
  return store;
}

class FakeRecognition {
  start() {}
  abort() {}
}

describe("TranslatorPage", () => {
  beforeEach(() => {
    window.webkitSpeechRecognition = FakeRecognition;
  });
  afterEach(() => {
    delete window.webkitSpeechRecognition;
    localStorage.clear();
  });

  it("on a phone, shows one direction at a time and remembers the choice", () => {
    globalThis.__phone = true;
    try {
      renderPage();
      const grid = document.querySelector(".tm-tr-grid");
      expect(grid).toHaveClass("tm-tr-grid--sign");
      fireEvent.click(screen.getByText("Speech to sign", { selector: ".tm-tr-switch__opt" }));
      expect(grid).toHaveClass("tm-tr-grid--speech");
      expect(localStorage.getItem("tm_translator_phone_side")).toBe("speech");
    } finally {
      globalThis.__phone = false;
    }
  });

  it("on a computer, shows both directions side by side without the switch", () => {
    renderPage();
    expect(document.querySelector(".tm-tr-switch")).toBeNull();
    expect(document.querySelector(".tm-tr-grid")).not.toHaveClass("tm-tr-grid--phone");
  });

  it("shows both directions and the conversation", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Translator" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sign to speech" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Speech to sign" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Conversation" })).toBeInTheDocument();
    expect(screen.getByText(/Start signing or speaking/)).toBeInTheDocument();
  });

  it("asks for a model before the camera or microphone can start", () => {
    renderPage();
    expect(screen.getAllByText("Choose a model above first.").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /start camera/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^speak$/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "pick a model" }));
    expect(screen.getByRole("button", { name: /start camera/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /^speak$/i })).toBeEnabled();
    expect(localStorage.getItem("tm_translator_model")).toBe("5");
  });

  it("an untrained model keeps speech to sign but not the camera", () => {
    globalThis.__modelTrained = false;
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "pick a model" }));
    delete globalThis.__modelTrained;
    expect(screen.getByRole("button", { name: /start camera/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^speak$/i })).toBeEnabled();
    expect(screen.getByText(/hasn't been trained yet/)).toBeInTheDocument();
  });

  it("remembers the model and keeps the speak-only-when-asked switch", () => {
    localStorage.setItem("tm_translator_model", "9");
    renderPage();
    expect(screen.getByRole("button", { name: "model 9" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Speak automatically" })).not.toBeChecked();
  });

  it("opens the model a link asks for, and remembers it", () => {
    localStorage.setItem("tm_translator_model", "9");
    renderPage("/converter?model=7");
    expect(screen.getByRole("button", { name: "model 7" })).toBeInTheDocument();
    expect(localStorage.getItem("tm_translator_model")).toBe("7");
  });

  it("lists a sentence said twice twice", () => {
    const store = renderPage();
    store.dispatch(addConversationEntry({ source: "voice", text: "hello" }));
    store.dispatch(addConversationEntry({ source: "voice", text: "hello" }));
    expect(store.getState().conversation.entries).toHaveLength(2);
  });

  it("says when the browser can't listen", () => {
    delete window.webkitSpeechRecognition;
    renderPage();
    expect(screen.getByText(/This browser can't listen/)).toBeInTheDocument();
  });

  it("send, undo and clear start disabled with an empty sentence", () => {
    renderPage();
    expect(screen.getByRole("button", { name: /send/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /undo/i })).toBeDisabled();
    // (i18next interpolates {{seconds}} in the app; tests run without an i18n instance)
    expect(screen.getByText(/Lower your hands for .* to send/)).toBeInTheDocument();
  });
});
