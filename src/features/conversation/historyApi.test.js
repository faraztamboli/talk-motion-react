/**
 * What the list of my conversations and its actions ask the server for (Deaf-first WP13).
 * The page's own tests stand in for this file, so a wrong request here was not seen by them
 * (REVIEW-R63, R63-T2: a one-letter search sent, the bookmark filter or the cursor not sent).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteConversations, listHistory, setConversationMark } from "./api";

const http = vi.hoisted(() => ({ apiFetch: vi.fn(), getAccessToken: vi.fn(() => null) }));
vi.mock("../../api/http", () => http);

const asked = () => {
  const [path, options] = http.apiFetch.mock.calls.at(-1);
  const [route, query = ""] = path.split("?");
  return { route, params: Object.fromEntries(new URLSearchParams(query)), options };
};

beforeEach(() => {
  http.apiFetch.mockReset();
  http.apiFetch.mockResolvedValue({ items: [], next_cursor: null });
});

describe("asking for my conversations", () => {
  it("with nothing chosen asks for the first page only", async () => {
    await listHistory();
    expect(asked()).toEqual({ route: "/conversations/history", params: { limit: "20" }, options: undefined });
  });

  it("sends a search of two letters or more, trimmed, and at most 100 letters of it", async () => {
    await listHistory({ q: "  refill " });
    expect(asked().params).toEqual({ q: "refill", limit: "20" });
    await listHistory({ q: "ab" });
    expect(asked().params.q).toBe("ab");
    await listHistory({ q: "x".repeat(140) });
    expect(asked().params.q).toBe("x".repeat(100));
  });

  it("does not send a search of one letter, or of spaces: the server would refuse the whole list", async () => {
    for (const q of ["a", " a ", "", "   "]) {
      await listHistory({ q });
      expect(asked().params).toEqual({ limit: "20" });
    }
  });

  it("sends 'bookmarked only' when it is chosen, and not otherwise", async () => {
    await listHistory({ bookmarked: true });
    expect(asked().params).toEqual({ bookmarked: "true", limit: "20" });
    await listHistory({ bookmarked: false });
    expect(asked().params).toEqual({ limit: "20" });
  });

  it("sends the place the last page ended at, so the next page is the next one", async () => {
    await listHistory({ cursor: "abc.def" });
    expect(asked().params).toEqual({ cursor: "abc.def", limit: "20" });
    await listHistory({ cursor: null });
    expect(asked().params).toEqual({ limit: "20" });
  });

  it("sends the days as exact moments, and the page size asked for", async () => {
    const from = new Date("2026-12-01T05:00:00.000Z");
    const before = new Date("2026-12-25T05:00:00.000Z");
    await listHistory({ q: "refill", from, before, bookmarked: true, cursor: "c1", limit: 7 });
    expect(asked().params).toEqual({
      q: "refill",
      from: "2026-12-01T05:00:00.000Z",
      before: "2026-12-25T05:00:00.000Z",
      bookmarked: "true",
      cursor: "c1",
      limit: "7",
    });
  });

  it("gives back what the server answered, with the backup time it states", async () => {
    http.apiFetch.mockResolvedValueOnce({ items: [{ conversation: { id: "c1" } }], next_cursor: "n", backup_days: 41 });
    expect(await listHistory()).toEqual({ items: [{ conversation: { id: "c1" } }], next_cursor: "n", backup_days: 41 });
  });
});

describe("my title, note and bookmark, and deleting", () => {
  it("sends only the fields that change, for that conversation", async () => {
    await setConversationMark("c1", { bookmarked: true });
    expect(http.apiFetch).toHaveBeenLastCalledWith("/conversations/c1/mark", { method: "PUT", body: { bookmarked: true } });
  });

  it("asks to delete exactly the conversations that were chosen, in one request", async () => {
    await deleteConversations(["c1", "c2"]);
    expect(http.apiFetch).toHaveBeenCalledTimes(1);
    expect(http.apiFetch).toHaveBeenLastCalledWith("/conversations/history/delete", { method: "POST", body: { ids: ["c1", "c2"] } });
  });
});
