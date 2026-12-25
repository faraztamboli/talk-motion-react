/**
 * A conversation that is not kept (Deaf-first WP13, flag history_privacy): the choice on the
 * start page, what is asked of the server, and what everyone in the conversation is told.
 */
import "../videoSubtitles/testI18n";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import ConversationView from "./components/ConversationView";
import ConversationStart from "./pages/ConversationStart";
import { LAST_SETUP_KEY, PERSONAL, conversationRequest, readLastSetup } from "./setup";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";

const api = vi.hoisted(() => ({ createConversation: vi.fn() }));

vi.mock("./hooks/useMicStream", () => ({
  default: (props) => ({ supported: true, active: Boolean(props.enabled), level: 0.3, error: null }),
  micStreamSupported: () => true,
}));
vi.mock("./hooks/useBrowserASR", () => ({
  default: (props) => ({ supported: true, listening: Boolean(props.enabled), error: null }),
  browserASRSupported: () => true,
}));
vi.mock("./hooks/useTTSPlayer", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, default: () => ({ begin() {}, end() {}, speakText() {}, chunk() {}, unlock() {} }) };
});
vi.mock("./api", () => ({
  createConversation: api.createConversation,
  listUtterances: () => Promise.resolve({ items: [] }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({}),
  transcriptToText: () => "",
}));
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));

const PHARMACY = { id: "loc-1", kind: "venue", name: "Pharmacy" };
const env = (type, payload) => ({ id: "x", type, conversation_id: "c1", payload });

function helloAck(conversation, { role = "primary", owner = true } = {}) {
  return env("hello.ack", {
    participant_id: "me",
    role,
    display_name: "Me",
    is_owner: owner,
    conversation: { settings: {}, spoken_language: "en", ...conversation },
    asr_provider: "browser",
    asr_server_side: false,
    tts_provider: "browser",
    llm_available: false,
    participants: [{ participant_id: "me", role, display_name: "Me", online: true }],
  });
}

function renderView(props = {}) {
  // The whole app's store: the page shown after the end reads the flags too.
  renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} {...props} />, {
    preloadedState: { flags: flagsState({ conversation_v2: true, history_privacy: true }) },
  });
  const ws = FakeWebSocket.instances[0];
  act(() => ws.serverOpen());
  return ws;
}

const NOTE = /^Not kept: this conversation is deleted for everyone in it/;
const notes = () => screen.queryAllByRole("note").filter((n) => NOTE.test(n.textContent));

describe("the request for a conversation that is not kept", () => {
  const setup = { role: "primary", mode: "same_device", plainLanguage: false };

  it("asks for it only when chosen, and never for a location", () => {
    expect(conversationRequest({ ...setup, notKept: true })).toEqual({
      mode: "same_device",
      owner_role: "primary",
      settings: { plain_language: false },
      temporary: true,
    });
    expect(conversationRequest(setup)).not.toHaveProperty("temporary");
    expect(conversationRequest({ ...setup, notKept: false })).not.toHaveProperty("temporary");
    // At a location: the server would refuse it; it is not asked.
    expect(conversationRequest({ ...setup, notKept: true, location: "loc-1" }, [PHARMACY])).not.toHaveProperty("temporary");
    // Staff who choose "just me" can.
    expect(conversationRequest({ ...setup, notKept: true, location: PERSONAL }, [PHARMACY])).toMatchObject({ temporary: true });
  });
});

