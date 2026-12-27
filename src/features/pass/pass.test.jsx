/**
 * Communication Pass (Deaf-first WP10, TM-PASS-001…003, flag `communication_pass`): a card a
 * person writes to show someone how to communicate with them. Shown large, copied as text, saved
 * as a picture; kept on the device for when the connection is gone, and removed at sign-out.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import PassPage from "./PassPage";
import { LIMITS, METHODS, REQUESTS, cardSections, cardShowText, cardText, cleanCard, emptyCard, isEmptyCard, tidy } from "./passText";
import { PASS_CACHE_KEY, clearPassCache, readPassCache, writePassCache } from "./passCache";
import { IMAGE_WIDTH, layoutCard, wrapLine } from "./passImage";
import { ACCOUNT_COPY_KEYS, PERSONAL_DEVICE_KEYS, clearAccountCopies, clearPersonalDeviceData } from "../account/deviceOwner";
import { PHRASES_CACHE_KEY } from "../speakingForMe/phraseCache";
import { LAST_SETUP_KEY } from "../conversation/setup";
import { FEATURES, availableFeatures } from "../registry/features";
import { searchFeatures } from "../registry/match";
import { noAuthLayoutPages, isRemotePyOptionalPath } from "../../config/layoutConfig";
import { envDefaults, FLAG_NAMES } from "../../config/flags";
import ShareCodeModal from "../conversation/components/ShareCodeModal";

const api = vi.hoisted(() => ({ stored: null, fail: null, calls: [], conversation: [] }));
vi.mock("./api", () => {
  const failure = () => Object.assign(new Error(api.fail.message || "Network error"), { status: api.fail.status || 0 });
  const reply = () => ({
    card: api.stored || { version: 1, name: "", methods: [], requests: [], lines: [] },
    updated_at: api.stored ? "2026-12-24T10:00:00Z" : null,
    saved: Boolean(api.stored),
  });
  return {
    getPass: () => {
      api.calls.push(["get"]);
      return api.fail ? Promise.reject(failure()) : Promise.resolve(reply());
    },
    savePass: (card) => {
      api.calls.push(["save", card]);
      if (api.fail) return Promise.reject(failure());
      const empty = !(card.name || card.methods.length || card.requests.length || card.lines.length);
      api.stored = empty ? null : card;
      return Promise.resolve(reply());
    },
    deletePass: () => {
      api.calls.push(["delete"]);
      if (api.fail) return Promise.reject(failure());
      api.stored = null;
      return Promise.resolve(null);
    },
  };
});
vi.mock("../conversation/api", () => ({
  createConversation: (body) => {
    api.conversation.push(body);
    return api.fail
      ? Promise.reject(new Error("Network error"))
      : Promise.resolve({ id: "c-1", join_code: "ABC234", join_code_expires_at: "2026-12-24T10:30:00Z" });
  },
}));
const navigated = vi.hoisted(() => []);
vi.mock("react-router-dom", async (original) => ({
  ...(await original()),
  useNavigate: () => (path, options) => navigated.push([path, options]),
}));

const CARD = {
  version: 1,
  name: "Dana",
  methods: ["typing", "captions"],
  requests: ["face_me", "write_it_down"],
  lines: ["Tap my shoulder to get my attention."],
};
const ME = { status: "authenticated", user: { id: "u-1", orgs: [] } };
const called = (name) => api.calls.filter((c) => c[0] === name).map((c) => c.slice(1));

function page({ flags = { communication_pass: true, conversation_v2: true }, apiAuth = ME } = {}) {
  return renderWithProviders(<PassPage />, { preloadedState: { flags: flagsState(flags), apiAuth } });
}
const card = () => screen.getByRole("article", { name: "How to communicate with me" });

beforeEach(() => {
  localStorage.clear();
  api.stored = null;
  api.fail = null;
  api.calls = [];
  api.conversation = [];
  navigated.length = 0;
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("what a card says", () => {
  it("keeps only what the schema names, in the page's order", () => {
    expect(
      cleanCard({
        name: "  Dana   Reyes ",
        methods: ["captions", "telepathy", "typing", "typing"],
        requests: "face_me",
        lines: ["  one  ", "", 5, "two\nlines", "x".repeat(200), "3", "4", "5", "6", "7"],
        allergies: "penicillin",
        diagnosis: "x",
      })
    ).toEqual({
      version: 1,
      name: "Dana Reyes",
      methods: ["typing", "captions"],
      requests: [],
      lines: ["one", "two lines", "x".repeat(LIMITS.line), "3", "4", "5"],
    });
    expect(cleanCard(null)).toEqual(emptyCard());
    expect(isEmptyCard({ name: " ", lines: ["", "  "] })).toBe(true);
    expect(isEmptyCard({ methods: ["speech"] })).toBe(false);
  });

  it("takes out what is not text, and counts characters, not bytes", () => {
    expect(tidy("Dana\u202eseyeR\u2066", 60)).toBe("Dana seyeR");
    expect(tidy("a\tb\u0000c", 60)).toBe("a b c");
    expect(Array.from(tidy("\u{1F44B}".repeat(70), 60))).toHaveLength(60);
    expect(tidy(7, 60)).toBe("");
    // R51-A1: the Arabic letter mark and a byte-order mark are not text; a line that shows
    // nothing is no line, and a joiner inside a word stays.
    expect(tidy("Dana\u061cR", 60)).toBe("Dana R");
    expect(tidy("\ufeffDana", 60)).toBe("Dana");
    expect(tidy("\u200b\u200b \u2060\u00ad", 200)).toBe("");
    expect(tidy("a\u200db", 60)).toBe("a\u200db");
  });

  it("has no health field and no sentence about why", () => {
    const everything = JSON.stringify([METHODS, REQUESTS, Object.keys(emptyCard())]).toLowerCase();
    for (const word of ["deaf", "hearing", "diagnos", "medical", "allerg", "medication", "disab", "emergency", "condition"]) {
      expect(everything).not.toContain(word);
    }
    expect(Object.keys(emptyCard())).toEqual(["version", "name", "methods", "requests", "lines"]);
    // the same lists as the server's (app/services/comm_pass.py)
    expect(METHODS.map((m) => m.id)).toEqual(["typing", "captions", "signing", "lip_reading", "writing", "speech", "interpreter"]);
    expect(REQUESTS.map((r) => r.id)).toEqual([
      "face_me", "speak_clearly", "slower", "one_at_a_time", "get_attention", "write_it_down", "quiet_place", "be_patient",
    ]);
    expect(LIMITS).toEqual({ name: 60, lines: 6, line: 140 });
  });

  it("is the same sentences as text, large and on the page", () => {
    const s = cardSections(CARD);
    expect(s.name).toBe("My name is Dana.");
    expect(s.methods).toEqual(["I type on my phone.", "I read captions of what you say."]);
    expect(s.requests).toEqual(["Please face me when you speak.", "Please write down what is important."]);
    expect(cardText(CARD)).toBe(
      [
        "How to communicate with me",
        "My name is Dana.",
        "",
        "How I communicate:",
        "- I type on my phone.",
        "- I read captions of what you say.",
        "",
        "What helps me:",
        "- Please face me when you speak.",
        "- Please write down what is important.",
        "",
        "Tap my shoulder to get my attention.",
      ].join("\n")
    );
    expect(cardShowText(CARD)).toBe(
      [
        "My name is Dana.",
        "",
        "I type on my phone.",
        "I read captions of what you say.",
        "",
        "Please face me when you speak.",
        "Please write down what is important.",
        "",
        "Tap my shoulder to get my attention.",
      ].join("\n")
    );
    // a card with one thing on it has no empty headings
    expect(cardText({ lines: ["Only this."] })).toBe("How to communicate with me\n\nOnly this.");
    expect(cardShowText({ lines: ["Only this."] })).toBe("Only this.");
  });
});

describe("the picture", () => {
  const measure = (text, style) => Array.from(text).length * style.size * 0.5;

  it("wraps at spaces and never cuts a word off", () => {
    const m = (text) => text.length * 10;
    expect(wrapLine("one two three four", 90, m)).toEqual(["one two", "three", "four"]);
    expect(wrapLine("abcdefghijklmnopqrstuvwxyz", 100, m)).toEqual(["abcdefghij", "klmnopqrst", "uvwxyz"]);
    expect(wrapLine("go abcdefghijklmno", 100, m).join("")).toBe("goabcdefghijklmno");
    expect(wrapLine("", 100, m)).toEqual([]);
  });

  it("puts every sentence inside the picture, in order, with nothing over anything", () => {
    const full = {
      name: "D".repeat(60),
      methods: METHODS.map((m) => m.id),
      requests: REQUESTS.map((r) => r.id),
      lines: Array.from({ length: 6 }, (_, i) => `${i} ${"word ".repeat(27)}`.trim()),
    };
    const sections = cardSections(full);
    const layout = layoutCard(sections, measure);
    expect(layout.width).toBe(IMAGE_WIDTH);
    const text = layout.rows.filter((r) => r.kind !== "bullet");
    for (const row of text) {
      expect(row.x).toBeGreaterThanOrEqual(80);
      expect(row.x + measure(row.text, row.style)).toBeLessThanOrEqual(IMAGE_WIDTH - 80);
      expect(row.y).toBeGreaterThan(80);
      expect(row.y).toBeLessThan(layout.height - 80 + 1);
    }
    // each line is below the one before by at least its own size
    for (let i = 1; i < text.length; i += 1) expect(text[i].y - text[i - 1].y).toBeGreaterThanOrEqual(text[i].style.size);
    // every word of the card is in the picture, in order
    const drawn = text.map((r) => r.text).join(" ").replace(/\s+/g, " ");
    const meant = [sections.title, sections.name, sections.methodsTitle, ...sections.methods, sections.requestsTitle, ...sections.requests, ...sections.lines]
      .join(" ")
      .replace(/\s+/g, " ");
    expect(drawn.replace(/ /g, "")).toBe(meant.replace(/ /g, ""));
    expect(layout.rows.filter((r) => r.kind === "bullet")).toHaveLength(15);
    // a small card is a small picture
    expect(layoutCard(cardSections({ lines: ["Hello."] }), measure).height).toBeLessThan(400);
  });
});

describe("the copy kept on the device", () => {
  it("is read for its own account only, and goes at sign-out and when the session is refused", () => {
    writePassCache({ user: "u-1", card: CARD, updatedAt: "2026-12-24T10:00:00Z" });
    expect(readPassCache({ user: "u-1" })).toEqual({ card: CARD, updatedAt: "2026-12-24T10:00:00Z" });
    expect(readPassCache({ user: "u-2" })).toBeNull();
    // without a connection the account cannot be named: the device's session is the test
    expect(readPassCache({})?.card).toEqual(CARD);

    expect(PERSONAL_DEVICE_KEYS).toContain(PASS_CACHE_KEY);
    clearPersonalDeviceData();
    expect(localStorage.getItem(PASS_CACHE_KEY)).toBeNull();

    // R48-W2: a refused session removes the account's copies at once, and only those
    writePassCache({ user: "u-1", card: CARD });
    localStorage.setItem(PHRASES_CACHE_KEY, JSON.stringify({ v: 1, items: [] }));
    localStorage.setItem(LAST_SETUP_KEY, JSON.stringify({ role: "primary", mode: "same_device" }));
    // (WP15 added the account's last-known flags, tm_flags_last: names with true or false.)
    expect(ACCOUNT_COPY_KEYS).toEqual([PHRASES_CACHE_KEY, PASS_CACHE_KEY, "tm_flags_last"]);
    clearAccountCopies();
    expect(localStorage.getItem(PASS_CACHE_KEY)).toBeNull();
    expect(localStorage.getItem(PHRASES_CACHE_KEY)).toBeNull();
    expect(localStorage.getItem(LAST_SETUP_KEY)).not.toBeNull();
  });

  it("ignores what is not a kept card", () => {
    for (const raw of ["not json", "null", '{"v":2,"card":{}}', '{"v":1}', '{"v":1,"card":"x"}']) {
      localStorage.setItem(PASS_CACHE_KEY, raw);
      expect(readPassCache({})).toBeNull();
    }
    clearPassCache();
    expect(localStorage.getItem(PASS_CACHE_KEY)).toBeNull();
  });
});

describe("where it is listed", () => {
  it("is a flag that is off unless turned on, a page without the classic connection, and a registry feature", () => {
    expect(FLAG_NAMES).toContain("communication_pass");
    expect(envDefaults({}).communication_pass).toBe(false);
    expect(envDefaults({ VITE_FLAG_COMMUNICATION_PASS: "true" }).communication_pass).toBe(true);
    expect(noAuthLayoutPages).toContain("pass");
    expect(isRemotePyOptionalPath("/pass")).toBe(true);
    const feature = FEATURES.find((f) => f.id === "communication-pass");
    expect(feature).toMatchObject({ route: "/pass", flag: "communication_pass", destination: "communicate" });
    const without = { conversation_v2: true, show_text: true, phrase_board: true };
    const withIt = { conversation_v2: true, communication_pass: true };
    expect(availableFeatures(without).map((f) => f.id)).not.toContain("communication-pass");
    expect(searchFeatures("communication pass", without).map((r) => r.feature.id)).not.toContain("communication-pass");
    expect(searchFeatures("communication pass", withIt)[0]?.feature.id).toBe("communication-pass");
    expect(searchFeatures("tell someone how to talk to me", withIt)[0]?.feature.id).toBe("communication-pass");
  });
});

describe("the page", () => {
  it("is the not-found page while the flag is off, and asks for nothing", async () => {
    page({ flags: { communication_pass: false } });
    await waitFor(() => expect(document.body.textContent).toMatch(/404|not found|can.t find|does not exist/i));
    expect(api.calls).toEqual([]);
    expect(screen.queryByRole("heading", { name: "Communication Pass" })).toBeNull();
  });

  it("signed out: says the card is kept with an account, asks for nothing and reads nothing kept", async () => {
    writePassCache({ user: "u-1", card: CARD });
    page({ apiAuth: { status: "unavailable", user: null } });
    expect(await screen.findByRole("heading", { name: "Communication Pass" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Log in to make your card" }).getAttribute("href")).toBe("/login");
    expect(screen.getByRole("link", { name: "Create an account" }).getAttribute("href")).toBe("/signup");
    expect(api.calls).toEqual([]);
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.queryByText(/Dana/)).toBeNull();
  });

  it("with no card yet: the form, where everything is optional, and a save shows the card", async () => {
    page();
    const name = await screen.findByRole("textbox", { name: "Your name, if you want it on the card" });
    expect(called("get")).toHaveLength(1);
    expect(screen.getByText(/nothing here asks about your health or your hearing/)).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "How I communicate" })).getAllByRole("checkbox")).toHaveLength(7);
    expect(within(screen.getByRole("group", { name: "What helps me" })).getAllByRole("checkbox")).toHaveLength(8);
    const save = screen.getByRole("button", { name: "Save my card" });
    expect(save.disabled).toBe(true); // nothing to save yet
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();

    fireEvent.change(name, { target: { value: "Dana" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "I type on my phone." }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Please face me when you speak." }));
    fireEvent.change(screen.getByRole("textbox", { name: "Line 1" }), { target: { value: "  Tap my shoulder.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Add a line" }));
    expect(screen.getByRole("textbox", { name: "Line 2" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save my card" }));

    await waitFor(() => expect(card()).toBeTruthy());
    expect(called("save")).toEqual([
      [{ version: 1, name: "Dana", methods: ["typing"], requests: ["face_me"], lines: ["Tap my shoulder."] }],
    ]);
    expect(within(card()).getByText("My name is Dana.")).toBeTruthy();
    expect(within(card()).getByText("I type on my phone.")).toBeTruthy();
    expect(within(card()).getByText("Tap my shoulder.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Your card is saved.");
    // kept for when the connection is gone
    expect(readPassCache({ user: "u-1" }).card.name).toBe("Dana");
  });

  it("at most six lines of one's own, and removing a line keeps the others", async () => {
    page();
    await screen.findByRole("textbox", { name: "Line 1" });
    for (let i = 0; i < 5; i += 1) fireEvent.click(screen.getByRole("button", { name: "Add a line" }));
    expect(screen.getAllByRole("textbox", { name: /^Line \d$/ })).toHaveLength(6);
    expect(screen.queryByRole("button", { name: "Add a line" })).toBeNull();
    screen.getAllByRole("textbox", { name: /^Line \d$/ }).forEach((box, i) => fireEvent.change(box, { target: { value: `L${i + 1}` } }));
    fireEvent.click(screen.getByRole("button", { name: "Remove line 2" }));
    expect(screen.getAllByRole("textbox", { name: /^Line \d$/ }).map((b) => b.value)).toEqual(["L1", "L3", "L4", "L5", "L6"]);
    expect(screen.getByRole("textbox", { name: "Line 1" }).maxLength).toBe(140);
    expect(screen.getByRole("textbox", { name: "Your name, if you want it on the card" }).maxLength).toBe(60);
  });

  it("a save that fails keeps what was typed and says so", async () => {
    page();
    const name = await screen.findByRole("textbox", { name: "Your name, if you want it on the card" });
    fireEvent.change(name, { target: { value: "Dana" } });
    api.fail = { status: 0 };
    fireEvent.click(screen.getByRole("button", { name: "Save my card" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/could not be saved.*What you typed is still here/);
    expect(screen.getByRole("textbox", { name: "Your name, if you want it on the card" }).value).toBe("Dana");
    expect(localStorage.getItem(PASS_CACHE_KEY)).toBeNull();
    api.fail = null;
    // The button's name has "loading" in it until its busy mark is gone, which can be a moment
    // after the message: wait for the button, do not look for it at once.
    fireEvent.click(await screen.findByRole("button", { name: "Save my card" }));
    await waitFor(() => expect(card()).toBeTruthy());
  });

  it("with a card: shows it, large on the screen without a way to rewrite it there", async () => {
    api.stored = CARD;
    page();
    await waitFor(() => expect(card()).toBeTruthy());
    expect(within(card()).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "I type on my phone.",
      "I read captions of what you say.",
      "Please face me when you speak.",
      "Please write down what is important.",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Show it large" }));
    const large = screen.getByRole("dialog", { name: "Communication Pass" });
    expect(large.querySelector(".tm-show__words").textContent).toBe(cardShowText(CARD));
    expect(within(large).queryByRole("button", { name: "Change the words" })).toBeNull();
    expect(within(large).queryByRole("textbox")).toBeNull();
    fireEvent.click(within(large).getByRole("button", { name: /Back/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
    // showing it asked the server for nothing more
    expect(api.calls).toEqual([["get"]]);
  });

  it("copies the card as text, and puts the text on the page where copying is not possible", async () => {
    api.stored = CARD;
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    page();
    await waitFor(() => expect(card()).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Copy as text" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^Copied\./));
    expect(writeText).toHaveBeenCalledWith(cardText(CARD));
    expect(screen.queryByRole("textbox", { name: "Your card as text" })).toBeNull();

    writeText.mockImplementation(() => Promise.reject(new Error("denied")));
    fireEvent.click(screen.getByRole("button", { name: "Copy as text" }));
    const box = await screen.findByRole("textbox", { name: "Your card as text" });
    expect(box.value).toBe(cardText(CARD));
    expect(box.readOnly).toBe(true);
    expect(screen.getByRole("status").textContent).toMatch(/Copying did not work here/);
    delete navigator.clipboard;
  });

  it("says so when the picture cannot be made on this device", async () => {
    api.stored = CARD;
    page();
    await waitFor(() => expect(card()).toBeTruthy());
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => null);
    fireEvent.click(screen.getByRole("button", { name: "Save as a picture" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/could not be made on this device/));
  });

  it("changing the card starts from what is on it; Cancel changes nothing", async () => {
    api.stored = CARD;
    page();
    await waitFor(() => expect(card()).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Change my card" }));
    const name = screen.getByRole("textbox", { name: "Your name, if you want it on the card" });
    expect(name.value).toBe("Dana");
    expect(screen.getByRole("checkbox", { name: "I type on my phone." }).checked).toBe(true);
    expect(screen.getByRole("checkbox", { name: "I use sign language." }).checked).toBe(false);
    fireEvent.change(name, { target: { value: "Someone else" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(within(card()).getByText("My name is Dana.")).toBeTruthy();
    expect(called("save")).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Change my card" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "I use sign language." }));
    fireEvent.click(screen.getByRole("button", { name: "Save my card" }));
    await waitFor(() => expect(within(card()).getByText("I use sign language.")).toBeTruthy());
    expect(called("save")[0][0].methods).toEqual(["typing", "captions", "signing"]);
  });

  it("deleting asks first, then removes the card from the account and the device", async () => {
    api.stored = CARD;
    page();
    await waitFor(() => expect(card()).toBeTruthy());
    expect(localStorage.getItem(PASS_CACHE_KEY)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete my card" }));
    expect(called("delete")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(card()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete my card" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete it" }));
    await screen.findByRole("textbox", { name: "Your name, if you want it on the card" });
    expect(called("delete")).toHaveLength(1);
    expect(localStorage.getItem(PASS_CACHE_KEY)).toBeNull();
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/Your card is deleted/);
  });

  it("without a connection: the kept card is shown, said to be the kept one, and cannot be changed", async () => {
    writePassCache({ user: "u-1", card: CARD, updatedAt: "2026-12-24T10:00:00Z" });
    api.fail = { status: 0 };
    page();
    await waitFor(() => expect(card()).toBeTruthy());
    expect(screen.getByText("This is the card kept on this device. It could not be loaded just now.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show it large" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy as text" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change my card" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete my card" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Start a conversation and show the code" })).toBeNull();
    // when the server answers again, its card replaces the kept one
    api.fail = null;
    api.stored = { ...CARD, name: "Dana R." };
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(card()).getByText("My name is Dana R.")).toBeTruthy());
    expect(screen.queryByText(/kept on this device/)).toBeNull();
    expect(screen.getByRole("button", { name: "Change my card" })).toBeTruthy();
  });

  it("the connection goes while the card is open: it is said, and changing and deleting are not offered (R97, P2)", async () => {
    let online = true;
    vi.spyOn(window.navigator, "onLine", "get").mockImplementation(() => online);
    const network = (is) => {
      online = is;
      act(() => { window.dispatchEvent(new Event(is ? "online" : "offline")); });
    };
    api.stored = CARD;
    page();
    await screen.findByRole("button", { name: "Change my card" });
    expect(screen.queryByText(/kept on this device/)).toBeNull();
    network(false);
    expect(screen.getByText(/No internet connection\. This is the card kept on this device/).closest("[aria-live]")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change my card" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete my card" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Start a conversation/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("button", { name: "Show it large" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Copy as text" })).toBeEnabled();
    network(true);
    expect(screen.queryByText(/kept on this device/)).toBeNull();
    // What is being written stays when the connection goes.
    fireEvent.click(screen.getByRole("button", { name: "Change my card" }));
    const boxes = screen.getAllByRole("textbox").length;
    network(false);
    expect(screen.getAllByRole("textbox")).toHaveLength(boxes);
    expect(called("get")).toHaveLength(1);
  });

  it("a page opened without a connection loads the card by itself when it is back", async () => {
    writePassCache({ user: "u-1", card: CARD, updatedAt: "2026-12-24T10:00:00Z" });
    let online = false;
    vi.spyOn(window.navigator, "onLine", "get").mockImplementation(() => online);
    api.fail = { status: 0 };
    page();
    await screen.findByText(/No internet connection\. This is the card/);
    api.fail = null;
    api.stored = CARD;
    online = true;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(await screen.findByRole("button", { name: "Change my card" })).toBeTruthy();
  });

  it("a refusal never shows the kept card, and another account's kept card is never shown", async () => {
    writePassCache({ user: "u-1", card: CARD });
    api.fail = { status: 404, message: "Not Found" };
    const first = page();
    expect(await screen.findByText("Your card could not be loaded.")).toBeTruthy();
    expect(screen.queryByRole("article")).toBeNull();
    // R51-W4: the server answered no; the page does not blame the connection.
    expect(screen.getByText(/The server answered, but did not give your card/)).toBeTruthy();
    expect(screen.queryByText("Check your connection and try again.")).toBeNull();
    first.unmount();

    api.fail = { status: 0 };
    page({ apiAuth: { status: "authenticated", user: { id: "u-2", orgs: [] } } });
    expect(await screen.findByText("Your card could not be loaded.")).toBeTruthy();
    expect(screen.getByText("Check your connection and try again.")).toBeTruthy();
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.queryByText(/Dana/)).toBeNull();
  });

  it("Talk on their phone starts a new two-phone conversation and opens it with its code", async () => {
    api.stored = CARD;
    page();
    await waitFor(() => expect(card()).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Start a conversation and show the code" }));
    await waitFor(() => expect(navigated).toHaveLength(1));
    expect(api.conversation).toEqual([{ mode: "two_device", owner_role: "primary", settings: { plain_language: false } }]);
    expect(navigated[0]).toEqual(["/conversation/c-1", { state: { joinCode: "ABC234", expiresAt: "2026-12-24T10:30:00Z" } }]);
    // nothing of the card went with it
    expect(JSON.stringify(api.conversation)).not.toContain("Dana");
    // and the last setup this device remembers was not changed
    expect(localStorage.getItem(LAST_SETUP_KEY)).toBeNull();
  });

  it("without conversations there is no Talk on their phone", async () => {
    api.stored = CARD;
    page({ flags: { communication_pass: true, conversation_v2: false } });
    await waitFor(() => expect(card()).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Start a conversation and show the code" })).toBeNull();
  });
});

describe("the code of a conversation as a QR code", () => {
  const modal = (flags) =>
    renderWithProviders(<ShareCodeModal open onClose={() => {}} code="ABC234" expiresAt="2026-12-24T10:30:00Z" />, {
      preloadedState: { flags: flagsState(flags) },
    });

  it("is there with the flag, as a picture with a name, next to the code and the link in words", async () => {
    modal({ communication_pass: true });
    const qr = await screen.findByRole("img", { name: /^QR code for the link .*\/c\/ABC234$/ });
    expect(qr.querySelector("svg")).not.toBeNull();
    expect(screen.getByText("ABC234")).toBeTruthy();
  });

  it("is not there without the flag", async () => {
    modal({ communication_pass: false });
    expect(await screen.findByText("ABC234")).toBeTruthy();
    expect(screen.queryByRole("img", { name: /QR code/ })).toBeNull();
  });
});
