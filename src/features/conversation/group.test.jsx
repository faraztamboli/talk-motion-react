/**
 * Group conversations (Deaf-first WP11, flag `group_conversation` of the person who started the
 * conversation; the server says `group` in hello.ack, so a guest's device follows it).
 *
 * - every person has a number, a colour and a name; the number and the name are always shown, so
 *   colour is never the only cue (TM-INV-009), and the numbers are the same on every device;
 * - the people list says everything in words: you, host, here or away, hand up, speaking, typing;
 * - raise hand; the host can lower a hand and remove a person, asked twice;
 * - a removed person's page keeps none of the words and does not reconnect;
 * - a person whose place went to someone else while they were away is told the group is full
 *   right now, keeps the words and the pass, and the page tries again only when asked (R56-A1);
 *   on the join page "full right now" and "too many people joined lately" are two sentences;
 * - speech nobody can be named for says so, and never gets a device owner's name (TM-COMM-002);
 * - with `group` off the conversation is as it was.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { flagsState, makeStore, renderWithProviders } from "../../test/renderWithProviders";
import ConversationView from "./components/ConversationView";
import ShareCodeModal from "./components/ShareCodeModal";
import GuestConversationPage from "./pages/GuestConversationPage";
import JoinPage from "./pages/JoinPage";
import { colourOf, isUnidentifiedSpeech, peopleHere, seatNumbers } from "./group";
import { GROUP_EVENT_MS } from "./components/GroupBar";
import { loadGuestSession, saveGuestSession } from "./guestSession";
import { resetPreferencesForTests } from "../preferences/store";
import { FakeWebSocket, installFakeWebSocket } from "../../test/fakeWebSocket";
import { CONTRAST_PAIRS, SPEAKER_COLOURS } from "../../theme/tokens";

const api = vi.hoisted(() => ({ removed: [], removeFails: false, joinError: null }));
vi.mock("../signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("./hooks/useMicStream", () => ({
  default: (props) => ({ supported: true, active: Boolean(props.enabled), level: 0, error: null }),
  micStreamSupported: () => true,
}));
vi.mock("./hooks/useBrowserASR", () => ({
  default: () => ({ supported: true, listening: false, error: null }),
  browserASRSupported: () => true,
}));
vi.mock("./hooks/useTTSPlayer", async (importOriginal) => ({
  ...(await importOriginal()),
  default: () => ({ begin() {}, end() {}, speakText() {}, chunk() {}, unlock() {} }),
}));
vi.mock("./api", () => ({
  listUtterances: () => Promise.resolve({ items: [] }),
  endConversation: () => Promise.resolve(),
  fetchTranscript: () => Promise.resolve({ cues: [], words_deleted: false }),
  shareConversation: () => Promise.resolve({ join_code: "NEW234", join_code_expires_at: null }),
  transcriptToText: () => "",
  removeParticipant: (conversationId, participantId) => {
    if (api.removeFails) return Promise.reject(Object.assign(new Error("Only the person who started the conversation can remove someone"), { status: 403 }));
    api.removed.push([conversationId, participantId]);
    return Promise.resolve({ join_code: null });
  },
  joinConversation: () => Promise.reject(api.joinError),
}));

const person = (id, name, over = {}) => ({
  participant_id: id,
  role: "partner",
  display_name: name,
  online: true,
  removed: false,
  hand_raised: false,
  ...over,
});
// Dana started it and reads captions; Riley and Sam joined in that order.
const PEOPLE = [
  person("dana", "Dana", { role: "primary", joined_at: "2026-12-25T10:00:00+00:00" }),
  person("riley", "Riley", { joined_at: "2026-12-25T10:01:00+00:00" }),
  person("sam", "Sam", { joined_at: "2026-12-25T10:02:00+00:00" }),
];

const hello = (me, over = {}) => ({
  id: "x",
  type: "hello.ack",
  conversation_id: "c1",
  payload: {
    participant_id: me,
    role: me === "dana" ? "primary" : "partner",
    display_name: PEOPLE.find((p) => p.participant_id === me)?.display_name || "Me",
    is_owner: me === "dana",
    conversation: { mode: "two_device", settings: {}, spoken_language: "en" },
    asr_provider: "kyutai",
    asr_server_side: true,
    tts_provider: "browser",
    llm_available: false,
    group: true,
    host_participant_id: "dana",
    participants: PEOPLE,
    ...over,
  },
});

const from = (ws, type, payload) => act(() => ws.serverSend({ id: `m-${Math.random()}`, type, conversation_id: "c1", payload }));
const says = (ws, id, pid, text, source = "speech") =>
  from(ws, "utterance.final", { id, participant_id: pid, source, text, spoken_ts: new Date().toISOString() });

function open({ me = "dana", ack = {}, guest = false, store } = {}) {
  const view = renderWithProviders(<ConversationView conversationId="c1" getToken={() => "tok"} guest={guest} />, {
    preloadedState: store ? undefined : { flags: flagsState({ conversation_v2: true }) },
    store,
  });
  const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  act(() => ws.serverOpen());
  act(() => ws.serverSend(hello(me, ack)));
  return { ws, view };
}

const peopleButton = () => screen.getByRole("button", { name: /^People \(\d+\)$/ });
async function openPeople() {
  fireEvent.click(peopleButton());
  return screen.findByRole("dialog", { name: "People in this conversation" });
}
const rowOf = (dialog, name) =>
  within(dialog)
    .getAllByRole("listitem")
    .find((li) => li.querySelector(".conv-person__name")?.textContent === name);
const sentOf = (ws, type) => ws.sentJson().filter((m) => m.type === type);

describe("numbers and colours for people", () => {
  it("numbers people by when they joined, the same whatever order the list arrives in", () => {
    const list = (order) =>
      Object.fromEntries(order.map((id) => [id, { participantId: id, joinedAt: PEOPLE.find((p) => p.participant_id === id).joined_at }]));
    const expected = { dana: 1, riley: 2, sam: 3 };
    expect(seatNumbers(list(["dana", "riley", "sam"]))).toEqual(expected);
    expect(seatNumbers(list(["sam", "dana", "riley"]))).toEqual(expected);
    // someone whose join time is not known yet comes last; equal times go by id
    expect(seatNumbers({ z: { participantId: "z", joinedAt: null }, a: { participantId: "a", joinedAt: "2026-01-01" } })).toEqual({ a: 1, z: 2 });
    expect(seatNumbers({ b: { participantId: "b", joinedAt: "t" }, a: { participantId: "a", joinedAt: "t" } })).toEqual({ a: 1, b: 2 });
    expect(seatNumbers({})).toEqual({});
  });

  it("a removed person keeps their number, so nobody else's changes; they are not among the people here", () => {
    const people = {
      dana: { participantId: "dana", joinedAt: "1" },
      riley: { participantId: "riley", joinedAt: "2", removed: true },
      sam: { participantId: "sam", joinedAt: "3" },
    };
    const seats = seatNumbers(people);
    expect(seats.sam).toBe(3);
    expect(peopleHere(people, seats).map((p) => p.participantId)).toEqual(["dana", "sam"]);
  });

  it("six colours in turn: the seventh person shares a colour with the first and not a number", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 12, 13].map(colourOf)).toEqual([1, 2, 3, 4, 5, 6, 1, 6, 1]);
    expect(SPEAKER_COLOURS.length).toBe(6);
    // every person colour is checked: the number on it, and the square on what it stands on
    for (const name of SPEAKER_COLOURS) {
      expect(CONTRAST_PAIRS.some(([fg, bg, kind]) => fg === "speaker-number-fg" && bg === name && kind === "text")).toBe(true);
      expect(CONTRAST_PAIRS.filter(([fg, , kind]) => fg === name && kind === "non-text").length).toBeGreaterThanOrEqual(5);
    }
  });

  it("speech heard by the phone of a person who reads captions is nobody's in particular", () => {
    expect(isUnidentifiedSpeech({ role: "primary" }, true)).toBe(true);
    expect(isUnidentifiedSpeech({ role: "primary" }, false)).toBe(false); // what they typed is theirs
    expect(isUnidentifiedSpeech({ role: "partner" }, true)).toBe(false);
    expect(isUnidentifiedSpeech(undefined, true)).toBe(false);
  });
});

describe("a group conversation", () => {
  let restore;
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    resetPreferencesForTests();
    api.removed = [];
    api.removeFails = false;
    api.joinError = null;
    restore = installFakeWebSocket();
  });
  afterEach(() => {
    restore();
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("with `group` off the conversation is as it was: names in a row, no People, no hand, no numbers", () => {
    const { ws } = open({ ack: { group: false, host_participant_id: null } });
    expect(screen.queryByRole("button", { name: /^People/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Raise hand" })).toBeNull();
    const bar = screen.getByLabelText("People in this conversation");
    expect(bar.textContent).toContain("Riley");
    expect(bar.textContent).toContain("Sam");
    says(ws, 1, "riley", "Hello.");
    expect(document.querySelector(".conv-person-number")).toBeNull();
    expect(screen.queryByText(/Speaker not identified/)).toBeNull();
    expect(screen.getByRole("button", { name: /Add a phone/ })).toBeTruthy();
  });

  it("the people list gives everyone a number and a name, and says in words who is who", async () => {
    const { ws } = open({ ack: { participants: [PEOPLE[0], person("riley", "Riley", { joined_at: PEOPLE[1].joined_at, hand_raised: true }), person("sam", "Sam", { joined_at: PEOPLE[2].joined_at, online: false })] } });
    // the row of names is gone from the header; this device's own entry stays
    expect(peopleButton().textContent).toContain("People (3)");
    from(ws, "typing.state", { participant_id: "riley", is_typing: true });
    const dialog = await openPeople();
    const rows = within(dialog).getAllByRole("listitem");
    expect(rows.map((li) => li.querySelector(".conv-person-number").textContent)).toEqual(["1", "2", "3"]);
    expect(rows.map((li) => li.querySelector(".conv-person__name").textContent)).toEqual(["Dana", "Riley", "Sam"]);
    expect(rowOf(dialog, "Dana").querySelector(".conv-person__facts").textContent).toBe("you · host · here");
    expect(rowOf(dialog, "Riley").querySelector(".conv-person__facts").textContent).toBe("here · hand up · typing");
    expect(rowOf(dialog, "Sam").querySelector(".conv-person__facts").textContent).toBe("away");
    // three people, three different colours
    expect(new Set(rows.map((li) => li.querySelector(".conv-person-number").dataset.colour)).size).toBe(3);
    // the host cannot remove themself
    expect(within(rowOf(dialog, "Dana")).queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(within(dialog).getByText(/Someone who joins later can read what was said before they came/)).toBeTruthy();
  });

  it("captions carry the person's number before the name, mine too", () => {
    const { ws } = open();
    says(ws, 1, "riley", "Good morning.");
    says(ws, 2, "dana", "Good morning to you.", "typed");
    says(ws, 3, "sam", "Shall we start?");
    const lines = [...document.querySelectorAll(".conv-caption")].map((el) => el.querySelector(".conv-speaker").textContent);
    expect(lines[0]).toMatch(/^2Riley/);
    expect(lines[1]).toMatch(/^1You/);
    expect(lines[2]).toMatch(/^3Sam/);
    // words still being recognised too
    from(ws, "utterance.partial", { partial_id: "p", participant_id: "sam", text: "I think" });
    const partial = [...document.querySelectorAll(".conv-caption")].pop();
    expect(partial.querySelector(".conv-person-number").textContent).toBe("3");
    expect(screen.getByText(/3 Sam.*is talking|is talking/)).toBeTruthy();
  });

  it("speech nobody can be named for says so, on the device that heard it and on the others (TM-COMM-002)", () => {
    // Dana reads captions; her phone's microphone heard someone in the room.
    const dana = open({ me: "dana" });
    says(dana.ws, 1, "dana", "Is this seat taken?");
    let line = document.querySelector(".conv-caption");
    expect(line.querySelector(".conv-speaker").textContent).toContain("Speaker not identified");
    expect(line.querySelector(".conv-person-number")).toBeNull();
    expect(line.classList.contains("conv-mine")).toBe(false);
    dana.view.unmount();

    const riley = open({ me: "riley" });
    says(riley.ws, 1, "dana", "Is this seat taken?");
    line = document.querySelector(".conv-caption");
    expect(line.querySelector(".conv-speaker").textContent).toContain("Speaker not identified (heard near Dana)");
    expect(line.querySelector(".conv-person-number")).toBeNull();
    // what Dana typed is hers, with her number
    says(riley.ws, 2, "dana", "Thank you.", "typed");
    line = [...document.querySelectorAll(".conv-caption")].pop();
    expect(line.querySelector(".conv-speaker").textContent).toMatch(/^1Dana/);
  });

  it("raise hand: offered from three people, pressed or not in words, and everyone's hands in one line", () => {
    const { ws } = open({ me: "riley" });
    const button = screen.getByRole("button", { name: "Raise hand" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    expect(sentOf(ws, "hand.state").pop().payload).toEqual({ raised: true });
    // nothing changes until the server says so: one place decides
    expect(screen.queryByRole("button", { name: "Lower hand" })).toBeNull();
    from(ws, "hand.state", { participant_id: "riley", raised: true, by: "riley" });
    const lower = screen.getByRole("button", { name: "Lower hand" });
    expect(lower.getAttribute("aria-pressed")).toBe("true");
    const line = document.querySelector(".conv-group__line");
    expect(line.getAttribute("role")).toBe("status");
    expect(line.textContent).toContain("Your hand is up.");
    from(ws, "hand.state", { participant_id: "sam", raised: true, by: "sam" });
    expect(line.textContent).toContain("Hand up: 3 Sam.");
    fireEvent.click(lower);
    expect(sentOf(ws, "hand.state").pop().payload).toEqual({ raised: false });
    from(ws, "hand.state", { participant_id: "riley", raised: false, by: "riley" });
    expect(line.textContent).not.toContain("Your hand is up.");
    // a hand goes down when the person leaves
    from(ws, "participant.left", { participant_id: "sam", role: "partner", display_name: "Sam", online: false });
    expect(line.textContent).not.toContain("Hand up");
  });

  it("with two people there is a People list and no raise hand; alone, neither", () => {
    const two = open({ ack: { participants: PEOPLE.slice(0, 2) } });
    expect(peopleButton().textContent).toContain("People (2)");
    expect(screen.queryByRole("button", { name: "Raise hand" })).toBeNull();
    two.view.unmount();
    open({ ack: { participants: PEOPLE.slice(0, 1) } });
    expect(screen.queryByRole("button", { name: /^People/ })).toBeNull();
  });

  it("the raise-hand button waits for the connection", () => {
    const { ws } = open({ me: "riley" });
    act(() => ws.serverClose(1006));
    expect(screen.getByRole("button", { name: "Raise hand" }).disabled).toBe(true);
  });

  it("says who joined and who is away, for a while, and nothing on a reconnect", () => {
    vi.useFakeTimers();
    const { ws } = open({ ack: { participants: PEOPLE.slice(0, 2) } });
    const line = () => document.querySelector(".conv-group__line").textContent;
    expect(line()).toBe("");
    from(ws, "participant.joined", { ...person("sam", "Sam"), joined_at: PEOPLE[2].joined_at });
    expect(line()).toBe("3 Sam: joined the conversation");
    act(() => vi.advanceTimersByTime(GROUP_EVENT_MS + 10));
    expect(line()).toBe("");
    from(ws, "participant.left", { participant_id: "riley", role: "partner", display_name: "Riley", online: false });
    expect(line()).toBe("2 Riley: is away");
    act(() => vi.advanceTimersByTime(GROUP_EVENT_MS + 10));
    expect(line()).toBe("");
    // the whole list arriving again with nothing changed (a reconnect) announces nobody
    act(() => ws.serverSend(hello("dana", { participants: [PEOPLE[0], { ...PEOPLE[1], online: false }, PEOPLE[2]] })));
    expect(line()).toBe("");
    // someone who came back while this device was away is said once the list arrives
    act(() => ws.serverSend(hello("dana")));
    expect(line()).toBe("2 Riley: is back");
    // and the same when their device says so itself: back, not joined a second time (R53-W1)
    act(() => vi.advanceTimersByTime(GROUP_EVENT_MS + 10));
    from(ws, "participant.left", { participant_id: "sam", role: "partner", display_name: "Sam", online: false });
    from(ws, "participant.joined", { ...person("sam", "Sam"), joined_at: PEOPLE[2].joined_at });
    expect(line()).toBe("3 Sam: is back");
  });

  it("the host removes a person only after being asked twice, and is told the code stopped working", async () => {
    const { ws } = open();
    const dialog = await openPeople();
    const riley = rowOf(dialog, "Riley");
    fireEvent.click(within(riley).getByRole("button", { name: /^Remove/ }));
    expect(api.removed).toEqual([]);
    const ask = within(riley).getByRole("group", { name: "Remove: Riley" });
    expect(ask.textContent).toContain("They will not be able to read or say anything more in this conversation.");
    expect(ask.textContent).toContain("The join code stops working too");
    // changed their mind
    fireEvent.click(within(ask).getByRole("button", { name: "Keep Riley" }));
    expect(api.removed).toEqual([]);
    expect(within(riley).queryByRole("group", { name: "Remove: Riley" })).toBeNull();
    // and again, this time yes
    fireEvent.click(within(riley).getByRole("button", { name: /^Remove/ }));
    fireEvent.click(within(within(riley).getByRole("group", { name: "Remove: Riley" })).getByRole("button", { name: "Remove Riley" }));
    await waitFor(() => expect(api.removed).toEqual([["c1", "riley"]]));
    // the list changes when the server says so
    from(ws, "participant.removed", { participant_id: "riley", display_name: "Riley" });
    await waitFor(() => expect(peopleButton().textContent).toContain("People (2)"));
    const removed = within(dialog).getByRole("heading", { name: "Removed by the host" }).nextElementSibling;
    expect(removed.textContent).toContain("Riley");
    expect(removed.querySelector(".conv-person-number").textContent).toBe("2");
    // Sam keeps number 3
    expect(rowOf(dialog, "Sam").querySelector(".conv-person-number").textContent).toBe("3");
    expect(document.querySelector(".conv-group__line").textContent).toContain("2 Riley: removed from the conversation by the host");
  });

  it("only the host has Remove and Lower hand for others; the host lowers a hand with one press", async () => {
    const guest = open({ me: "riley", ack: { participants: [PEOPLE[0], PEOPLE[1], person("sam", "Sam", { joined_at: PEOPLE[2].joined_at, hand_raised: true })] } });
    let dialog = await openPeople();
    expect(within(dialog).queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: /Lower hand/ })).toBeNull();
    expect(within(dialog).getByText(/The person marked host started the conversation and can remove people/)).toBeTruthy();
    expect(rowOf(dialog, "Dana").querySelector(".conv-person__facts").textContent).toBe("host · here");
    expect(screen.queryByRole("button", { name: /Invite people|Add a phone/ })).toBeNull();
    guest.view.unmount();

    const host = open({ me: "dana", ack: { participants: [PEOPLE[0], PEOPLE[1], person("sam", "Sam", { joined_at: PEOPLE[2].joined_at, hand_raised: true })] } });
    dialog = await openPeople();
    fireEvent.click(within(rowOf(dialog, "Sam")).getByRole("button", { name: /^Lower hand/ }));
    expect(sentOf(host.ws, "hand.state").pop().payload).toEqual({ raised: false, participant_id: "sam" });
    expect(within(rowOf(dialog, "Riley")).queryByRole("button", { name: /^Lower hand/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Invite people/ })).toBeTruthy();
  });

  it("a removal the server refuses changes nothing and says why", async () => {
    api.removeFails = true;
    open();
    const dialog = await openPeople();
    const riley = rowOf(dialog, "Riley");
    fireEvent.click(within(riley).getByRole("button", { name: /^Remove/ }));
    fireEvent.click(within(riley).getByRole("button", { name: "Remove Riley" }));
    await waitFor(() => expect(within(riley).queryByRole("group", { name: "Remove: Riley" })).toBeNull());
    expect(peopleButton().textContent).toContain("People (3)");
    expect(await screen.findByText("Only the person who started the conversation can remove someone")).toBeTruthy();
  });

  it("removed: the page says so, keeps none of the words, forgets the guest pass and does not reconnect", () => {
    saveGuestSession("c1", { participant_token: "tok", participant_id: "riley", role: "partner" });
    const store = makeStore({ flags: flagsState({ conversation_v2: true }) });
    const { ws } = open({ me: "riley", guest: true, store });
    says(ws, 1, "dana", "This is private.", "typed");
    expect(screen.getByText("This is private.")).toBeTruthy();
    const sockets = FakeWebSocket.instances.length;

    from(ws, "error", { code: "removed", message: "You were removed from this conversation", ref_id: null });
    act(() => ws.serverClose(4403));

    expect(screen.getByRole("heading", { level: 1, name: "You were removed from this conversation" })).toBeTruthy();
    expect(screen.queryByText("This is private.")).toBeNull();
    expect(store.getState().conversationV2.utterances).toEqual([]);
    expect(store.getState().conversationV2.removed).toBe(true);
    expect(loadGuestSession("c1")).toBeNull();
    expect(screen.getByRole("link", { name: "Join another conversation" }).getAttribute("href")).toBe("/join");
    expect(screen.queryByText(/Reload the page to try again/)).toBeNull();
    expect(FakeWebSocket.instances.length).toBe(sockets); // no new connection
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  // REVIEW-R97, P1: the page above the conversation read the pass again at its next render and went to
  // the join page, 1.2 seconds after the message (7 ms after coming back from offline).
  it.each([["online", false], ["after coming back from offline", true]])("removed %s: the message stays until the person leaves the page", (_when, away) => {
    vi.useFakeTimers();
    saveGuestSession("c1", { participant_token: "tok", participant_id: "riley", role: "partner" });
    const store = makeStore({ flags: flagsState({ conversation_v2: true }) });
    let again;
    function Pages() {
      const [, setN] = React.useState(0);
      again = () => setN((n) => n + 1);
      return (
        <Routes>
          <Route path="/join/live/:conversationId" element={<GuestConversationPage />} />
          <Route path="/join" element={<p>Join a conversation</p>} />
        </Routes>
      );
    }
    const { unmount } = renderWithProviders(<Pages />, { route: "/join/live/c1", store });
    const last = () => FakeWebSocket.instances.at(-1);
    let ws = last();
    act(() => ws.serverOpen());
    act(() => ws.serverSend(hello("riley")));
    says(ws, 1, "dana", "This is private.", "typed");
    if (away) {
      act(() => ws.serverClose(1006));
      act(() => vi.advanceTimersByTime(60_000));
      expect(last()).not.toBe(ws);
      ws = last();
      act(() => ws.serverOpen());
    }
    from(ws, "error", { code: "removed", message: "You were removed from this conversation", ref_id: null });
    act(() => ws.serverClose(4403));
    const title = () => screen.queryByRole("heading", { level: 1, name: "You were removed from this conversation" });
    expect(title()).toBeTruthy();
    for (let i = 0; i < 12; i += 1) {
      act(() => again());
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(title()).toBeTruthy();
    expect(screen.queryByText("Join a conversation")).toBeNull();
    expect(screen.queryByText("This is private.")).toBeNull();
    // A reload: there is no pass any more.
    unmount();
    renderWithProviders(<Pages />, { route: "/join/live/c1" });
    expect(screen.getByText("Join a conversation")).toBeTruthy();
  });

  it("no place on coming back to a full group: the page says so, keeps the words and the pass, and tries again only when asked (R56-A1)", () => {
    saveGuestSession("c1", { participant_token: "tok", participant_id: "riley", role: "partner" });
    const store = makeStore({ flags: flagsState({ conversation_v2: true, workspace: true }) });
    const { ws } = open({ me: "riley", guest: true, store, ack: { workspace: true } });
    says(ws, 1, "dana", "Said before I was away.", "typed");
    // Words still being recognised and "is typing" belong to a conversation this device is in.
    from(ws, "utterance.partial", { partial_id: "p", participant_id: "dana", text: "Half a sentence" });
    from(ws, "typing.state", { participant_id: "dana", is_typing: true });
    expect(document.body.textContent).toContain("Half a sentence");
    expect(store.getState().conversationV2.typing).toEqual({ dana: true });
    const sockets = FakeWebSocket.instances.length;

    // The server lets this device in nowhere: it says why and closes with the code pages stop on.
    from(ws, "error", { code: "group_full", message: "This conversation is full right now. Try again when someone has left.", ref_id: null });
    act(() => ws.serverClose(1000));

    const notice = document.querySelector(".conv-no-place");
    expect(notice.textContent).toContain("This conversation is full right now");
    expect(notice.textContent).toContain("You were away, and your place went to someone else.");
    expect(notice.textContent).toContain("You can come back in when someone has left.");
    // Not an end and not a removal: the words and the pass stay, and it is not called either.
    expect(screen.getByText("Said before I was away.")).toBeTruthy();
    // What was only half said, and who was typing, do not stay on a page with no place (R59-W1).
    expect(document.body.textContent).not.toContain("Half a sentence");
    expect(store.getState().conversationV2.partials).toEqual({});
    expect(store.getState().conversationV2.typing).toEqual({});
    expect(loadGuestSession("c1")).not.toBeNull();
    expect(store.getState().conversationV2.removed).toBe(false);
    expect(store.getState().conversationV2.ended).toBe(false);
    expect(screen.queryByRole("heading", { name: "You were removed from this conversation" })).toBeNull();
    expect(screen.queryByText(/Reload the page to try again/)).toBeNull();
    expect(document.querySelector(".conv-connection").textContent).toBe("You: Offline");
    expect(FakeWebSocket.instances.length).toBe(sockets); // nothing reconnects by itself

    // Asked: one new connection. Still full: said again, and again nothing by itself.
    fireEvent.click(within(notice).getByRole("button", { name: "Try again" }));
    expect(FakeWebSocket.instances.length).toBe(sockets + 1);
    const second = FakeWebSocket.instances[sockets];
    act(() => second.serverOpen());
    expect(sentOf(second, "hello").length).toBe(1);
    from(second, "error", { code: "group_full", message: "This conversation is full right now.", ref_id: null });
    act(() => second.serverClose(1000));
    expect(document.querySelector(".conv-no-place").textContent).toContain("This conversation is full right now");
    expect(FakeWebSocket.instances.length).toBe(sockets + 1);

    // Asked again, and someone has left: in, and the notice is gone.
    fireEvent.click(within(document.querySelector(".conv-no-place")).getByRole("button", { name: "Try again" }));
    const third = FakeWebSocket.instances[sockets + 1];
    act(() => third.serverOpen());
    act(() => third.serverSend(hello("riley", { workspace: true })));
    expect(screen.queryByText("This conversation is full right now")).toBeNull();
    expect(store.getState().conversationV2.noPlace).toBe(false);
    expect(document.querySelector(".conv-connection").textContent).toBe("You: Online");
    expect(screen.getByText("Said before I was away.")).toBeTruthy();
  });

  it("a person who joins is told what that means before anything of theirs is shown; the host is not asked", () => {
    const guest = open({ me: "riley", guest: true });
    const notice = screen.getByText("You joined a group conversation").closest(".conv-group-notice");
    expect(notice.textContent).toContain("Everyone here sees your name, and what you say or type, as captions.");
    expect(notice.textContent).toContain("You can read what was said before you came.");
    expect(notice.textContent).toContain("Your microphone is off until you turn it on.");
    fireEvent.click(within(notice).getByRole("button", { name: "I understand" }));
    expect(screen.queryByText("You joined a group conversation")).toBeNull();
    guest.view.unmount();
    // not again after a reload of the same conversation
    const again = open({ me: "riley", guest: true });
    expect(screen.queryByText("You joined a group conversation")).toBeNull();
    again.view.unmount();
    sessionStorage.clear();
    open({ me: "dana" });
    expect(screen.queryByText("You joined a group conversation")).toBeNull();
  });
});

describe("inviting people and joining", () => {
  afterEach(() => {
    api.joinError = null;
  });

  it("the share dialog of a host with the flag: a QR code, and what inviting people means", () => {
    renderWithProviders(<ShareCodeModal open onClose={() => {}} code="ABC234" expiresAt={null} />, {
      preloadedState: { flags: flagsState({ group_conversation: true }) },
    });
    const dialog = screen.getByRole("dialog", { name: "Invite people" });
    expect(within(dialog).getByRole("img", { name: /QR code for the link .*\/c\/ABC234$/ })).toBeTruthy();
    const note = dialog.querySelector(".conv-share-group").textContent;
    expect(note).toContain("Several people can join with this code");
    expect(note).toContain("can read what was said before they came");
    expect(note).toContain("You can remove a person under People.");
  });

  it("without the flag the share dialog is as it was", () => {
    renderWithProviders(<ShareCodeModal open onClose={() => {}} code="ABC234" expiresAt={null} />, {
      preloadedState: { flags: flagsState({}) },
    });
    const dialog = screen.getByRole("dialog", { name: "Join on another phone" });
    expect(dialog.querySelector(".conv-qr")).toBeNull();
    expect(within(dialog).queryByRole("img", { name: /QR code/ })).toBeNull();
    expect(dialog.querySelector(".conv-share-group")).toBeNull();
  });

  const FULL = "This conversation is full right now. Try again when someone has left, or ask the person who invited you.";
  const TOO_MANY = "Too many people have joined this conversation in a short time. Wait a few minutes and try again.";
  const REMOVED = "The host removed you from this conversation, so you cannot join it again.";
  const OTHER = "You cannot join this conversation. Ask the person who invited you.";
  it.each([
    // the server's word decides (R53-W2), whatever the sentence says
    ["Diese Unterhaltung ist voll", "group_full", FULL],
    ["Sie wurden entfernt", "removed", REMOVED],
    ["This conversation is full", "removed", REMOVED],
    // no place now, and too many new people lately, are two things with two sentences (R56-A1)
    ["Too many people have joined this conversation in a short time. Try again in a few minutes.", "group_member_limit", TOO_MANY],
    ["This conversation is full", "group_member_limit", TOO_MANY],
    // a page reads the word: a server's sentence for the bound, without its word, is not guessed at
    ["Too many people have joined this conversation in a short time. Try again in a few minutes.", undefined, OTHER],
    // a server from before the word: its two sentences, exactly
    ["This conversation is full", undefined, FULL],
    ["You were removed from this conversation", undefined, REMOVED],
    // any other refusal is not called a removal, and a sentence that only contains "full" is not "full"
    ["Forbidden", undefined, OTHER],
    ["Your account is not in full standing", undefined, OTHER],
    ["Something new", "a_new_reason", OTHER],
  ])("a right code that is refused says why (%s, %s)", async (detail, code, shown) => {
    api.joinError = Object.assign(new Error(detail), { status: 403, body: { detail, ...(code ? { code } : {}) } });
    renderWithProviders(<JoinPage />, { route: "/join" });
    fireEvent.change(screen.getByLabelText("Code from the other phone"), { target: { value: "ABC234" } });
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Riley" } });
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(await screen.findByText(shown)).toBeTruthy();
  });
});