describe("the start page", () => {
  const renderPage = (flags, user) =>
    renderWithProviders(
      <Routes>
        <Route path="/conversation" element={<ConversationStart />} />
        <Route path="/conversation/:id" element={<p>conversation page</p>} />
        <Route path="/me/privacy" element={<p>privacy page</p>} />
      </Routes>,
      {
        route: "/conversation",
        preloadedState: { flags: flagsState(flags), ...(user ? { apiAuth: { user, status: "authenticated" } } : {}) },
      }
    );

  beforeEach(() => {
    localStorage.clear();
    api.createConversation.mockReset();
    api.createConversation.mockResolvedValue({ id: "c1" });
  });

  it("offers it with the flag, unticked, says what it means, and asks the server only when ticked", async () => {
    renderPage({ history_privacy: true, workspace: true });
    const box = screen.getByRole("checkbox", { name: "Do not keep this conversation" });
    expect(box.checked).toBe(false);
    const help = document.getElementById(box.getAttribute("aria-describedby"));
    expect(help.textContent).toContain(
      "It is deleted for everyone in it a few minutes after it ends, with everything that was said. It will not be in your conversations afterwards. The other person is told too."
    );
    expect(screen.getByRole("link", { name: "How long conversations are kept" }).getAttribute("href")).toBe("/me/privacy");
    fireEvent.click(box);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(api.createConversation).toHaveBeenCalledWith({
      mode: "same_device",
      owner_role: "primary",
      settings: { plain_language: false },
      temporary: true,
    });
    // The choice is for this conversation: it is not among the choices kept for next time.
    expect(localStorage.getItem(LAST_SETUP_KEY)).not.toMatch(/notKept|temporary/);
    expect(readLastSetup()).toEqual({ role: "primary", mode: "same_device", plainLanguage: false, location: PERSONAL });
  });

  it("is unticked again the next time, whatever was chosen before", async () => {
    const first = renderPage({ history_privacy: true, workspace: true });
    fireEvent.click(screen.getByRole("checkbox", { name: "Do not keep this conversation" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    first.unmount();
    renderPage({ history_privacy: true, workspace: true });
    expect(screen.getByRole("checkbox", { name: "Do not keep this conversation" }).checked).toBe(false);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(api.createConversation.mock.calls[1][0]).not.toHaveProperty("temporary");
  });

  it("without the flag there is no such choice and nothing is asked", async () => {
    renderPage({ workspace: true });
    expect(screen.queryByRole("checkbox", { name: "Do not keep this conversation" })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
    });
    expect(api.createConversation).toHaveBeenCalledWith({ mode: "same_device", owner_role: "primary", settings: { plain_language: false } });
  });

  it("is not offered for a conversation at a location", () => {
    renderPage({ history_privacy: true }, { id: "u1", orgs: [PHARMACY] });
    // Staff start for their location unless they choose otherwise.
    expect(screen.queryByRole("checkbox", { name: "Do not keep this conversation" })).toBeNull();
  });
});

describe("in a conversation that is not kept", () => {
  let restore;
  beforeEach(() => {
    restore = installFakeWebSocket();
  });
  afterEach(() => restore());

  // The note has the sentence in two lengths; the styles show one of them (the short one on a
  // small phone: journey H measures that). Here both are in the page, as there are no styles.
  const sentences = () => notes().map((n) => [...n.querySelectorAll("span")].map((s) => s.textContent));

  it("everyone is told, with the server's number of minutes", () => {
    const ws = renderView();
    act(() => ws.serverSend(helloAck({ temporary: true, delete_after_minutes: 17 })));
    expect(sentences()).toEqual([
      [
        "Not kept: this conversation is deleted for everyone in it 17 minutes after it ends.",
        "Not kept: deleted 17 minutes after it ends.",
      ],
    ]);
  });

  it("a guest is told the same", () => {
    const ws = renderView({ guest: true });
    act(() => ws.serverSend(helloAck({ temporary: true, delete_after_minutes: 17 }, { role: "partner", owner: false })));
    expect(notes()).toHaveLength(1);
    expect(sentences()[0][0]).toBe("Not kept: this conversation is deleted for everyone in it 17 minutes after it ends.");
  });

  it("without a number from the server no number is made up", () => {
    const ws = renderView();
    act(() => ws.serverSend(helloAck({ temporary: true })));
    expect(sentences()).toEqual([
      [
        "Not kept: this conversation is deleted for everyone in it a few minutes after it ends.",
        "Not kept: deleted soon after it ends.",
      ],
    ]);
    expect(notes()[0].textContent).not.toMatch(/\d/);
  });

  it("an ordinary conversation says nothing of the kind", () => {
    const ws = renderView();
    act(() => ws.serverSend(helloAck({ temporary: false, delete_after_minutes: null })));
    expect(notes()).toEqual([]);
    expect(document.querySelector(".conv-root").textContent).not.toMatch(/Not kept|not kept/);
  });

  it("when it has ended the page says it will be deleted and that a transcript can be saved now", () => {
    const ws = renderView();
    act(() => ws.serverSend(helloAck({ temporary: true, delete_after_minutes: 17 })));
    act(() => ws.serverSend(env("conversation.ended", {})));
    expect(screen.getByText("This conversation has ended")).toBeTruthy();
    expect(
      screen.getByText(
        "This conversation is not kept. It is deleted for everyone in it 17 minutes after it ended. Save a transcript now if you want one."
      )
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Save transcript/ })).toBeTruthy();
  });

  it("an ordinary conversation that has ended says nothing about deleting", () => {
    const ws = renderView();
    act(() => ws.serverSend(helloAck({})));
    act(() => ws.serverSend(env("conversation.ended", {})));
    expect(screen.getByText("This conversation has ended")).toBeTruthy();
    expect(document.querySelector(".conv-root").textContent).not.toMatch(/not kept|deleted/i);
  });
});
