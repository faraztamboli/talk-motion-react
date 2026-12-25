/**
 * Phrase board and quick requests (Deaf-first WP9, TM-COMM-008, TM-PHR-001…004, flag
 * `phrase_board`): large tiles, favourites first, sets, search, a person's own order and
 * categories, the board kept on the device for when the connection is gone, and the page of its
 * own that shows a phrase large. With the flag off the board is as it was.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import PhraseBoard from "./PhraseBoard";
import PhraseManager from "./PhraseManager";
import PhrasesPage from "./PhrasesPage";
import QuickRequests from "../conversation/components/QuickRequests";
import useQuickPhrases, { categoryKey, groupPhrases, plain, repairPhrases, searchPhrases } from "./useQuickPhrases";
import { BUILTIN_PHRASES_CACHE_KEY, PHRASES_CACHE_KEY, readPhraseCache, writePhraseCache } from "./phraseCache";
import { PERSONAL_DEVICE_KEYS, clearPersonalDeviceData } from "../account/deviceOwner";
import { FEATURES } from "../registry/features";
import { noAuthLayoutPages, isRemotePyOptionalPath } from "../../config/layoutConfig";
import { envDefaults, FLAG_NAMES } from "../../config/flags";

const api = vi.hoisted(() => ({
  items: [],
  fail: null,
  calls: [],
}));
vi.mock("./api", () => {
  const record = (name) => (...args) => {
    api.calls.push([name, ...args]);
    return Promise.resolve({});
  };
  return {
    listPhrases: (options) => {
      api.calls.push(["listPhrases", options]);
      return api.fail ? Promise.reject(new Error(api.fail)) : Promise.resolve({ items: api.items });
    },
    addPhrase: record("addPhrase"),
    editPhrase: record("editPhrase"),
    removePhrase: record("removePhrase"),
    restorePhrases: record("restorePhrases"),
    setFavourite: record("setFavourite"),
    orderPhrases: record("orderPhrases"),
    usualOrder: record("usualOrder"),
    renameSet: record("renameSet"),
  };
});

const REQUESTS = [
  { id: "r1", phrase_set: "repair", text: "Could you say that again, please?", label: "Say it again", own: false, favourite: false },
  { id: "r2", phrase_set: "repair", text: "Please speak more slowly.", label: "Slower", own: false, favourite: false },
  { id: "r3", phrase_set: "repair", text: "Could you write that down, please?", label: "Write it down", own: false, favourite: false },
];
const BOARD = [
  { id: "m1", phrase_set: "mine", text: "My name is Dana.", label: null, own: true, favourite: false },
  { id: "m2", phrase_set: "mine", text: "I use a wheelchair.", label: null, own: true, favourite: true },
  ...REQUESTS,
  { id: "g1", phrase_set: "general", text: "Yes.", label: null, own: false, favourite: false },
  { id: "g2", phrase_set: "general", text: "Thank you.", label: null, own: false, favourite: true },
  { id: "e1", phrase_set: "Eating out", text: "A table for two, please. Café.", label: null, own: true, favourite: false },
];
const called = (name) => api.calls.filter((c) => c[0] === name).map((c) => c.slice(1));

beforeEach(() => {
  localStorage.clear();
  api.items = BOARD;
  api.fail = null;
  api.calls = [];
});
afterEach(() => localStorage.clear());

describe("helpers", () => {
  it("a typed category that names a built-in set is that set", () => {
    expect(categoryKey("Doctor")).toBe("doctor");
    expect(categoryKey("  my   phrases ")).toBe("mine");
    expect(categoryKey("Quick requests")).toBe("repair");
    expect(categoryKey(" Eating   out ")).toBe("Eating out");
    expect(categoryKey("")).toBe("");
  });

  it("search finds every word, whatever the case, accents or punctuation, in words, label and set", () => {
    expect(plain("Café, please!")).toBe("cafe please");
    expect(searchPhrases(BOARD, "cafe TABLE").map((p) => p.id)).toEqual(["e1"]);
    expect(searchPhrases(BOARD, "slower").map((p) => p.id)).toEqual(["r2"]); // the label
    expect(searchPhrases(BOARD, "eating").map((p) => p.id)).toEqual(["e1"]); // the set's name
    expect(searchPhrases(BOARD, "zebra")).toEqual([]);
    expect(searchPhrases(BOARD, "   ")).toBe(BOARD);
  });

  it("the quick requests are the 'repair' set, in the order they came", () => {
    expect(repairPhrases(BOARD).map((p) => p.id)).toEqual(["r1", "r2", "r3"]);
    expect(groupPhrases(BOARD).map((g) => g.label)).toEqual(["My phrases", "Quick requests", "Everyday", "Eating out"]);
  });

  it("the flag is off unless the build says otherwise, and the page is registered", () => {
    expect(FLAG_NAMES).toContain("phrase_board");
    expect(envDefaults({}).phrase_board).toBe(false);
    expect(envDefaults({ VITE_FLAG_PHRASE_BOARD: "true" }).phrase_board).toBe(true);
    const feature = FEATURES.find((f) => f.id === "phrase-board");
    expect(feature).toMatchObject({ route: "/phrases", flag: "phrase_board", destination: "communicate" });
    expect(noAuthLayoutPages).toContain("phrases");
    expect(isRemotePyOptionalPath("/phrases")).toBe(true);
  });
});

describe("the board kept on this device", () => {
  it("keeps a signed-in person's board and the built-in board apart", () => {
    writePhraseCache({ signedIn: true }, BOARD);
    writePhraseCache({ signedIn: false }, BOARD);
    expect(readPhraseCache({ signedIn: true }).map((p) => p.id)).toEqual(BOARD.map((p) => p.id));
    // signed out: nobody's own phrases, whatever was handed in
    const builtIn = readPhraseCache({ signedIn: false });
    expect(builtIn.some((p) => p.own)).toBe(false);
    expect(builtIn.map((p) => p.id)).toEqual(["r1", "r2", "r3", "g1", "g2"]);
    expect(localStorage.getItem(BUILTIN_PHRASES_CACHE_KEY)).not.toContain("Dana");
  });

  it("keeps only what the board shows", () => {
    writePhraseCache({ signedIn: true }, [{ ...BOARD[0], use_count: 9, secret: "x", created_at: "2026-01-01" }]);
    expect(JSON.parse(localStorage.getItem(PHRASES_CACHE_KEY)).items).toEqual([
      { id: "m1", phrase_set: "mine", text: "My name is Dana.", own: true, label: null, favourite: false },
    ]);
  });

  it("is nothing when there is none, or when what is there is not a board", () => {
    expect(readPhraseCache({ signedIn: true })).toBeNull();
    for (const bad of ["{", "[]", '{"v":2,"items":[{"id":"a","text":"b"}]}', '{"v":1,"items":"no"}', '{"v":1,"items":[{"id":1}]}']) {
      localStorage.setItem(PHRASES_CACHE_KEY, bad);
      expect(readPhraseCache({ signedIn: true })).toBeNull();
    }
  });

  it("goes with the person: signing out removes their board, not the built-in one (R-1)", () => {
    expect(PERSONAL_DEVICE_KEYS).toContain(PHRASES_CACHE_KEY);
    expect(PERSONAL_DEVICE_KEYS).not.toContain(BUILTIN_PHRASES_CACHE_KEY);
    writePhraseCache({ signedIn: true }, BOARD);
    writePhraseCache({ signedIn: false }, BOARD);
    clearPersonalDeviceData();
    expect(localStorage.getItem(PHRASES_CACHE_KEY)).toBeNull();
    expect(localStorage.getItem(BUILTIN_PHRASES_CACHE_KEY)).not.toBeNull();
  });

  it("does not break the board when the device keeps nothing", () => {
    const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
    expect(() => writePhraseCache({ signedIn: true }, BOARD, blocked)).not.toThrow();
    expect(readPhraseCache({ signedIn: true }, blocked)).toBeNull();
  });
});

describe("loading the phrases", () => {
  it("asks as before when nothing new is wanted, and keeps nothing on the device", async () => {
    const { result } = renderHook(() => useQuickPhrases({ signedIn: true }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(called("listPhrases")).toEqual([[{ signedIn: true }]]);
    expect(localStorage.length).toBe(0);
    expect(result.current.fromDevice).toBe(false);
  });

  it("asks for the quick requests and keeps the board when told to", async () => {
    const { result } = renderHook(() => useQuickPhrases({ signedIn: true, repair: true, keep: true }));
    await waitFor(() => expect(result.current.items).toHaveLength(BOARD.length));
    expect(called("listPhrases")).toEqual([[{ signedIn: true, repair: true }]]);
    expect(readPhraseCache({ signedIn: true })).toHaveLength(BOARD.length);
  });

  it("shows the kept board when it cannot be loaded, and says so", async () => {
    writePhraseCache({ signedIn: true }, BOARD);
    api.fail = "Failed to fetch";
    const { result } = renderHook(() => useQuickPhrases({ signedIn: true, repair: true, keep: true }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items.map((p) => p.id)).toEqual(BOARD.map((p) => p.id));
    expect(result.current.fromDevice).toBe(true);
    expect(result.current.error).toBe("Failed to fetch");
    // loaded again later: the fresh board, no longer the kept one
    api.fail = null;
    api.items = BOARD.slice(0, 2);
    await act(() => result.current.reload());
    expect(result.current.items).toHaveLength(2);
    expect(result.current.fromDevice).toBe(false);
  });

  it("a signed-out device never shows the kept board of the person who was signed in", async () => {
    writePhraseCache({ signedIn: true }, BOARD);
    api.fail = "Failed to fetch";
    const { result } = renderHook(() => useQuickPhrases({ signedIn: false, repair: true, keep: true }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items).toEqual([]);
    expect(result.current.fromDevice).toBe(false);
  });

  it("when who is asking changes, the board on the screen does not stay", async () => {
    const { result, rerender } = renderHook((props) => useQuickPhrases(props), {
      initialProps: { signedIn: true, repair: true, keep: true },
    });
    await waitFor(() => expect(result.current.items).toHaveLength(BOARD.length));
    api.fail = "Failed to fetch";
    rerender({ signedIn: false, repair: true, keep: true });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items.some((p) => p.own)).toBe(false);
    expect(result.current.items).toEqual([]);
  });

  it("asks again when the quick requests are switched on later (a guest's device learns it from the conversation)", async () => {
    const { result, rerender } = renderHook((props) => useQuickPhrases(props), { initialProps: { signedIn: false, repair: false } });
    await waitFor(() => expect(result.current.loading).toBe(false));
    rerender({ signedIn: false, repair: true });
    await waitFor(() => expect(called("listPhrases")).toHaveLength(2));
    expect(called("listPhrases")[1]).toEqual([{ signedIn: false, repair: true }]);
  });
});

describe("the larger board", () => {
  const board = (props = {}) => {
    const onSpeak = vi.fn();
    renderWithProviders(<PhraseBoard large phrases={BOARD} onSpeak={onSpeak} {...props} />);
    return onSpeak;
  };
  const tiles = () => within(document.querySelector(".sfm-tiles")).getAllByRole("button").map((b) => b.textContent.trim());
  const sets = () => screen.getByRole("group", { name: "Phrase sets" });

  it("opens on the favourites, then the sets in their order", () => {
    board();
    expect(within(sets()).getAllByRole("button").map((b) => b.textContent.trim())).toEqual([
      "Favourites", "My phrases", "Quick requests", "Everyday", "Eating out",
    ]);
    expect(within(sets()).getByRole("button", { name: "Favourites" }).getAttribute("aria-pressed")).toBe("true");
    expect(tiles()).toEqual(["Say: I use a wheelchair.", "Say: Thank you."]);
  });

  it("without favourites it opens on the first set, and there is no Favourites button", () => {
    board({ phrases: BOARD.map((p) => ({ ...p, favourite: false })) });
    expect(within(sets()).queryByRole("button", { name: "Favourites" })).toBeNull();
    expect(tiles()).toEqual(["Say: My name is Dana.", "Say: I use a wheelchair."]);
  });

  it("a set is chosen with its button, and says which one is chosen", () => {
    board();
    fireEvent.click(within(sets()).getByRole("button", { name: "Everyday" }));
    expect(within(sets()).getByRole("button", { name: "Everyday" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(sets()).getByRole("button", { name: "Favourites" }).getAttribute("aria-pressed")).toBe("false");
    expect(tiles()).toEqual(["Say: Yes.", "Say: Thank you."]);
  });

  it("one tap says the phrase", () => {
    const onSpeak = board();
    fireEvent.click(screen.getByRole("button", { name: "Say: Thank you." }));
    expect(onSpeak).toHaveBeenCalledTimes(1);
    expect(onSpeak.mock.calls[0][0]).toMatchObject({ id: "g2", text: "Thank you." });
  });

  it("search looks in every set, says how many it found, and the sets come back when it is cleared", () => {
    board();
    const box = screen.getByRole("textbox", { name: "Search your phrases" });
    fireEvent.change(box, { target: { value: "please" } });
    expect(screen.queryByRole("group", { name: "Phrase sets" })).toBeNull();
    expect(tiles()).toHaveLength(4);
    expect(screen.getByRole("status").textContent).toBe("4 phrases found");
    fireEvent.change(box, { target: { value: "wheelchair" } });
    expect(screen.getByRole("status").textContent).toBe("1 phrase found");
    fireEvent.change(box, { target: { value: "zebra" } });
    expect(screen.getByRole("status").textContent).toBe("No phrase has these words.");
    expect(document.querySelector(".sfm-tiles")).toBeNull();
    fireEvent.change(box, { target: { value: "" } });
    expect(sets()).toBeTruthy();
  });

  it("where room is short it has no search box, and the sets and tiles are as usual", () => {
    board({ search: false });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(within(sets()).getAllByRole("button")).toHaveLength(5);
    expect(tiles()).toEqual(["Say: I use a wheelchair.", "Say: Thank you."]);
  });

  it("names a tile by what a tap does, and shows a line above the board when there is one", () => {
    board({ action: "Show", notice: "These are the phrases kept on this device." });
    expect(screen.getByRole("button", { name: "Show: Thank you." })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("These are the phrases kept on this device.");
  });

  it("while it cannot say anything the tiles are unavailable", () => {
    const onSpeak = board({ disabled: true });
    const tile = screen.getByRole("button", { name: "Say: Thank you." });
    expect(tile.disabled).toBe(true);
    fireEvent.click(tile);
    expect(onSpeak).not.toHaveBeenCalled();
  });

  it("without `large` the board is as it was: no search, no favourites, the same names", () => {
    const onSpeak = vi.fn();
    renderWithProviders(<PhraseBoard phrases={BOARD} onSpeak={onSpeak} />);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("Favourites")).toBeNull();
    expect(document.querySelector(".sfm-tiles")).toBeNull();
    expect(document.querySelector(".sfm-sets")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Say: My name is Dana." }));
    expect(onSpeak).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Tap a phrase to say it.")).toBeTruthy();
  });
});

describe("quick requests", () => {
  const row = (props = {}) => {
    const onSpeak = vi.fn();
    renderWithProviders(<QuickRequests phrases={REQUESTS} onSpeak={onSpeak} {...props} />);
    return onSpeak;
  };
  const group = () => screen.getByRole("group", { name: "Quick requests" });

  it("on a wide screen: a row that is always there, each with a short name and the words it says", () => {
    const onSpeak = row();
    const buttons = within(group()).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Say it again. Say: Could you say that again, please?",
      "Slower. Say: Please speak more slowly.",
      "Write it down. Say: Could you write that down, please?",
    ]);
    // the visible word starts the name (so speech control can press what it sees)
    expect(buttons[1].querySelector(".conv-requests__label").textContent).toBe("Slower");
    // R48-W1: the words are written on the request (not hidden, not only under a pointer)
    expect(buttons[1].querySelector(".conv-requests__words").textContent).toBe("Say: Please speak more slowly.");
    expect(buttons[1].querySelector(".conv-requests__words").className).toBe("conv-requests__words");
    expect(buttons[1].getAttribute("title")).toBeNull();
    fireEvent.click(buttons[1]);
    expect(onSpeak).toHaveBeenCalledTimes(1);
    expect(onSpeak.mock.calls[0][0]).toMatchObject({ id: "r2", text: "Please speak more slowly." });
    // still there afterwards
    expect(within(group()).getAllByRole("button")).toHaveLength(3);
  });

  it("on a phone: one button; it opens the requests with their words; saying one closes them and the focus goes back", () => {
    const onSpeak = row({ small: true });
    const toggle = within(group()).getByRole("button", { name: "Quick requests" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(group()).getAllByRole("button")).toHaveLength(1);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const list = document.getElementById(toggle.getAttribute("aria-controls"));
    const items = within(list).getAllByRole("button");
    expect(items).toHaveLength(3);
    // the words that will be said are written on the tile, not hidden
    expect(items[1].querySelector(".conv-requests__words").textContent).toBe("Say: Please speak more slowly.");
    expect(items[1].querySelector(".conv-requests__words").className).not.toContain("tm-visually-hidden");
    expect(items[1].getAttribute("title")).toBeNull();

    fireEvent.click(items[1]);
    expect(onSpeak.mock.calls[0][0]).toMatchObject({ id: "r2" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(group()).getAllByRole("button")).toHaveLength(1);
    expect(document.activeElement).toBe(toggle);
  });

  it("on a phone: Escape closes the requests and says nothing", () => {
    const onSpeak = row({ small: true });
    const toggle = within(group()).getByRole("button", { name: "Quick requests" });
    fireEvent.click(toggle);
    fireEvent.keyDown(within(group()).getAllByRole("button")[1], { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
    expect(onSpeak).not.toHaveBeenCalled();
  });

  it("a request the person wrote has its own words as its name", () => {
    row({ phrases: [{ id: "o1", phrase_set: "repair", text: "Please type it for me.", label: null, own: true }, ...REQUESTS] });
    expect(within(group()).getAllByRole("button")[0].textContent).toBe("Say: Please type it for me.");
  });

  it("while the conversation is not connected: nothing can be said, and it says why", () => {
    const onSpeak = row({ disabled: true });
    const buttons = within(group()).getAllByRole("button");
    expect(buttons.every((b) => b.disabled)).toBe(true);
    fireEvent.click(buttons[0]);
    expect(onSpeak).not.toHaveBeenCalled();
    expect(within(group()).getByRole("status").textContent).toBe("You can ask again when you are connected.");
  });

  it("is not there at all without requests", () => {
    const { container } = renderWithProviders(<QuickRequests phrases={[]} onSpeak={() => {}} />);
    expect(container.querySelector(".conv-requests")).toBeNull();
  });
});

describe("the page of its own (/phrases)", () => {
  const page = (flags = { phrase_board: true }) =>
    renderWithProviders(<PhrasesPage />, { preloadedState: { flags: flagsState(flags) } });

  it("is the not-found page while the flag is off, and asks for nothing", async () => {
    page({ phrase_board: false });
    expect(screen.queryByRole("heading", { name: "Phrases" })).toBeNull();
    await act(async () => {});
    expect(called("listPhrases")).toEqual([]);
  });

  it("signed out: the built-in phrases, with the quick requests, kept on the device", async () => {
    api.items = BOARD.filter((p) => !p.own);
    page();
    expect(await screen.findByRole("heading", { name: "Phrases", level: 1 })).toBeTruthy();
    await screen.findByRole("button", { name: "Show: Thank you." });
    expect(called("listPhrases")).toEqual([[{ signedIn: false, repair: true }]]);
    expect(localStorage.getItem(PHRASES_CACHE_KEY)).toBeNull();
    expect(readPhraseCache({ signedIn: false })).toHaveLength(5);
    // nobody to manage phrases for
    expect(screen.queryByRole("link", { name: "Add your own phrases" })).toBeNull();
  });

  it("a tap shows the phrase large on this screen; nothing is said or sent", async () => {
    const speak = vi.fn();
    const before = globalThis.speechSynthesis;
    globalThis.speechSynthesis = { speak, cancel() {} };
    try {
      page();
      fireEvent.click(await screen.findByRole("button", { name: "Show: Thank you." }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Thank you.")).toBeTruthy();
      expect(speak).not.toHaveBeenCalled();
      expect(api.calls.map((c) => c[0])).toEqual(["listPhrases"]);
      fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(screen.getByRole("button", { name: "Show: Thank you." })).toBeTruthy();
    } finally {
      globalThis.speechSynthesis = before;
    }
  });

  it("without a connection: the board kept on this device, and a line that says so", async () => {
    writePhraseCache({ signedIn: false }, BOARD);
    api.fail = "Failed to fetch";
    page();
    expect(await screen.findByRole("button", { name: "Show: Thank you." })).toBeTruthy();
    expect(screen.getByText("These are the phrases kept on this device. They could not be loaded just now.")).toBeTruthy();
    // a phrase still opens large
    fireEvent.click(screen.getByRole("button", { name: "Show: Thank you." }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("without a connection and with nothing kept: says so and offers to try again", async () => {
    api.fail = "Failed to fetch";
    page();
    expect(await screen.findByText("Your phrases could not be loaded.")).toBeTruthy();
    api.fail = null;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Show: Thank you." })).toBeTruthy();
  });
});

describe("My phrases with the larger board", () => {
  const manager = async () => {
    renderWithProviders(<PhraseManager />);
    await screen.findByRole("button", { name: "Favourite: My name is Dana." });
  };
  const settle = () => act(async () => {});

  it("lists every set with the quick requests, each built-in request under its short name", async () => {
    await manager();
    expect(called("listPhrases")[0]).toEqual([{ signedIn: true, repair: true }]);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "My phrases", "Quick requests", "Everyday", "Eating out",
    ]);
    expect(screen.getByText("Slower:")).toBeTruthy();
  });

  it("marks and unmarks a favourite, one's own or built-in, and says which it is", async () => {
    await manager();
    const dana = screen.getByRole("button", { name: "Favourite: My name is Dana." });
    expect(dana.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(dana);
    await settle();
    const thanks = screen.getByRole("button", { name: "Favourite: Thank you." });
    expect(thanks.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(thanks);
    await settle();
    expect(called("setFavourite")).toEqual([["m1", true], ["g2", false]]);
    expect(called("listPhrases").length).toBeGreaterThanOrEqual(3); // read again after each change
  });

  it("moves a phrase with buttons: the whole set goes in the new order, it is said, and the focus stays on the button", async () => {
    await manager();
    const down = screen.getByRole("button", { name: "Move down: Could you say that again, please?" });
    api.items = [BOARD[0], BOARD[1], REQUESTS[1], REQUESTS[0], REQUESTS[2], ...BOARD.slice(5)];
    fireEvent.click(down);
    await settle();
    expect(called("orderPhrases")).toEqual([[["r2", "r1", "r3"]]]);
    expect(screen.getByText("Moved down. Now 2 of 3.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move down: Could you say that again, please?" }));
  });

  it("at the top or the bottom the arrow stays focusable, says it is unavailable, and does nothing", async () => {
    await manager();
    const up = screen.getByRole("button", { name: "Move up: My name is Dana." });
    expect(up.getAttribute("aria-disabled")).toBe("true");
    expect(up.disabled).toBe(false);
    fireEvent.click(up);
    const last = screen.getByRole("button", { name: "Move down: I use a wheelchair." });
    expect(last.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(last);
    await settle();
    expect(called("orderPhrases")).toEqual([]);
    expect(screen.getByRole("button", { name: "Move down: My name is Dana." }).getAttribute("aria-disabled")).toBe("false");
  });

  it("adds a phrase to a category; a category that names a built-in set is that set", async () => {
    await manager();
    fireEvent.change(screen.getByRole("textbox", { name: "New phrase" }), { target: { value: "  I have an appointment at ten.  " } });
    fireEvent.change(screen.getByRole("combobox", { name: "Category (optional)" }), { target: { value: "Doctor" } });
    fireEvent.click(screen.getByRole("button", { name: /Add/ }));
    await settle();
    fireEvent.change(screen.getByRole("textbox", { name: "New phrase" }), { target: { value: "Plain one." } });
    fireEvent.change(screen.getByRole("combobox", { name: "Category (optional)" }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /Add/ }));
    await settle();
    expect(called("addPhrase")).toEqual([
      ["I have an appointment at ten.", "doctor"],
      ["Plain one.", undefined],
    ]);
  });

  it("edits the words and the category of one's own phrase; a built-in phrase can only be hidden", async () => {
    await manager();
    expect(screen.queryByRole("button", { name: "Edit: Thank you." })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit: My name is Dana." }));
    fireEvent.change(screen.getByRole("textbox", { name: "Words" }), { target: { value: "I am Dana." } });
    fireEvent.change(screen.getByRole("combobox", { name: "Category" }), { target: { value: " Eating   out " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await settle();
    expect(called("editPhrase")).toEqual([["m1", { text: "I am Dana.", phraseSet: "Eating out" }]]);
    fireEvent.click(screen.getByRole("button", { name: "Hide: Thank you." }));
    await settle();
    expect(called("removePhrase")).toEqual([["g2"]]);
  });

  it("renames a category of one's own; a built-in set has no rename", async () => {
    await manager();
    expect(screen.queryByRole("button", { name: "Rename: Everyday" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Rename: My phrases" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Rename: Eating out" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Category name" }), { target: { value: "Restaurants" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await settle();
    expect(called("renameSet")).toEqual([["Eating out", "Restaurants"]]);
  });

  it("goes back to the usual order, and shows hidden phrases again", async () => {
    await manager();
    fireEvent.click(screen.getByRole("button", { name: "Usual order" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Show hidden phrases" }));
    await settle();
    expect(called("usualOrder")).toHaveLength(1);
    expect(called("restorePhrases")).toHaveLength(1);
  });
});
